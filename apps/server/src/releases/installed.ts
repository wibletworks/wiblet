import { get } from 'node:http';
import { join } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import type { RecordSchema } from '../../../admin/src/contracts.ts';
import { writeDelivery, type Source } from '../../../../internal/publishing/delivery.ts';
import { adminPool, type DatabaseSettings } from '../database.ts';
import { Stop } from '../installation.ts';
import { copyNames } from '../../../../internal/publishing/copies.ts';
import { tidy } from './copies.ts';
import { templateDesign, type Built } from './design.ts';
import type { Publishing } from './gateway.ts';
import { addRunner, endRunner } from './reports.ts';
import { addDestination, letRead, takeParts } from './setup.ts';
import { allow, isStage, letterOf, mend, setAddress, setTerms, STAGES, TERMS, termsOf, type Right, type StageId, type Terms } from './stages.ts';

/** The destination `wiblet publishing` makes: a site on this computer that only reads what was published. */
export const DESTINATION = 'test';
export interface Folders {
  /** Has a folder for each stage, which is all that stage reads. Nothing private goes in it but the key that lets people look at a private one. */
  delivery: string;
  /** Another place for the folders of some stages. In a container each has a volume of its own, so no stage can read another’s. */
  apart?: { [stage: string]: string };
  /** The site’s template, built for publishing. */
  builds: string;
}
export const folderOf = (folders: Folders, stage: string) => join(folders.apart?.[stage] ?? folders.delivery, stage);
interface Imported { id: string; digest: string; schema: RecordSchema }

const design = ({ id, schema }: Imported, template: string, builds: string): Promise<Built> => templateDesign(id, schema, template, builds);

/** `wiblet publishing`. Creates the test site, serving nothing yet, and says who does what there. Repeating it switches between the two. Gives the site’s fields, and what it calls its entries. */
export async function openPublishing(s: DatabaseSettings, folders: Folders, url: string, mode: 'solo' | 'team', colleague: (site: string) => Promise<string>): Promise<RecordSchema> {
  const admin = adminPool(s);
  try {
    const here = await siteIn(admin);
    if ((await admin.query('SELECT FROM releases.terms WHERE site = $1', [here.id])).rowCount) throw new Stop('This site has stages. The stages command says who does what there, and the stage and allow commands change one of them. Nothing was changed.');
    const kit = mode === 'team' ? await colleague(here.id) : undefined;
    await addDestination(s, here.id, { id: DESTINATION, label: 'Test site', url }, folderOf(folders, DESTINATION), await design(here, here.template, folders.builds));
    await takeParts(s, here.id, DESTINATION, here.owner, here.schema.fields.map(f => f.id), kit, folderOf(folders, DESTINATION));
    return here.schema;
  } finally { await admin.end(); }
}

/** Which of these should be private and can be reached at its address, but shows its pages to a stranger, or was started for another address. */
async function ajar(admin: Pool, site: string, reach: Reach): Promise<Ajar> {
  const found: Ajar = { open: [], elsewhere: [] };
  for (const { id, label, url } of (await admin.query('SELECT id, label, url FROM releases.destinations WHERE site = $1 ORDER BY id', [site])).rows as { id: string; label: string; url: string }[]) {
    if ((await termsOf(admin, site, id))?.access !== 'private') continue;
    const status = await new Promise<number | undefined>(ok => { get(new URL('/', reach[id] ?? url), { agent: false, headers: { host: new URL(url).host }, timeout: 3000 }, res => { res.resume(); ok(res.statusCode); }).on('error', () => ok(undefined)).on('timeout', function (this: { destroy(): void }) { this.destroy(); }); });
    // A stage that has trouble of its own shows nobody anything.
    if (status === 403) found.elsewhere.push(label); else if (status !== undefined && status !== 401 && status < 500) found.open.push(label);
  }
  return found;
}
/** Stages whose own program has to be started again: one from before it was private, or for another port. */
export interface Ajar { open: string[]; elsewhere: string[] }
/** Where this server finds each stage, if not at the address people use. */
export type Reach = { [stage: string]: string | undefined };

