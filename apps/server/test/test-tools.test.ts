import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { testTools as read } from '../../admin/connected/test-tools.ts';
import { PEOPLE_TURN, SignedOut } from '../src/database.ts';
import type { InstalledFormsAuthority } from '../src/installed-forms-read.ts';
import { formsOffer, testTools } from '../src/test-tools.ts';

const kit = { id: 's-kit', actor: 'kit', name: 'Kit' }, revision = 'a'.repeat(64);
/** A database that knows one site, and whether this session is still there. */
const pool = (here = true) => ({ connect: async () => ({ on() {}, off() {}, release() {}, async query(q: string | { text: string }) {
  const text = typeof q === 'string' ? q : q.text;
  return typeof q === 'string' || text === PEOPLE_TURN ? { command: text, rows: [] } : { rows: [[text.includes('hold_session') ? here ? 't' : 'f' : 'gallery']] };
} }) }) as unknown as Pool;
type Registry = Parameters<typeof formsOffer>[3];
const registry = { withCurrent: async (_: unknown, __: string, ___: string, use: (held: never) => Promise<unknown>) => use(undefined as never) } as Registry;
const by = (offer?: InstalledFormsAuthority['offer'], held = registry, site = 'gallery', here = true) => formsOffer(pool(here), kit, site, held, offer ? { offer } : {});

test('Forms is there only when its own authority says so for this session, while its reviewed package is held', async () => {
  let subject: any; assert.deepEqual(await by(async (_, who) => { subject = who; return revision; }), { revision });
  assert.deepEqual([subject.site, subject.actor, subject.stage, subject.version], ['gallery', 'kit', 'test', '1.1.1']); assert.ok(!JSON.stringify(subject).includes(kit.id), 'never the session itself');
  assert.equal(await by(), undefined); assert.equal(await by(async () => undefined), undefined); assert.equal(await by(async () => 'yes'), undefined);
  assert.equal(await by(async () => revision, { withCurrent: async () => undefined } as unknown as Registry), undefined);
  assert.equal(await by(async () => revision, registry, 'other'), undefined); await assert.rejects(by(async () => revision, registry, 'gallery', false), SignedOut);
});

test('the reply has what there is, as the Workbench reads it, and one that fails takes nothing else with it', async () => {
  const seo = { revision, installation: 'example', release: 't-1', fields: [{ path: '/', field: 'title' as const }] };
  const both = await testTools(kit, { forms: by(async () => revision), seo: Promise.resolve(seo) }); assert.deepEqual(read(JSON.parse(JSON.stringify(both)), 'kit'), { forms: revision, seo });
  assert.deepEqual(await testTools(kit, { forms: by(async () => revision), seo: Promise.reject(new Error('away')) }), { v: 1, actor: 'kit', forms: { revision } });
  assert.equal(await testTools(kit, {}), undefined); assert.equal(await testTools(kit, { forms: Promise.resolve(undefined), seo: Promise.reject(new Error('away')) }), undefined);
  await assert.rejects(testTools(kit, { seo: Promise.reject(new SignedOut()) }), SignedOut);
});
