import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { newPeer, peerFile } from '../../bridge/src/folder.ts';
import { isFrom, newPair, SIGNATURE, signed } from '../../../internal/bridge/link.ts';
import { decide, layoutOf, nothing, readDecision, type Files } from '../../../internal/plugin/ordinary.mts';
import { next, readFence, START, type Step } from '../../../internal/plugin/ordinary-fence.mts';
import { ordinaryPackages } from '../src/ordinary-packages.ts';
import { ordinaryUse } from '../src/ordinary-use.ts';

const template = new URL('../../../tools/plugin-sdk/template/', import.meta.url);
function guestbook(version = '1.0.0'): Files {
  const files = new Map((readdirSync(template, { recursive: true }) as string[]).filter(name => statSync(new URL(name, template)).isFile())
    .map(name => [name, readFileSync(new URL(name, template))]));
  return files.set('plugin.json', Buffer.from(JSON.stringify({ ...JSON.parse(String(files.get('plugin.json'))), version })));
}

/** A real socket and real signatures. The database and the Bridge's record are made up here; the rehearsal in apps/bridge has the real ones. */
async function setting(t: TestContext) {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-owner-')), socket = join(at, 'bridge.sock'), bridge = newPair();
  const { publicKey, privateKey } = generateKeyPairSync('ed25519'), ownerSpki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const scope = { installation: randomUUID(), site: 'garden', stage: 'test' as const, database: randomUUID(), epoch: 1, owner: 'jo' };
  const peer = { ...newPeer('test'), bridge: bridge.public, name: scope.database };
  peerFile.keep(at, peer);
  const here = { owns: true, open: 0, lose: 0, lost: () => {}, says: '', changes: 0, others: false, used: [] as any[], restore: (number: number) => { steps = steps.slice(0, number); head = steps.reduce((at, { message, signature }) => next(at, message, signature), START);
    record = steps.reduce((at, { message }) => decide(at, readDecision(message), instance), nothing()); } }, answers = new Map<string, object>(), instance = randomUUID();
  let record = nothing(), steps: Step[] = [], head = START;
  const drafts = { async connect() {
    here.open++;
    return { on() {}, off() {}, release() { here.open--; }, async query(asked: string | { text: string }) {
      const text = typeof asked === 'string' ? asked : asked.text;
      if (text === 'COMMIT') return { command: 'COMMIT' };
      return { rows: [[text.includes('hold_credential_owner') ? here.owns ? '3:4' : null : text.includes('installation.site()') ? 'garden' : 't']] };
    } };
  } } as unknown as Pool;
  const server = createServer(async (req, res) => {
    let text = ''; for await (const part of req) text += part;
    assert.ok(isFrom(peer.key.public, 'ask', text, req.headers[SIGNATURE]));
    const { once, given } = JSON.parse(text); let said: object;
    if (!here.others) assert.equal(here.open, 1, 'the owner’s session is held while Test answers');
    if (here.says && given.do === 'change') said = { refused: here.says, says: 'No.' };
    else if (given.do === 'list') said = { value: { at: { number: steps.length, head, binding: 1 }, steps: steps.slice(given.since, given.since + 2), plugins: record.family ? [{ ...record.family, damaged: false, ready: record.family.state === 'on' }] : [] } };
    else if (given.do === 'use') { here.used.push(given); said = { value: { result: 'changed' } }; }
    else {
      const d = readDecision(given.message);
      if (!answers.has(d.once)) { record = decide(record, d, instance); here.changes++; steps.push({ message: given.message, signature: given.signature, spki: ownerSpki }); head = next(head, given.message, given.signature); answers.set(d.once, { ...record.family, once: d.once, action: d.action }); }
      said = { value: answers.get(d.once) };
      if (here.lose-- > 0) { here.lost(); return void res.destroy(); }
    }
    const answer = JSON.stringify({ format: 1, once, moment: 'now', ...said });
    res.writeHead(200, { [SIGNATURE]: signed(bridge, 'answer', answer) }).end(answer);
  });
  await new Promise<void>(ok => server.listen(socket, ok));
  t.after(() => { server.closeAllConnections(); server.close(); rmSync(at, { recursive: true, force: true }); });
  const lost = new AbortController(), owner = { session: { id: 'session', actor: 'jo' } as any, drafts, epoch: '3:4', scope, ownerSpki, folder: at, socket, signal: lost.signal };
  return { here, lost, peer, at, owner, packages: ordinaryPackages(owner), approve: (message: string) => sign(null, Buffer.from(message), privateKey).toString('base64url') };
}

test('the owner reviews exact bytes, signs, and one lost answer is asked for again', async t => {
  const { here, packages, approve } = await setting(t), files = guestbook();
  const review = await packages.review({ action: 'install', files });
  assert.equal(review.was, null);
  assert.deepEqual(review.brings!.tables.map(table => table.name), ['entry']);
  assert.equal(JSON.parse(review.message).revision, 0);
  here.lose = 1;
  const sent = await packages.send(review, approve(review.message));
  assert.ok(sent.is === 'done' && sent.receipt.state === 'off' && sent.receipt.revision === 1);
  assert.equal(here.changes, 1);

  const withdrawal = await packages.review({ action: 'withdraw', id: 'guestbook' });
  assert.equal(withdrawal.was!.version, '1.0.0'); assert.equal(withdrawal.files, null);
  here.lose = 2;
  assert.deepEqual(await packages.send(withdrawal, approve(withdrawal.message)), { is: 'unsure' });
  const later = await packages.send(withdrawal, approve(withdrawal.message));
  assert.ok(later.is === 'done' && later.receipt.state === 'withdrawn');
  assert.equal(here.changes, 2);
  await assert.rejects(packages.review({ action: 'remove', id: 'other' }), /isn’t installed/);
});

test('a refusal is certain, and anything unclear is not called one', async t => {
  const { here, packages, approve } = await setting(t), review = await packages.review({ action: 'install', files: guestbook() }), signature = approve(review.message);
  here.says = 'plugin-older'; await assert.rejects(packages.send(review, signature), { refused: 'plugin-older' });
  here.says = 'failed'; assert.deepEqual(await packages.send(review, signature), { is: 'unsure' });
  assert.equal(here.changes, 0);
});

test('another signature, a lost role, another person or a changed pairing sends nothing', async t => {
  const { here, lost, peer, at, owner, packages, approve } = await setting(t), review = await packages.review({ action: 'install', files: guestbook() }), signature = approve(review.message);
  await assert.rejects(packages.send({ ...review, message: review.message.replace('"install"', '"update"') }, signature), /signature/);
  here.owns = false; await assert.rejects(packages.send(review, signature), /refused/); here.owns = true;
  assert.throws(() => ordinaryPackages({ ...owner, session: { ...owner.session, actor: 'sam' } }), /Only this stage’s owner/);
  peerFile.keep(at, { ...peer, epoch: 2 }, true);
  await assert.rejects(packages.send(review, signature), /pairing/);
  peerFile.keep(at, peer, true); lost.abort();
  await assert.rejects(packages.send(review, signature), /pairing/);
  assert.equal(here.changes, 0);
});

test('once it was sent, losing the pairing, the session or the role is unsure and never tried for ever', async t => {
  for (const how of ['pairing', 'role', 'signal']) {
    const { here, lost, peer, at, packages, approve } = await setting(t), review = await packages.review({ action: 'install', files: guestbook() });
    here.lose = 1;
    here.lost = () => { if (how === 'pairing') peerFile.keep(at, { ...peer, epoch: 2 }, true); else if (how === 'role') here.owns = false; else lost.abort(); };
    assert.deepEqual(await packages.send(review, approve(review.message)), { is: 'unsure' }, how);
    assert.equal(here.changes, 1);
  }
});

test('the owner turns on their own copy of what is installed, for the operations they chose', async t => {
  const { here, at, owner, packages, approve } = await setting(t), files = guestbook(), send = async (wanted: Parameters<typeof packages.review>[0]) => {
    const review = await packages.review(wanted), sent = await packages.send(review, approve(review.message)); assert.equal(sent.is, 'done'); return review;
  };
  const allows = ['guestbook.mark', 'guestbook.browse'], on = { action: 'turn-on' as const, files, allows };
  await assert.rejects(packages.review(on), /installed and off/);
  await send({ action: 'install', files });
  await assert.rejects(packages.review({ ...on, files: guestbook('1.1.0') }), /installed and off/);
  await assert.rejects(packages.review({ ...on, allows: ['guestbook.submit'] }), /Choose/);
  const review = await packages.review(on);
  assert.deepEqual([review.files, review.allows, review.closed], [null, ['guestbook.browse', 'guestbook.mark'], ['guestbook.submit']]);
  assert.equal(JSON.parse(review.message).layout, layoutOf(files).digest);

  const { session: _, drafts: __, epoch: ___, ownerSpki: ____, ...paired } = owner; let may = true;
  const use = ordinaryUse(paired, async run => { if (!may) throw new Error('signed out'); return run({ actor: 'sam', kind: 'agent', rights: ['read'], personal: false }); });
  const request = JSON.stringify({ operation: 'guestbook.browse', input: {} });
  here.others = true;
  await assert.rejects(use('guestbook', request), { refused: 'plugin-closed' });
  await packages.send(review, approve(review.message));
  assert.deepEqual(await use('guestbook', request), { result: 'changed' });
  assert.deepEqual([here.used[0].who.kind, here.used[0].at.number, here.used[0].revision], ['agent', 2, 2]);
  may = false; await assert.rejects(use('guestbook', request), /signed out/); may = true;

  // Withdrawn, and then Test's database and what its Bridge remembers are both put back. The admin still knows.
  await send({ action: 'withdraw', id: 'guestbook' });
  assert.deepEqual(readFence(at)!.withdrawn, ['guestbook@1.0.0']);
  here.restore(2);
  await assert.rejects(use('guestbook', request), { refused: 'plugin-restored' });
  await assert.rejects(packages.list(), { refused: 'plugin-restored' });
  assert.equal(here.used.length, 1);
});

test('a withdrawal whose answer never came still counts after Test is put back', async t => {
  const { here, at, packages, approve } = await setting(t), files = guestbook(), install = await packages.review({ action: 'install', files });
  await packages.send(install, approve(install.message));
  const withdrawal = await packages.review({ action: 'withdraw', id: 'guestbook' });
  here.lose = 2; assert.deepEqual(await packages.send(withdrawal, approve(withdrawal.message)), { is: 'unsure' });
  here.restore(1);
  assert.equal((await packages.list())[0]!.state, 'off');
  const on = await packages.review({ action: 'turn-on', files, allows: ['guestbook.browse'] });
  await assert.rejects(packages.send(on, approve(on.message)), /withdrawn/);
  assert.deepEqual(readFence(at)!.doubt, ['guestbook']);
});