/**
 * `wiblet stages`. Adds the stages that are missing, each serving nothing, and makes a test site from before them one of the three. What that serves and
 * its history stay, and so does who may do what, unless `mode` is another than a stage has. Left out, a new stage gets the one the others have.
 * That is `jobs` where an owner chose under General that nobody approves their own work: the people with jobs are the reviewers, so it needs no colleague.
 */
export async function openStages(s: DatabaseSettings, folders: Folders, urls: { [stage in StageId]: string }, mode: 'solo' | 'team' | undefined, colleague: (site: string) => Promise<string>, reach: Reach = {}): Promise<{ mode: 'solo' | 'team' | 'jobs'; added: string[]; moved: string[]; arranged: string[]; empty: string[]; ajar: Ajar }> {
  const admin = adminPool(s);
  try {
    const here = await siteIn(admin), added: string[] = [], moved: string[] = [], arranged: string[] = [], empty: string[] = [], fields = here.schema.fields.map(f => f.id);
    // What each stage has now. One that nobody has a part in was cut short, or its operator took every right away: either way it takes a word to change.
    const now = new Map(((await admin.query(`SELECT d.id, (SELECT p.independent FROM releases.policies p WHERE p.site = d.site AND p.destination = d.id ORDER BY p.version DESC LIMIT 1) AS team,
      EXISTS (SELECT FROM releases.grants g WHERE g.site = d.site AND g.destination = d.id) AS parts,
      EXISTS (SELECT FROM releases.grants g WHERE g.site = d.site AND g.destination = d.id AND g.actor <> $2 AND g.actor NOT IN (SELECT t.actor FROM drafts.team($1) t)) AS helped FROM releases.destinations d WHERE d.site = $1`, [here.id, here.owner])).rows as { id: string; team: boolean; parts: boolean; helped: boolean }[]).map(d => [d.id, d]));
    const theirs = [...now.values()].find(d => d.parts), helped = [...now.values()].some(d => d.helped), wanted = mode ?? (!theirs?.team ? 'solo' : helped ? 'team' : 'jobs');
    const kit = wanted === 'team' && (mode || now.size < Object.keys(STAGES).length) ? await colleague(here.id) : undefined, built = await design(here, here.template, folders.builds);
    for (const [id, { label, terms }] of Object.entries(STAGES)) {
      const folder = folderOf(folders, id), was = now.get(id);
      await addDestination(s, here.id, { id, label, url: urls[id as StageId] }, folder, built, terms);
      if (!was) added.push(label);
      // A test site from before has none yet. Anything an operator has set since stays.
      else await setTerms(admin, here.id, id, folder, await termsOf(admin, here.id, id) ? {} : terms); // Nothing to change still puts its folder right.
      if (was && await setAddress(admin, here.id, id, urls[id as StageId])) moved.push(label);
      if (!was || mode && (!was.parts || was.team !== (mode === 'team') || mode === 'team' && !helped)) { await takeParts(s, here.id, id, here.owner, fields, kit, folder, wanted !== 'solo'); arranged.push(label); } else if (!was.parts) empty.push(label);
    }
    if (kit) await letRead(admin, here.id, kit, fields); // Also what was added since.
    return { mode: wanted, added, moved, arranged, empty, ajar: await ajar(admin, here.id, reach) };
  } finally { await admin.end(); }
}
async function siteIn(admin: Pool): Promise<Imported & { template: string; owner: string }> {
  const [here] = (await admin.query('SELECT s.id, s.digest, s.schema, s.template, i.owner FROM installation.sites s, installation.installation i')).rows;
  if (!here) throw new Stop('There is no site yet, so there is nothing to publish. Import one first. Nothing was changed.');
  return here;
}
async function stageHere(admin: Pool, id: string): Promise<{ site: string; label: string }> {
  const { id: site } = await siteIn(admin);
  if (!isStage(id)) throw new Stop(`There is no stage called ${id}. Use ${Object.keys(STAGES).join(', ')}. Nothing was changed.`);
  if (!await termsOf(admin, site, id)) throw new Stop('This site has no stages yet. Run the stages command first. Nothing was changed.');
  return { site, label: STAGES[id].label };
}
/** `wiblet stage`. One setting of one stage. */
/** `front` adds one address to the ones there are, and `need` one check, or another version of it. */
export async function setStage(s: DatabaseSettings, folders: Folders, id: string, { front, need, ...change }: Partial<Terms> & { front?: string; need?: { [check: string]: string } }, reach: Reach = {}): Promise<{ label: string; changed: boolean; ajar: Ajar }> {
  const admin = adminPool(s);
  try {
    const { site, label } = await stageHere(admin, id);
    if ((change.after !== undefined || change.together !== undefined) && id !== 'production') throw new Stop(`Only Production can ${change.after !== undefined ? 'come after another stage' : 'be approved together with another stage'}. Nothing was changed.`);
    if ((need || change.needs !== undefined) && id !== 'production') throw new Stop('Only Production can wait for a report. Nothing was changed.');
    if (need && !Object.entries(need).every(([check, version]) => /^[a-z][a-z0-9-]{0,40}$/.test(check) && /^[\w.-]{1,40}$/.test(version))) throw new Stop('Give the name of a check, like phone-controls, and its version, like 1. Nothing was changed.');
    const changed = await setTerms(admin, site, id, folderOf(folders, id), was => {
      if (need) return { needs: { ...was.needs, ...need } };
      if (front === undefined) return change;
      if (was.access === 'private') throw new Stop(`${label} is private, so nothing may stand in front of it and keep its pages. Nothing was changed.`);
      return { fronts: [...new Set([...was.fronts ?? [], front])].sort() };
    });
    const { open, elsewhere } = await ajar(admin, site, reach), its = (l: string) => l === label;
    return { label, changed, ajar: { open: open.filter(its), elsewhere: elsewhere.filter(its) } };
  } finally { await admin.end(); }
}
/** `wiblet runner`. A program that may report on copies that wait for the check it is named for. Gives its token, once, or null when it was removed. */
export async function setRunner(s: DatabaseSettings, name: string, remove = false): Promise<string | null> {
  if (!/^[a-z][a-z0-9-]{0,40}$/.test(name)) throw new Stop('Name it after its check, in small letters, digits and hyphens, like phone-controls. Nothing was changed.');
  const admin = adminPool(s);
  try {
    const { id: site } = await siteIn(admin);
    if (remove) { if (await endRunner(admin, site, name)) return null; throw new Stop(`There is no runner called ${name}. Nothing was changed.`); }
    const token = await addRunner(admin, site, name);
    if (!token) throw new Stop(`There is a runner called ${name} already, and its token isn’t kept here. For a new one, remove it first. What it said then stops counting. Nothing was changed.`);
    return token;
  } finally { await admin.end(); }
}
/** `wiblet allow`. What one person may do on one stage, in place of what they could. */
export async function allowOn(s: DatabaseSettings, folders: Folders, email: string, id: string, rights: Right[]): Promise<{ name: string; label: string }> {
  const admin = adminPool(s);
  try {
    const { site, label } = await stageHere(admin, id), person = (await admin.query('SELECT id, name FROM identity."user" WHERE email = $1', [email.toLowerCase()])).rows[0] as { id: string; name: string } | undefined;
    if (!person) throw new Stop(`Nobody here signs in as ${email}. Nothing was changed.`);
    await allow(admin, site, id, folderOf(folders, id), person.id, rights);
    return { name: person.name, label };
  } finally { await admin.end(); }
}

