// Quarry Steps as an import leaves it, with a test site of its own: a design that is ready for an artist, and an owner who can add one. Or another project, for one whose own pages and menus go out too.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Body, Json } from '../../admin/src/contracts.ts';
import type { Candidate, Change, Intent } from '../../admin/src/release-contracts.ts';
import { draftGateway } from '../../../internal/persistence/gateway.ts';
import { writeDelivery } from '../../../internal/publishing/delivery.ts';
import { serveSite } from '../../site/src/serve.ts';
import { draftsHost, draftsPool } from '../src/database.ts';
import { sound } from '../src/project.ts';
import { templateDesign } from '../src/releases/design.ts';
import { releases, type Publishing } from '../src/releases/gateway.ts';
import { addDestination, allowReleasing, setPolicy } from '../src/releases/setup.ts';
import { world } from './release-world.ts';

export const ARTIST = { make: 'collection', label: 'Artist', plural: 'Artists', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' };
export const LINK = { make: 'field', collection: 'exhibition', base: 1, label: 'Artist', type: 'choice', ready: 'artist', shared: true };

/** Quarry Steps as it was before it kept pages, menus or settings of its own: the same project and pages, declaring none. For what has to hold on every site without them. */
export function withoutParts(): string {
  const at = join(mkdtempSync(join(tmpdir(), 'wiblet-before-parts-')), 'site'), file = join(at, 'wiblet.json');
  cpSync(fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)), at, { recursive: true });
  const { parts: _, ...manifest } = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...manifest, template: 'template/before.ts' }, null, 2));
  writeFileSync(join(at, 'template/before.ts'), `import * as now from './site.ts';
const site = { pages: {}, menus: {}, details: {}, design: {} };
export const pages = (records: any) => now.pages(records, site);
export const render = (request: any) => now.render({ ...request, site, page: null });
`);
  return at;
}

