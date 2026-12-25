import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { goesTo, oddFor, sealedFor, secretAccess, wrongWith, type AtStage, type Held, type Need, type Seen, type Uses } from '../connected/secret-access.ts';
import { choosing, CHOICES, stateOf, told } from '../connected/secret-words.ts';
import { Enter, KeysScreen, Plugin } from '../connected/secrets.tsx';
import { fingerprintOf, newSealingPair, unseal } from '../../../internal/bridge/seal.ts';
import { holds } from '../../bridge/src/gate.ts';

// What the screen for keys says, and that a value leaves it only sealed. A stand-in for the transport only: apps/server/test/secrets.test.ts has the
// real answers, and apps/server/browser/secrets.check.ts the screen in Chromium. Every value is made up.
const VALUE = 'made-up-key-0123456789', pair = await newSealingPair(), DIGEST = 'ab'.repeat(32), noon = '2026-12-24T12:00:00Z', later = '2026-12-25T12:00:00Z';
const typed = (more: object = {}) => ({ typing: 'one', use: DIGEST, to: [], state: 'works' as const, shared: false, by: 'Ada Example', at: noon, ...more });
const held = (more: Partial<Held> = {}): Held => ({ plugin: 'mail', name: 'key', allowed: DIGEST, to: [], now: typed(), next: null, before: null, file: null, used: null, ...more });
const at = (more: Partial<AtStage> = {}): AtStage => ({ digest: DIGEST, to: ['https://mail.example.test/v1/'], plain: true, tries: true, checks: false, held: held(), waiting: null, ...more });
const need = (dev: Partial<AtStage> = {}, production: Partial<AtStage> = {}, more: object = {}): Need => ({ plugin: 'mail', of: 'Mail', name: 'key', title: 'API key', for: 'sending mail', at: { dev: at(dev), production: at(production) }, ...more });
const seen = (n: Need, uses: Uses = 'separate', more: Partial<Seen> = {}): Seen => ({ status: 'ok', installation: 'home', needs: [n], uses: { mail: { dev: uses, production: 'separate' } }, record: [], kept: [],
  stages: [{ id: 'dev', label: 'Development', reached: true, trouble: null, key: pair.public, epoch: 1 }, { id: 'production', label: 'Production', reached: true, trouble: null, key: pair.public, epoch: 1 }], ...more });
const waits = (what: 'put' | 'remove' | 'undone', why: string | null = null) => ({ what, why, typing: 'two', by: 'Bo Example', at: later });
const say = (dev: Partial<AtStage>, uses: Uses = 'separate', production: Partial<AtStage> = {}, more: object = {}) => { const n = need(dev, production, more); return stateOf(seen(n, uses), n, 'dev'); };
const words = (html: string) => html.replace(/<[^>]+>/g, '|').split('|').filter(Boolean).join(' ').replaceAll('&#x27;', '’');