/**
 * What a running server needs to publish, or undefined until there is a destination. The site can be imported or updated and
 * the commands above run while it is up, so it looks each time what is there. It has only the server’s own login. The test site comes
 * first, because a screen that knows one destination shows the first. `copies` is the address of the program that shows whole copies, if there is one, and `large` where the documents of a release come from.
 */
export function installedPublishing(folders: Folders, reach: Reach | string = {}, copies?: string, large?: Source): (pool: Pool) => Promise<Publishing[] | undefined> {
  const at: Reach = typeof reach === 'string' ? { [DESTINATION]: reach } : reach, mended = new Set<string>(), looked = new Map<string, number>();
  let ready: { digest: string; made: Promise<Omit<Publishing, 'destination' | 'delivery'>> } | undefined;
  return async pool => {
    const { rows: [now] } = await pool.query(`SELECT site ->> 'digest' AS digest, site ->> 'id' AS id, (SELECT json_agg(DISTINCT a.destination) FROM releases.activations a WHERE a.site = i.site ->> 'id') AS stages FROM (SELECT installation.version() AS site) i`);
    const stages: string[] = JSON.parse(now?.stages ?? '[]');
    if (!stages.length) return undefined;
    if (ready?.digest !== now.digest) {
      const made = (async () => {
        const { rows: [{ schema, template }] } = await pool.query('SELECT installation.imported_schema($1) AS schema, installation.template($1) AS template', [now.digest]);
        const site: Imported = { ...now, schema: JSON.parse(schema) }; // This login gets every value as text.
        return { builds: folders.builds, schema: site.schema, design: await design(site, template, folders.builds) };
      })(), mine = ready = { digest: now.digest, made };
      made.catch(() => { if (ready === mine) ready = undefined; });
    }
    const same = await ready!.made;
    for (const stage of stages) if (!mended.has(stage)) {
      // One that can’t be put right is that stage’s trouble. It is tried again with the next request.
      await mendIn(pool, now.id, stage, folderOf(folders, stage)).then(() => mended.add(stage), error => { console.error(`The folder of ${stage} can’t be put right: ${String(error?.code ?? error?.name)}`); });
    }
    // What is left of copies that ended. None of it is shown any more, so this waits for nobody.
    for (const stage of stages) if (Date.now() - (looked.get(stage) ?? 0) > LOOK) {
      looked.set(stage, Date.now());
      const folder = folderOf(folders, stage);
      await copyNames(folder).then(names => names.length ? inTurn(pool, now.id, stage, c => tidy(async (q, values) => (await c.query({ text: q, values, rowMode: 'array' })).rows[0]?.[0], { site: now.id, stage, folder }), 'SKIP LOCKED') : undefined)
        .catch(error => { console.error(`What is left of copies on ${stage} can’t be removed: ${String(error?.code ?? error?.name)}`); });
    }
    return [DESTINATION, ...Object.keys(STAGES)].filter((id, n, order) => stages.includes(id) && order.indexOf(id) === n).map(id => {
      const folder = folderOf(folders, id), found = at[id];
      return { ...same, destination: id, folder, delivery: writeDelivery(folder, undefined, letterOf(id)), ...(found ? { reach: found } : {}), ...(copies ? { copies } : {}), ...(large ? { large } : {}) };
    });
  };
}
/** How often a running server looks for copies that ended, at most. */
const LOOK = 60_000;
/** In the stage’s turn, so a command that has closed the folder and not yet committed isn’t undone. */
const mendIn = (pool: Pool, site: string, stage: string, folder: string) => inTurn(pool, site, stage, async c => {
  const { rows: [now] } = await c.query(TERMS, [site, stage]);
  await mend(folder, stage, now && JSON.parse(now.body));
});
async function inTurn(pool: Pool, site: string, stage: string, work: (c: PoolClient) => Promise<void>, busy: '' | 'SKIP LOCKED' = ''): Promise<void> {
  const c = await pool.connect();
  let broken = true;
  try {
    await c.query("BEGIN; SET LOCAL lock_timeout = '3s'");
    if ((await c.query(`SELECT id FROM releases.destinations WHERE site = $1 AND id = $2 FOR UPDATE ${busy}`, [site, stage])).rowCount) await work(c);
    await c.query('COMMIT'); broken = false;
  } finally { c.release(broken); }
}
