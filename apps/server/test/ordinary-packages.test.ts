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
import { decide, nothing, readDecision, type Files } from '../../../internal/plugin/ordinary.mts';
import { ordinaryPackages } from '../src/ordinary-packages.ts';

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
  const here = { owns: true, open: 0, lose: 0, lost: () => {}, says: '', changes: 0 }, answers = new Map<string, object>(), instance = randomUUID();
  let record = nothing();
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
    assert.equal(here.open, 1, 'the owner’s session is held while Test answers');
    const { once, given } = JSON.parse(text); let said: object;
    if (here.says) said = { refused: here.says, says: 'No.' };
    else if (given.do === 'list') said = { value: record.family ? [{ ...record.family, damaged: false }] : [] };
    else {
      const d = readDecision(given.message);
      if (!answers.has(d.once)) { record = decide(record, d, instance); here.changes++; answers.set(d.once, { ...record.family, once: d.once, action: d.action }); }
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