test('each state has its own word, and says what to do about it', () => {
  const none = held({ now: null }), shared = held({ now: typed({ shared: true }) });
  for (const [what, said, word, sign] of [
    ['works', say({}), 'Works', undefined], ['not tried', say({ held: held({ now: typed({ state: 'untried' }) }) }), 'Not tried', undefined], ['nothing', say({ held: none }), 'Not entered', undefined],
    ['refused, with none before', say({ held: held({ now: null, next: typed({ state: 'refused' }) }) }), 'Refused by the service', /wasn’t kept/], ['refused, with one before', say({ held: held({ next: typed({ state: 'refused' }) }) }), 'Works', /refused the newer one, so the one before stays/],
    ['a newer one that couldn’t be tried', say({ held: held({ next: typed({ state: 'untried' }) }) }), 'Works', /couldn’t be tried/], ['works no more', say({ held: held({ now: typed({ state: 'refused' }) }) }), 'Refused by the service', /doesn’t take it any more/],
    ['lost', say({ held: held({ now: { ...typed(), again: true } }) }), 'Enter it again', /can’t be used/], ['away', say({ held: null }), 'Can’t be reached', undefined], ['waits', say({ held: null, waiting: waits('put') }), 'Waits for the stage', /until the stage is back/],
    ['goes later', say({ held: null, waiting: waits('remove') }), 'Not removed yet', /hasn’t confirmed removal.*revoke the key/], ['let go, with none', say({ held: none, waiting: waits('undone', 'again') }), 'Enter it again', /another key of its own/], ['let go, with one', say({ waiting: waits('undone', 'earlier') }), 'Works', /couldn’t be handed over/], ['not a key', say({ held: none, waiting: waits('undone', 'value') }), 'Enter it again', /isn’t something that this service takes/],
    ['wants more', say({ held: held({ allowed: 'cd'.repeat(32) }) }), 'Needs your yes', /something else than you allowed/], ['on the server', say({ held: held({ file: 'fine', now: null }) }), 'Set on the server', undefined], ['on the server, not allowed', say({ held: held({ file: 'fine', now: null, allowed: null }) }), 'Needs your yes', /isn’t used until/],
    ['on the server, damaged', say({ held: held({ file: 'unusable', now: null }) }), 'Can’t be used', /no key in it/],
    ['legacy key', say({ held: shared }), 'Enter it again', /old shared key is disabled/],
  ] as const) { assert.equal(said.word, word, what); if (sign) assert.match(said.sign ?? '', sign, what); else assert.equal(said.sign, undefined, what); assert.ok(said.detail, what); }
  assert.match(say({ held: held({ used: '2026-12-25', before: later }) }).detail, /^Entered by Ada Example, 24 Dec 2026\. Last used 25 Dec 2026\.$/); assert.match(say({ held: held({ before: later }) }).sign!, /^In what the service signs, the one before is believed until 25 Dec 2026/);
  assert.match(say({ held: held({ file: 'fine' }) }).detail, /One that was entered doesn’t count/); assert.match(say({ held: none }, 'separate', {}, { optional: true }).detail, /can do without/);
  assert.equal(say({}, 'off').word, 'Works', 'whether it is on is said in another place');
});

test('a key always goes to one stage', () => {
  const n = need(), ids = (uses: Uses, stage: string) => goesTo(seen(n, uses), n, stage).map(s => s.id);
  assert.deepEqual([ids('separate', 'dev'), ids('separate', 'production'), ids('same', 'dev'), ids('same', 'production'), ids('off', 'dev')], [['dev'], ['production'], ['dev'], ['production'], ['dev']]);
  assert.deepEqual(CHOICES('production').map(c => c.label), ['On', 'Off']); assert.deepEqual(CHOICES('dev').map(c => c.label), ['On', 'Off']);
  assert.match(choosing('Mail', 'dev', 'Development', 'off', 'separate').detail, /30 seconds.*already sent.*revoke the key/);
  assert.match(choosing('Mail', 'production', 'Production', 'separate', 'off').title, /^Turn on Mail on Production\?/);
});

test('what can’t be a key is said before it is sealed, and one that looks out of place is asked about', () => {
  assert.deepEqual([wrongWith(VALUE), wrongWith('ünicode-key')], ['', '']); assert.match(wrongWith(''), /first/); assert.match(wrongWith('short'), /too short/); assert.match(wrongWith('x'.repeat(5000)), /too long/); assert.match(wrongWith('two\nlines-of-it'), /one line/);
  const n = need({}, {}, { test: 'test_' }), s = seen(n), [dev, production] = [goesTo(s, n, 'dev'), goesTo(s, n, 'production')];
  assert.equal(oddFor(n, 'test_0123', dev), ''); assert.match(oddFor(n, 'live_0123', dev), /doesn’t begin with test_/); assert.equal(oddFor(n, 'live_0123', production), ''); assert.match(oddFor(n, 'test_0123', production), /Production would use it/); assert.equal(oddFor(need(), 'x', dev), '');
  for (const said of [oddFor(n, 'live_0123', dev), wrongWith('short')]) assert.doesNotMatch(said, /live_|"short"/, 'never the key itself');
});