/** Jo owns the site and prepares, Ana edits, Kit approves and publishes. Everyone who can open an exhibition sees its artist, unless a test ends that. */
export async function quarry(name: string, at?: string) {
  const w = await world(name), from = at ?? withoutParts(), project = await sound(from), SITE = project.id;
  if (!at) rmSync(dirname(from), { recursive: true, force: true });
  const pool = draftsPool(w.database), folder = join(w.folder, 'quarry'), site = await serveSite(folder, 0), design = await templateDesign(SITE, project.schema, project.code, w.builds);
  await addDestination(w.database, SITE, { id: 'test', label: 'Test site', url: site.origin }, folder, design);
  for (const t of project.targets) {
    await w.admin.query('INSERT INTO link_targets VALUES ($1, $2, $3, $4, $5)', [SITE, t.kind, t.id, t.label, t.src ?? null]);
    for (const person of ['jo', 'ana', 'kit', 'sam']) await w.admin.query('INSERT INTO link_grants VALUES ($1, $2, $3, $4)', [SITE, t.kind, t.id, person]);
  }
  for (const l of project.links) await w.admin.query('INSERT INTO link_fields VALUES ($1, $2, $3)', [SITE, l.field, l.kind]);
  await w.admin.query('SELECT record_project($1, $2::jsonb)', [SITE, JSON.stringify(project.schema)]);
  await w.admin.query("INSERT INTO site_owners VALUES ($1, 'jo')", [SITE]);
  for (const person of ['jo', 'ana']) await w.admin.query('SELECT let_create($1, $2)', [SITE, person]);
  await allowReleasing(w.database, SITE, 'test', 'jo', ['prepare']);
  await allowReleasing(w.database, SITE, 'test', 'kit', ['approve', 'publish']);

  const one = async (sql: string, ...values: unknown[]) => (await w.admin.query({ text: sql, values, rowMode: 'array' })).rows[0]?.[0];
  const base: Publishing = { destination: 'test', delivery: writeDelivery(folder), builds: w.builds, design, schema: project.schema };
  const as = (actor: string, more: Partial<Publishing> = {}) => releases(draftsHost(pool, async () => {}), { actor, name: actor[0]!.toUpperCase() + actor.slice(1) }, SITE, { ...base, ...more });
  const editor = (actor: string) => draftGateway(draftsHost(pool, async () => {}), actor, SITE);
  async function edit(actor: string, id: string, change: Body): Promise<void> {
    const now = await editor(actor).read(id);
    assert.equal(now.status, 'ok');
    if (now.status === 'ok') assert.deepEqual(await editor(actor).save({ draftId: id, operationId: w.op(), baseRevision: now.draft.revision, body: { ...now.draft.body, ...change } }), { status: 'saved', revision: now.draft.revision + 1 });
  }
  /** Jo and Ana edit it, Kit and Sam read it. */
  async function exhibition(id: string, body: Body): Promise<void> {
    await w.admin.query('SELECT create_draft($1, $2)', [SITE, id]);
    for (const [person, actions] of [['jo', ['read', 'save']], ['ana', ['read', 'save']], ['kit', ['read']], ['sam', ['read']]] as const)
      await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, $2, $3, a, f.id FROM unnest($4::text[]) a, collection_fields f WHERE f.site = $1 AND f.collection = (SELECT c.id FROM collections c WHERE c.site = $1 AND c.owner = 'project')", [SITE, id, person, actions]);
    await edit('ana', id, body);
  }
  const structure = async (asked: object, who = 'jo') => {
    const said = (await pool.query({ text: 'SELECT change_structure($1, $2, $3, $4::jsonb)', values: [SITE, who, w.op(), JSON.stringify(asked)], rowMode: 'array' })).rows[0]![0] as string;
    const made = JSON.parse(said) as { status: string; collection: string; field: string; revision: number };
    assert.equal(made.status, 'saved', said);
    return made;
  };
  let artists = '';
  /** Someone new in the owner’s collection. Gives the ID. */
  async function person(name: string | null, who = 'ana', what = artists): Promise<string> {
    const said = (await pool.query({ text: 'SELECT create_once($1, $2, $3, $4)', values: [SITE, who, w.op(), what], rowMode: 'array' })).rows[0]![0] as string, [, id] = said.split(' ');
    if (name !== null) await edit(who, id!, { [await one('SELECT name_field FROM collections WHERE site = $1 AND id = $2', SITE, what)]: name });
    return id!;
  }
  /** The Artist collection, and the field the design is ready for. `artist` is kept for that field, so the collection’s own ID is another. */
  const withArtists = async (more: object = {}, link: object = {}) => { artists = (await structure({ ...ARTIST, ...more })).collection; return { artists, ...await structure({ ...LINK, target: artists, ...link }) }; };
  const generation = async () => (await base.delivery.live())!.generation;
  const change = (recordId: string, fieldId: string, value: Json, more: Partial<Change> = {}): Change => ({ recordId, fieldId, value, ...more });
  const whole = (id: string, body: Body) => Object.entries(body).map(([f, v]) => change(id, f, v));
  const compare = async (actor = 'jo') => (await as(actor).compare({ recordId: '', destinationId: 'test' }))!;
  const freeze = async (changes: Change[], more: object = {}, actor = 'jo') => as(actor).freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await generation(), changes, note: '', ...more });
  const restore = async (releaseId: string, more: object = {}, actor = 'jo') => as(actor).restore({ operationId: w.op(), destinationId: 'test', expectedGeneration: await generation(), releaseId, part: 'all', removes: [], note: '', ...more });
  async function copy(id: string, actor = 'kit'): Promise<Candidate> {
    const r = await as(actor).candidate(id);
    assert.equal(r.status, 'ok', JSON.stringify(r));
    return (r as { candidate: Candidate }).candidate;
  }
  /** The copy that was made, as this person sees it. */
  const made = async (r: { status: string }, actor = 'kit') => { assert.equal(r.status, 'frozen', JSON.stringify(r)); return copy((r as unknown as { candidateId: string }).candidateId, actor); };
  const intent = (c: Candidate, more: Partial<Intent> = {}): Intent => ({ operationId: w.op(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion, ...more });
  async function publish(c: Candidate): Promise<Candidate> {
    if (!c.approval) assert.deepEqual(await as('kit').approve(intent(c)), { status: 'applied' });
    assert.deepEqual(await as('kit').activate(intent(c)), { status: 'applied' });
    await as('kit').check({ candidateId: c.id, generation: c.base.generation + 1 });
    const out = await copy(c.id);
    assert.equal(out.activation!.check.state, 'matched');
    return out;
  }
  const visit = async (path: string) => { const r = await fetch(site.origin + path); return { status: r.status, text: await r.text() }; };
  return { ...w, SITE, project, base, as, edit, editor, exhibition, structure, person, withArtists, generation, change, whole, compare, freeze, restore, copy, made, intent, publish, visit, one, server: pool,
    fixtures: project.fixtures as { [id: string]: Body },
    policy: (independent: boolean) => setPolicy(w.database, SITE, 'test', independent), allow: (who: string, actions: ('prepare' | 'approve' | 'publish')[]) => allowReleasing(w.database, SITE, 'test', who, actions),
    endAccess: (who: string, id: string) => w.admin.query('SELECT end_access($1, $2, $3::text[])', [SITE, who, [id]]),
    async stop() { await site.stop(); await pool.end(); await w.stop(); } };
}
export type Quarry = Awaited<ReturnType<typeof quarry>>;
