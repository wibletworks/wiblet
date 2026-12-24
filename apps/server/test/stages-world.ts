// The small invented site of release-world.ts with three stages: real folders, a real site program for each and one set of drafts.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { served } from '../../admin/example/fixture.ts';
import type { BringChoice, BringRequest, Candidate, Change, Intent, Take } from '../../admin/src/release-contracts.ts';
import type { Json } from '../../admin/src/contracts.ts';
import { writeDelivery, type Step } from '../../../internal/publishing/delivery.ts';
import { serveSite } from '../../site/src/serve.ts';
import { draftsHost, draftsPool } from '../src/database.ts';
import { buildDesign, type Built } from '../src/releases/design.ts';
import { releases, type Publishing } from '../src/releases/gateway.ts';
import { addDestination, allowReleasing } from '../src/releases/setup.ts';
import { allow, letterOf, setTerms, STAGES, type Right, type StageId, type Terms } from '../src/releases/stages.ts';
import { GALLERY, SITE, world } from './release-world.ts';

export const ORDER: StageId[] = ['test', 'production', 'dev'];

export async function stagesWorld(name: string) {
  const w = await world(name), pool = draftsPool(w.database);
  const folders: { [stage in StageId]: string } = { test: w.delivery, dev: join(w.folder, 'dev'), production: join(w.folder, 'production') };
  const sites = { test: w.site, dev: await serveSite(folders.dev, 0), production: await serveSite(folders.production, 0) };
  for (const id of ['dev', 'production'] as const) {
    await addDestination(w.database, SITE, { id, label: STAGES[id].label, url: sites[id].origin }, folders[id], w.design, STAGES[id].terms);
    await allowReleasing(w.database, SITE, id, 'jo', ['prepare']);
    await allowReleasing(w.database, SITE, id, 'kit', ['approve', 'publish']);
  }
  await setTerms(w.admin, SITE, 'test', folders.test, STAGES.test.terms);

  const stage = (id: StageId, more: Partial<Publishing> = {}): Publishing => ({ destination: id, delivery: writeDelivery(folders[id], undefined, letterOf(id)), builds: w.builds, design: w.design, schema: w.schema, folder: folders[id], ...more });
  /** `more` changes one stage or all of them for this person, as another version of the server or one that stops half-way would. */
  const as = (actor: string, more: { [stage in StageId]?: Partial<Publishing> } & { all?: Partial<Publishing> } = {}) =>
    releases(draftsHost(pool, async () => {}), { actor, name: actor[0]!.toUpperCase() + actor.slice(1) }, SITE, ORDER.map(id => stage(id, { ...more.all, ...more[id] })));
  const stopping = (id: StageId, at: (step: Step) => Promise<void> | void) => ({ [id]: { delivery: writeDelivery(folders[id], at, letterOf(id)) } });
  const live = async (id: StageId) => (await stage(id).delivery.live())!;
  const intent = (c: Candidate, more: Partial<Intent> = {}): Intent => ({ operationId: w.op(), candidateId: c.id, digest: c.digest, destinationId: c.destination.id, expectedGeneration: c.base.generation, policyVersion: c.policyVersion, ...more });
  async function copy(id: string, actor = 'kit', by = as(actor)): Promise<Candidate> {
    const r = await by.candidate(id);
    assert.equal(r.status, 'ok', JSON.stringify(r));
    return (r as { candidate: Candidate }).candidate;
  }
  const made = async (r: { status: string }) => { assert.equal(r.status, 'frozen', JSON.stringify(r)); return copy((r as unknown as { candidateId: string }).candidateId); };
  const freeze = async (id: StageId, changes: Change[], more: object = {}, by = as('jo')) => by.freeze({ operationId: w.op(), destinationId: id, expectedGeneration: (await live(id)).generation, changes, note: '', ...more });
  const frozen = async (id: StageId, changes: Change[], more: object = {}, by = as('jo')) => made(await freeze(id, changes, more, by));
  async function approve(c: Candidate) { assert.deepEqual(await as('kit').approve(intent(c)), { status: 'applied' }); return copy(c.id); }
  async function publish(c: Candidate): Promise<Candidate> {
    const ready = c.approval ? c : await approve(c);
    assert.deepEqual(await as('kit').activate(intent(ready)), { status: 'applied' });
    await as('kit').check({ candidateId: c.id, generation: c.base.generation + 1 });
    return copy(c.id);
  }
  /** What a stranger gets, or someone with this cookie. */
  async function visit(id: StageId, path: string, cookie = '') {
    const r = await fetch(sites[id].origin + path, { redirect: 'manual', headers: { cookie } });
    return { status: r.status, text: await r.text(), headers: r.headers };
  }
  /** Lets one person in, as following the link in the admin does. */
  async function enter(id: StageId, actor = 'kit'): Promise<string> {
    const url = await as(actor).visit(id);
    assert.ok(url, `${actor} can’t open ${id}`);
    const r = await fetch(url, { redirect: 'manual' });
    assert.equal(r.status, 303, await r.text());
    return r.headers.get('set-cookie')!.split(';')[0]!;
  }
  const page = async (id: StageId, path = '/exhibitions/tides') => (await visit(id, path, id === 'production' ? '' : await enter(id))).text;
  let designs = 0;
  /** Another version of the site’s page design. */
  async function redesign(change: (code: string) => string): Promise<Built> {
    const from = readFileSync(GALLERY, 'utf8').replaceAll('../../../', `${new URL('../../', import.meta.url).pathname}`).replaceAll('./design.ts', new URL('../src/releases/design.ts', import.meta.url).pathname);
    const file = join(w.folder, `design-${++designs}.ts`), code = change(from);
    assert.notEqual(code, from);
    writeFileSync(file, code);
    return buildDesign(file, w.builds);
  }
  const coloured = (colour: string) => redesign(code => code.replace("'public', look).html;", `'public', look).html.replace('</style>', 'h1{color:${colour}}</style>');`));
  const everything = () => (['tides', 'banks'] as const).flatMap(id => Object.entries(served[id]!).map(([fieldId, value]): Change => ({ recordId: id, fieldId, value })));
  /** Two exhibitions in the drafts. Nothing is published. */
  async function drafts() { for (const id of ['tides', 'banks']) { await w.exhibition(id); await w.edit('ana', id, served[id]!); } }
  const change = (fieldId: string, value: Json, recordId = 'tides'): Change => ({ recordId, fieldId, value });

  /** A correction of one field, chosen over a newer one there if there is one. */
  async function correct(id: StageId, fieldId: string, value: Json, recordId = 'tides'): Promise<Candidate> {
    const d = (await as('jo').compare({ recordId, destinationId: id }))!.differences.find(x => x.recordId === recordId && x.fieldId === fieldId);
    return frozen(id, [{ ...change(fieldId, value, recordId), ...(d?.corrected ? { replaces: d.corrected.releaseId } : {}) }]);
  }

  const between = async (from: StageId, to: StageId, more: { choices?: BringChoice[]; design?: Take } = {}, by = as('jo')) => by.between({ from, to, ...more });
  /** Brings what one stage serves to another, agreeing to whatever would be lost. */
  async function bring(from: StageId, to: StageId, more: Partial<BringRequest> = {}, by = as('jo')) {
    const b = await between(from, to, { ...(more.choices ? { choices: more.choices } : {}), ...(more.design ? { design: more.design } : {}) }, by);
    return by.bring({ operationId: w.op(), from, to, releaseId: (await live(from)).releaseId, expectedGeneration: (await live(to)).generation, choices: [], drops: b?.drops.map(d => d.fieldId) ?? [], removes: b?.removes.map(r => r.path) ?? [], note: '', ...more });
  }
  const brought = async (from: StageId, to: StageId, more: Partial<BringRequest> = {}) => made(await bring(from, to, more));

  return { ...w, w, pool, between, bring, brought, folders, sites, stage, as, stopping, live, intent, copy, made, freeze, frozen, approve, publish, visit, enter, page, redesign, coloured, everything, drafts, change, correct,
    terms: (id: StageId, to: Partial<Terms>) => setTerms(w.admin, SITE, id, folders[id], to),
    allowed: (id: StageId, who: string, rights: Right[]) => allow(w.admin, SITE, id, folders[id], who, rights),
    async stop() { await Promise.all([sites.dev.stop(), sites.production.stop(), pool.end()]); await w.stop(); } };
}
export type StagesWorld = Awaited<ReturnType<typeof stagesWorld>>;
