// A small invented site with a seeded release, for the release tests. Real PostgreSQL, real files and the real test site.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { schema, served } from '../../admin/example/fixture.ts';
import type { Body, Json, RecordSchema } from '../../admin/src/contracts.ts';
import type { Change, Candidate, Intent } from '../../admin/src/release-contracts.ts';
import { draftGateway } from '../../../internal/persistence/gateway.ts';
import { writeDelivery, type Step } from '../../../internal/publishing/delivery.ts';
import { serveSite } from '../../site/src/serve.ts';
import { adminPool, draftsHost, draftsPool, setUp } from '../src/database.ts';
import { compose, localState, startDatabase } from '../src/local.ts';
import { buildDesign, type Built } from '../src/releases/design.ts';
import { releases, type Publishing } from '../src/releases/gateway.ts';
import { addDestination, allowReleasing, setPolicy, setUpPublishing } from '../src/releases/setup.ts';

export const SITE = 'alder-street';
const root = fileURLToPath(new URL('../../../', import.meta.url));
export const GALLERY = join(root, 'apps/server/src/releases/gallery.ts');
const FIELDS = schema.fields.map(f => f.id);

export async function world(name: string) {
  // Its own Compose project, shared by the release tests, which run one file at a time.
  const state = await localState(join(root, '.wiblet-local/test-releases/'));
  startDatabase(state);
  const database = { ...state.database, database: `${name}_${Date.now()}` };
  const first = adminPool(state.database); await first.query(`CREATE DATABASE ${database.database}`); await first.end();
  await setUp(database, state.secret); await setUpPublishing(database);
  const admin: Pool = adminPool(database), drafts: Pool = draftsPool(database);
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-release-')), builds = join(folder, 'builds'), delivery = join(folder, 'delivery');
  const site = await serveSite(delivery, 0), design = await buildDesign(GALLERY, builds);
  await addDestination(database, SITE, { id: 'test', label: 'Test site', url: site.origin }, delivery, design);

  for (const person of ['jo', 'ana', 'kit', 'sam']) await admin.query(`INSERT INTO identity."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $2, $3, true, now(), now())`, [person, person[0]!.toUpperCase() + person.slice(1), `${person}@example.test`]);
  for (const f of schema.fields) if (f.type === 'image' || f.id === 'artist') {
    const kind = f.type === 'image' ? 'asset' : f.id;
    for (const o of 'options' in f ? f.options : []) {
      await admin.query('INSERT INTO link_targets VALUES ($1, $2, $3, $4, $5)', [SITE, kind, o.value, o.label, 'src' in o ? o.src : null]);
      for (const person of ['jo', 'ana', 'kit']) await admin.query('INSERT INTO link_grants VALUES ($1, $2, $3, $4)', [SITE, kind, o.value, person]);
    }
    await admin.query('INSERT INTO link_fields VALUES ($1, $2, $3)', [SITE, f.id, kind]);
  }
  async function exhibition(id: string, people: { [person: string]: ('read' | 'save')[] } = { jo: ['read', 'save'], ana: ['read', 'save'], kit: ['read'] }) {
    await admin.query('SELECT create_draft($1, $2, $3::text[])', [SITE, id, FIELDS]);
    for (const [person, actions] of Object.entries(people)) await admin.query('INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, $2, $3, a, f FROM unnest($4::text[]) a, unnest($5::text[]) f', [SITE, id, person, actions, FIELDS]);
  }
  await allowReleasing(database, SITE, 'test', 'jo', ['prepare']);
  await allowReleasing(database, SITE, 'test', 'kit', ['approve', 'publish']);

  const base: Publishing = { destination: 'test', delivery: writeDelivery(delivery), builds, design, schema };
  const as = (actor: string, more: Partial<Publishing> = {}) => releases(draftsHost(drafts, async () => {}), { actor, name: actor[0]!.toUpperCase() + actor.slice(1) }, SITE, { ...base, ...more });
  const stopping = (at: (step: Step) => Promise<void> | void) => ({ delivery: writeDelivery(delivery, at) });
  let n = 0;
  const op = () => `op-${++n}`;
  const editor = (actor: string) => draftGateway(draftsHost(drafts, async () => {}), actor, SITE);
  /** An ordinary save by one person. */
  async function edit(actor: string, id: string, change: Body) {
    const now = await editor(actor).read(id);
    assert.equal(now.status, 'ok');
    if (now.status !== 'ok') return;
    assert.equal((await editor(actor).save({ draftId: id, operationId: op(), baseRevision: now.draft.revision, body: { ...now.draft.body, ...change } })).status, 'saved');
  }
  const draft = async (id: string) => { const r = await editor('jo').read(id); assert.equal(r.status, 'ok'); return r.status === 'ok' ? r.draft.body : {}; };
  const generation = async () => (await base.delivery.live())!.generation;
  const change = (recordId: string, fieldId: string, value: Json, more: Partial<Change> = {}): Change => ({ recordId, fieldId, value, ...more });
  const freeze = async (changes: Change[], more: object = {}, actor = 'jo') => as(actor).freeze({ operationId: op(), destinationId: 'test', expectedGeneration: await generation(), changes, note: '', ...more });
  async function frozen(changes: Change[], more: object = {}): Promise<Candidate> {
    const r = await freeze(changes, more);
    assert.equal(r.status, 'frozen', JSON.stringify(r));
    return copy((r as { candidateId: string }).candidateId);
  }
  async function copy(id: string, actor = 'kit'): Promise<Candidate> {
    const r = await as(actor).candidate(id);
    assert.equal(r.status, 'ok', JSON.stringify(r));
    return (r as { candidate: Candidate }).candidate;
  }
  const intent = (c: Candidate, more: Partial<Intent> = {}): Intent => ({ operationId: op(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion, ...more });
  async function publish(c: Candidate): Promise<Candidate> {
    if (!c.approval) assert.deepEqual(await as('kit').approve(intent(c)), { status: 'applied' });
    assert.deepEqual(await as('kit').activate(intent(c)), { status: 'applied' });
    await as('kit').check({ candidateId: c.id, generation: c.base.generation + 1 });
    return copy(c.id);
  }
  const whole = (id: string, body: Body) => Object.entries(body).map(([f, v]) => change(id, f, v));
  const visit = async (path: string) => { const r = await fetch(site.origin + path); return { status: r.status, text: await r.text(), type: r.headers.get('content-type') }; };

  /** Two exhibitions, published as t-1 the ordinary way. */
  async function seed() {
    for (const id of ['tides', 'banks']) { await exhibition(id); await edit('ana', id, served[id]!); }
    return publish(await frozen([...whole('tides', served.tides!), ...whole('banks', served.banks!)], { note: 'First release' }));
  }
  return { admin, database, state, folder, delivery, builds, site, design, schema, base, as, stopping, op, edit, editor, draft, exhibition, generation, change, freeze, frozen, copy, intent, publish, whole, visit, seed,
    policy: (independent: boolean) => setPolicy(database, SITE, 'test', independent), allow: (who: string, actions: ('prepare' | 'approve' | 'publish')[]) => allowReleasing(database, SITE, 'test', who, actions),
    async stop() { await site.stop(); await Promise.all([admin.end(), drafts.end()]); compose(state, 'stop', 'db'); } };
}
export type World = Awaited<ReturnType<typeof world>>;
export type { Built, RecordSchema };