test('a key leaves the page only sealed, one destination even after explicit consent, and only the right one opens it', async () => {
  const n = need(), s = seen(n, 'same'), sent: unknown[] = [], access = secretAccess({ request: async (path, body) => { sent.push({ path, body }); return { status: 'saved' }; } });
  const change = await sealedFor(s, n, goesTo(s, n, 'dev'), VALUE, true); assert.deepEqual(await access.change('one', change), { status: 'saved' });
  assert.ok(!holds(Buffer.from(JSON.stringify(sent)), Buffer.from(VALUE))); assert.deepEqual(Object.keys(change.stages), ['dev']); assert.equal(change.reuse, true);
  await assert.rejects(sealedFor(s, n, s.stages, VALUE));
  await assert.rejects(sealedFor(s, need({ checks: true }), [s.stages[0]!], VALUE, true));
  const open = async (stage: string, as = stage) => { const v = await unseal(pair.private, change.stages[stage]!.sealed, { installation: 'home', stage: as, plugin: 'mail', name: 'key', use: DIGEST }); return v && Buffer.from(v).toString(); };
  assert.deepEqual([await open('dev'), await open('dev', 'production')], [VALUE, null]); assert.deepEqual({ ...change.stages.dev, sealed: '' }, { sealed: '', to: await fingerprintOf(pair.public), epoch: 1, digest: DIGEST });
  await assert.rejects(sealedFor({ ...s, stages: s.stages.map(x => ({ ...x, key: null, epoch: null })) }, n, [{ ...s.stages[0]!, key: null, epoch: null }], VALUE), (e: Error) => !e.message.includes(VALUE));
});

test('an answer that isn’t one is never taken for none, and a lost one may have been done', async () => {
  const answers = (value: unknown) => secretAccess({ request: async () => { if (value instanceof Error) throw value; return value; } }), good = seen(need());
  const unused = { ...good, needs: [], kept: [{ stage: 'dev', plugin: 'mail', name: 'key', of: 'Mail', title: 'API key' }] };
  assert.deepEqual(await answers(unused).read(), unused);
  assert.deepEqual(await answers(good).read(), good); for (const none of [{ status: 'denied' }, { ...good, needs: [] }, Object.assign(new Error('x'), { status: 404 })]) assert.equal(await answers(none).read(), null);
  for (const bad of [null as unknown as object, 'x', {}, { ...good, stages: [{}] }, { ...good, uses: { mail: { dev: 'on' } } }, { ...good, needs: [{ ...need(), at: { dev: {} } }] }, new Error('lost')].slice(1)) await assert.rejects(answers(bad).read(), undefined, JSON.stringify(bad)?.slice(0, 60));
  const change = { do: 'use', plugin: 'mail', stage: 'dev', uses: 'off' } as const; assert.deepEqual([await answers(new Error('lost')).change('a', change), await answers({ status: 'odd' }).change('a', change), await answers({ status: 'saved', state: 'works' }).change('a', change)], [{ status: 'unknown' }, { status: 'unknown' }, { status: 'saved', state: 'works' }]);
});

