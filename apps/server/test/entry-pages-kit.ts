import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import type { Json } from '../../admin/src/contracts.ts';
import { draftGateway } from '../../../internal/persistence/gateway.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { draftsHost, draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { LIMITS } from '../src/document-library.ts';
import { mediaAt } from '../src/media.ts';
import { Broken } from '../src/project.ts';
import { installedPublishing, openPublishing, openStages } from '../src/releases/installed.ts';
import { planned, updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// An installation of Quarry Steps, for tests of pages that an owner’s collections get: docs/architecture/01d-pages-for-any-collection.md.
export const work = mkdtempSync(join(tmpdir(), 'wiblet-entry-pages-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, SITE = 'quarry-steps';
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const documents = mediaAt(join(work, 'media'), 'kit', LIMITS, { spare: 0 });
export const quarry = fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)), fixtures = JSON.parse(readFileSync(join(quarry, 'fixtures.json'), 'utf8'));
export const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' };
export let state: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, pool: Pool, owner: string, me: string;

/** The example with this in its page code too. `given` is what declare() gets of it. */
let copies = 0;
export function coded(code: string, given: string): string {
  const at = join(work, `project-${++copies}`), change = (name: string, from: string, to: string) => { const file = join(at, 'template', name), was = readFileSync(file, 'utf8'); assert.ok(was.includes(from), from); writeFileSync(file, was.replace(from, () => to)); };
  cpSync(quarry, at, { recursive: true });
  change('pages.ts', 'import { css,', 'import { address, collection, css, document, video,'); change('pages.ts', '/** Everything above.', `${code}\n/** Everything above.`); change('pages.ts', 'declare(visit,', `declare(${given}, visit,`);
  change('site.ts', '} else if (page) {', "} else if (request.entry) {\n    title = request.entry.title;\n    main = show(request.entry);\n  } else if (page) {");
  return at;
}
export const WORKS = (artist: string) => `const works = collection('portfolio', { label: 'Portfolio item', plural: 'Portfolio' }), artists = collection('${artist}', { label: 'Artist' });
export const work = works.pages('/work', html\`<article><h1>\${title}</h1><p>\${works.text('client')}</p>\${works.longText('story').unlessEmpty(s => html\`<div>\${s}</div>\`)}\${works.text('fee')}<b>\${works.choice('made-by', '${artist}')}</b></article>\`);
export const all = page('works', '/work', 'Work', html\`<ul>\${works.each(html\`<li><a href="\${address}">\${title}</a></li>\`, { none: html\`<li>Soon</li>\` })}</ul>\`);
export const people = artists.pages('/artists', html\`<h1>\${title}</h1>\${artists.longText('about').unlessEmpty(s => html\`<div>\${s}</div>\`)}\`);`;

export const ask = async (name: string, body: object = {}, cookie = owner) => { const r = await on.http('POST', `/api/release/${name}`, { cookie, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
export const visit = async (path: string, origin = site.origin) => { const r = await fetch(new URL(path, origin)); return r.status === 200 ? /<main>(.*?)<\/main>/s.exec(await r.text())![1]! : r.status; };
export const asServer = async (sql: string, ...values: unknown[]) => (await pool.query({ text: sql, values, rowMode: 'array' })).rows[0]![0] as string;
export const revision = new Map<string, number>();
/** Its ID, and that of its name. */
export const collection = async (label: string, plural: string, more: object = {}) => { const { collection: id } = await structure({ make: 'collection', label, plural, nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators', ...more }); return { id, name: JSON.parse(await asServer('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === id).nameField as string }; };
export const structure = async (asked: { [k: string]: unknown }) => { const said = JSON.parse(await asServer('SELECT change_structure($1, $2, $3, $4::jsonb)', SITE, me, randomUUID(), JSON.stringify(asked))); assert.equal(said.status, 'saved', JSON.stringify(said)); revision.set(said.collection, said.revision); return said as { collection: string; field: string }; };
export const field = async (collection: string, label: string, more: object = {}) => (await structure({ make: 'field', collection, base: revision.get(collection), label, type: 'text', shared: true, ...more })).field;
export async function save(id: string, change: { [fieldId: string]: Json }) {
  const drafts = draftGateway(draftsHost(pool, async () => {}), me, SITE), now = await drafts.read(id) as any;
  assert.equal((await drafts.save({ draftId: id, operationId: randomUUID(), baseRevision: now.draft.revision, body: { ...now.draft.body, ...change } })).status, 'saved');
}
export const make = async (collection: string, body: { [fieldId: string]: Json }) => { const id = (await asServer('SELECT create_once($1, $2, $3, $4)', SITE, me, randomUUID(), collection)).split(' ')[1]!; await save(id, body); return id; };
type Change = [record: string, field: string, value: Json];
export async function freeze(changes: Change[] | 'all', more: object = {}, cookie = owner, destinationId = 'test') {
  const { serving, design, differences } = await ask('compare', { destinationId }, cookie), all: [...Change, string?][] = changes === 'all' ? differences.map((d: any) => [d.recordId, d.fieldId, d.draft, d.corrected?.releaseId]) : changes;
  return ask('freeze', { operationId: randomUUID(), destinationId, expectedGeneration: serving.generation, note: '', ...(design?.next ? { design: design.next } : {}), changes: all.map(([recordId, fieldId, value, replaces]) => ({ recordId, fieldId, value, ...(replaces ? { replaces } : {}) })), ...more }, cookie);
}
export async function publish(changes: Change[] | 'all' = 'all', more: object = {}) {
  const made = await freeze(changes, more); assert.equal(made.status, 'frozen', JSON.stringify(made));
  return goes(made.candidateId);
}
export const goes = (candidateId: string) => out(candidateId, 'test');
export async function out(candidateId: string, destinationId: string) {
  const { candidate: c } = await ask('candidate', { candidateId });
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(act, { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId, expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' }, act);
  return c;
}
export const update = (at: string, agreed?: string) => updateSite(state.database, at, { agreed, builds: folders.builds });
export async function bring(at: string): Promise<string> { const r = await update(at); assert.ok('plan' in r, r.status); assert.equal((await update(at, r.mark)).status, 'done'); return planned(r.plan); }

/** A Production that Test’s releases can be brought to. `there` is what visitors get at an address of it. */
export async function stages() {
  const live = await serveSite(join(folders.delivery, 'production'), await freePort()), dev = await serveSite(join(folders.delivery, 'dev'), await freePort());
  await openStages(state.database, folders, { dev: dev.origin, test: site.origin, production: live.origin }, 'solo', async () => { throw new Error('nobody else is asked for'); });
  const between = (more: object = {}) => ask('between', { from: 'test', to: 'production', ...more });
  return {
    between, there: (path: string) => visit(path, live.origin), stop: async () => { await live.stop(); await dev.stop(); },
    /** Brings all that can come, and gives what was said of it before. */
    across: async (more: object = {}) => { const b = await between(more), r = await ask('bring', { operationId: randomUUID(), from: 'test', to: 'production', releaseId: b.from.releaseId, expectedGeneration: b.to.generation, choices: [], drops: [...new Set(b.drops.map((d: any) => d.fieldId))], removes: b.removes.map((r: any) => r.path), note: '', ...more }); assert.equal(r.status, 'frozen', JSON.stringify(r)); await out(r.candidateId, 'production'); return b; },
  };
}

before(async () => {
  site = await serveSite(join(folders.delivery, 'test'), await freePort());
  state = await bare(); mkdirSync(join(work, 'media')); writeFileSync(join(work, 'media', 'installation'), 'kit');
  on = await run(state, entry, { publishing: installedPublishing(folders, {}, undefined, documents.store), documents }); pool = draftsPool(state.database);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada); me = (await on.admin.query('SELECT owner FROM installation.installation')).rows[0].owner;
  await importSite(state.database, quarry); await openPublishing(state.database, folders, site.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
});
after(async () => { await pool?.end(); await on?.stop(); await site?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });
