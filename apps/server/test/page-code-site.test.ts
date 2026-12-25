import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '../../admin/src/contracts.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { Broken } from '../src/project.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { planned, updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { project, remove } from './parts-project.ts';

// A site that was imported with its parts in wiblet.json, used, and then moved to fields in its page code: docs/editable-pages.md.
const work = mkdtempSync(join(tmpdir(), 'wiblet-page-code-')), entry = join(work, 'main.ts'), delivery = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, folders: string[] = [];
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const helper = fileURLToPath(new URL('../../../projects/quarry-steps/template/', import.meta.url)), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let state: Installation, on: Running, visitors: Awaited<ReturnType<typeof serveSite>>, owner: string;
const old = (): string => { const at = project({ change: m => { m.parts.menus.pop(); } }); folders.push(at); return at; };

const CODE = {
  home: "html`<h1>${title}</h1>${text('lead', 'Bring a coat.', { label: 'Opening line' }).unlessEmpty(w => html`<p>${w}</p>`)}${picture('poster', { asset: 'lamp', alt: 'A paper lamp' })}<ul>${now => raw(Object.entries<any>(now.records).map(([id, r]) => '<li><a href=\"/walks/' + id + '\">' + esc(r.title || 'A walk') + '</a>').join(''))}</ul>`",
  plain: "html`<h1>${title}</h1>${text('lead').unlessEmpty(w => html`<p>${w}</p>`)}${longText('words').unlessEmpty(w => html`<p>${w}</p>`)}`",
};
/** The same site with its fields in its code. */
function coded({ home, plain }: { home?: (was: string) => string; plain?: (was: string) => string } = {}): string {
  const at = old(), file = join(at, 'wiblet.json'), m = JSON.parse(readFileSync(file, 'utf8')); delete m.parts; writeFileSync(file, JSON.stringify(m, null, 2));
  for (const name of ['wiblet.ts', 'contract.ts']) cpSync(join(helper, name), join(at, name));
  writeFileSync(join(at, 'pages.ts'), `import { css, declare, design, details, html, longText, menu, page, picture, raw, template, text, title } from './wiblet.ts';
export const esc = (v: any) => String(v ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
const home = page('home', '/', 'Tonight', ${(home ?? (x => x))(CODE.home)}, { template: 'front', label: 'Front page' });
const plain = template('plain', 'Words', ${(plain ?? (x => x))(CODE.plain)}, { help: 'A heading and text.' }), about = plain.page('about', '/about', 'About');
export const top = menu('main', 'Main menu', [home, about, { label: 'Write', href: 'mailto:hello@example.test' }]).unlessEmpty(links => html\`<nav>\${links}</nav>\`);
export const foot = details.text('phone', '01 234').unlessEmpty(phone => html\`<p>\${phone}</p>\`);
export const look = css\`:root{--accent:\${design.colour('accent', '#1d2526')};--corners:\${design.option('corners', { round: 'Round', square: 'Square' }, 'square').as(c => c === 'round' ? '9px' : '0')}}\`;
export const kept = declare(about, home, top, foot, look);`);
  writeFileSync(join(at, 'site.ts'), `import { esc, foot, kept, look, top } from './pages.ts';
export const parts = kept.parts;
export const pages = (records: any) => Object.keys(records).map(id => ({ path: '/walks/' + id, label: 'A walk' }));
export function render(request: any) {
  const occurrences: any[] = [], show = kept.show(request, occurrences), id = request.path.split('/')[2], walk = request.records[id];
  const main = request.page ? show(request.page) : walk ? '<h1>' + esc(walk.title) + '</h1>' : '<h1>There is nothing here</h1>';
  return { occurrences, html: '<!doctype html><html lang="en"><head><title>' + esc(request.page?.title ?? walk?.title) + '</title><style>' + show(look) + '</style></head><body>' + (show(top) || '<nav></nav>') + '<main>' + main + '</main><footer>' + show(foot) + '</footer></body></html>' };
}`);
  return at;
}

const update = (at: string, agreed?: string) => updateSite(state.database, at, { agreed, builds: delivery.builds });
async function bring(at: string): Promise<string> { const r = await update(at); assert.ok('plan' in r, r.status); assert.equal((await update(at, r.mark)).status, 'done'); return planned(r.plan); }
const refused = async (at: string) => { try { await update(at); } catch (error) { if (error instanceof Broken) return error.problems.map(p => ({ ...p, file: p.file.split('/').at(-1) })); throw error; } return []; };
const read = async (id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json.draft;
const save = async (id: string, change: { [fieldId: string]: Json }) => { const now = await read(id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie: owner, body: { draftId: id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } }); assert.equal(r.json.status, 'saved', r.text); };
const drafts = async () => (await on.admin.query('SELECT m.name, d.revision::int, d.body FROM drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d ORDER BY 1')).rows;
const ask = async (name: string, body: object) => (await on.http('POST', `/api/release/${name}`, { cookie: owner, body })).json;
const front = async () => (await fetch(visitors.origin)).text();
async function publish(): Promise<string> {
  const { serving, design, differences } = await ask('compare', { destinationId: 'test' });
  const made = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', ...(design?.next ? { design: design.next } : {}), changes: differences.map((d: any) => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })) }); assert.equal(made.status, 'frozen', JSON.stringify(made));
  const { candidate: c } = await ask('candidate', { candidateId: made.candidateId });
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(act, { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' }, act);
  return c.id;
}

before(async () => {
  visitors = await serveSite(join(delivery.delivery, 'test'), await freePort()); state = await bare(); on = await run(state, entry, { publishing: installedPublishing(delivery) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
  await importSite(state.database, old()); await openPublishing(state.database, delivery, visitors.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
});
after(async () => { await on?.stop(); await visitors?.stop(); stopDatabase(); for (const at of folders) remove(at); rmSync(work, { recursive: true, force: true }); });

test('moving the fields into the page code keeps every word, and what visitors have', { timeout: 60_000 }, async () => {
  await save('home', { lead: 'Bring two coats.' }); await save('about', { words: 'Ours.', page_path: '/us' }); await save('site_details', { phone: '99' }); await publish();
  const before = await drafts(), seen = await front(), text = await bring(coded());
  assert.match(seen, /Bring two coats/); assert.deepEqual(await drafts(), before, 'no draft has another word or another edit'); assert.equal(await front(), seen);
  assert.doesNotMatch(text, /Pages people edit|Menus|Site details|Design|Gone|New/, 'there is nothing to say of the fields'); assert.match(text, /Every page looks the same as before\./);
  assert.equal((await update(coded())).status, 'already');
  await save('home', { lead: 'Bring three.' }); await publish(); assert.match(await front(), /<p>Bring three\.<\/p>/);
});

test('words of a page that become a field start as they were, there and nowhere else', async () => {
  await save('about', { words: null });
  const next = coded({ home: was => was.replace('</h1>', "</h1><p>${text('hint', 'Lamps are by the gate.')}</p>") }), had = await drafts(), seen = await front(), text = await bring(next);
  assert.match(text, /New: Hint, one line of text\. It starts with the project’s words in Tonight\./, 'no other page shows it');
  const now = await drafts(); assert.deepEqual(now.map(d => [d.name, d.revision, d.body.hint ?? null]), had.map(d => d.name === 'home' ? ['home', d.revision + 1, 'Lamps are by the gate.'] : [d.name, d.revision, null])); const [was, is] = [had, now].map(all => all.find(d => d.name === 'home'));
  assert.deepEqual(is, { name: 'home', revision: was.revision + 1, body: { ...was.body, hint: 'Lamps are by the gate.' } });
  assert.equal(await front(), seen, 'visitors have it once it is published');
  // The same field on another page brings that page’s words along, though the site has the field already.
  const both = coded({ home: was => was.replace('</h1>', "</h1><p>${text('hint', 'Lamps are by the gate.')}</p>"), plain: was => was.replace('</h1>', "</h1><p>${text('hint', 'Two lamps and a door.')}</p>") });
  const said = await bring(both); assert.match(said, /Pages made with Words show Hint too\. Hint starts with the project’s words in About\./); assert.doesNotMatch(said, /with something else/); assert.equal((await read('about')).body.hint, 'Two lamps and a door.');
  // A page that someone gave another design doesn’t show it, so nothing is said of that page.
  await save('home', { page_template: 'plain' }); const bell = await update(coded({ home: was => was.replace('</h1>', "</h1><p>${text('bell', 'Ring twice.')}</p>") })); assert.ok('plan' in bell);
  assert.match(planned(bell.plan), /New: Bell, one line of text\. No page here shows it yet\./); await save('home', { page_template: 'front' });
  // Emptied by someone, it stays empty, whatever the code goes on to say.
  await save('home', { hint: null }); const other = coded({ home: was => was.replace('</h1>', "</h1><p>${text('hint', 'Lamps are by the door.')}</p>"), plain: was => was.replace('</h1>', "</h1><p>${text('hint', 'Two lamps and a door.')}</p>") });
  assert.match(await bring(other), /The project now starts Tonight with something else\. The page here keeps what it has\./); assert.equal((await read('home')).body.hint, null);
});

test('a field that leaves the code keeps its words, and has them when it comes back', async () => {
  const lead = (was: string) => was.replace(/\$\{text\('lead'.*?<\/p>`\)\}/, ''), without = coded({ home: lead, plain: lead });
  const text = await bring(without); assert.match(text, /Gone from the form: Opening line\. What is in it in 1 page stays in the draft, and comes back if a later version has “lead” again\./);
  assert.equal((await drafts()).find(d => d.name === 'home').body.lead, 'Bring three.');
  assert.match(await bring(coded()), /Back again: Opening line, with what was in it\./); assert.equal((await read('home')).body.lead, 'Bring three.');
});

test('what would change the meaning of someone’s words is refused at the line in the code', async () => {
  const [kind] = await refused(coded({ home: was => was.replace("text('lead', 'Bring a coat.', { label: 'Opening line' })", "picture('lead')"), plain: was => was.replace("text('lead')", "picture('lead')") }));
  assert.match(kind!.says, /^Lead \(lead\) was one line of text, and would become a picture\./); assert.deepEqual([kind!.file, kind!.line], ['pages.ts', 3]); assert.match(kind!.source!, /picture\('lead'\)/);
  const at = coded(), file = join(at, 'pages.ts'); writeFileSync(file, readFileSync(file, 'utf8').replace("declare(about, home,", 'declare(home,').replace('[home, about,', '[home,'));
  const [gone] = await refused(at); assert.match(gone!.says, /^The template Words \(plain\) is gone, and 1 page uses it: About\.$/);
});