test('the screen names each key, what it is for, where it goes and what can be done, for the mouse, the keyboard and a reader', () => {
  const n = need({}, { held: held({ now: null }) }), s = seen(n), draw = (able = true, now = s) => renderToStaticMarkup(<Plugin seen={now} plugin="mail" of="Mail" able={able} busy={false} ask={() => {}} onSend={() => {}} />), html = draw();
  assert.match(words(html), /Mail Which key Mail uses on each stage\..*Development.*On.*Off.*Mail: API key It is for sending mail\. It goes to https:\/\/mail\.example\.test\/v1\/…, and nowhere else\..*Development.*Entered by Ada Example.*Works.*Production.*Not entered/);
  assert.deepEqual([...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map(m => m[1]), ['Replace Mail’s API key for Development', 'More for Mail’s API key for Development', 'Enter Mail’s API key for Production', 'More for Mail’s API key for Production']);
  assert.equal(html.match(/<select[^>]*aria-labelledby/g)?.length, 2); assert.doesNotMatch(html, /aria-disabled="true"/);
  assert.equal(draw(false).match(/aria-disabled="true"/g)?.length, 2, 'a browser that can’t seal takes none');
  assert.equal(draw(true, seen(need({ held: held({ file: 'fine', now: null }) }))).match(/aria-disabled="true"/g)?.length, 1, 'one from the server can’t be changed');
  assert.match(words(draw(true, seen(n, 'same', { stages: s.stages.map(x => x.id === 'dev' ? { ...x, key: null, epoch: null } : x) }))), /Development has to be reached once before a key can be entered/);
  assert.match(draw(true, seen(need({ held: held({ now: null, next: typed({ state: 'refused' }) }) }))), /aria-label="Enter Mail/, 'one that was refused isn’t there to be replaced');
  const never: Need = { ...n, at: { dev: at({ to: [] }) } }; assert.match(words(renderToStaticMarkup(<Plugin seen={seen(never)} plugin="mail" of="Mail" able busy={false} ask={() => {}} onSend={() => {}} />)), /No address receives this key/);
});

test('the window says for which stages, and its field shows, suggests and keeps nothing', () => {
  const n = need({ checks: true }), draw = (uses: Uses) => renderToStaticMarkup(<Enter seen={seen(n, uses)} need={n} stage={seen(n).stages[0]!} access={{} as never} read={async () => null} onClose={() => {}} onDone={() => {}} />);
  const html = draw('same'); assert.doesNotMatch(words(html), /Reuse a Production/); assert.match(words(draw('separate')), /Only Development can open it\..*The one that is there is used until the service has taken the new one/);
  const field = /<input[^>]*>/.exec(html)![0]; assert.match(field, /type="password"/); assert.match(field, /autoComplete="new-password"/i); assert.doesNotMatch(field, / value=| name=/); assert.match(draw('separate'), /one day/); assert.match(html, /<label for="[^"]*-key">The key<\/label>/);
});

test('it is never called empty before it is read, and says when a browser can’t seal', () => {
  const draw = () => words(renderToStaticMarkup(<KeysScreen link={{ request: async () => null }} tool="pnpm wiblet" />)); assert.match(draw(), /Reading the keys…/); assert.doesNotMatch(draw(), /There are no keys|can be entered from here/);
  const { subtle } = crypto; Object.defineProperty(crypto, 'subtle', { value: undefined, configurable: true });
  try { assert.match(draw(), /No key can be entered from here\. .*https:\/\//); } finally { delete (crypto as { subtle?: unknown }).subtle; assert.equal(crypto.subtle, subtle); }
});

test('the record names what happened, and never says more of a key than its name', () => {
  const n = need(), s = seen(n), line = (what: string, more = {}) => told(s, { id: '1', at: noon, by: 'Ada Example', stage: 'dev', plugin: 'mail', name: 'key', what, ...more });
  assert.equal(line('reuse'), 'Risk of reusing a Production service key acknowledged for Development');
  assert.deepEqual([line('typed'), line('works'), line('replaced'), line('file', { by: null }), line('use', { name: null, uses: 'same' }), line('typed', { by: null, stage: 'gone' })], ['Ada Example entered Mail’s API key for Development', 'The service took Mail’s API key for Development, tried by Ada Example', 'Ada Example replaced Mail’s API key on Development', 'The server supplies Mail’s API key for Development', 'Ada Example set Mail on Development to “former shared setting”', 'Someone no longer here entered Mail’s API key for gone']);
});
