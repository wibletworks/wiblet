import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import type { Body, Field, ReadyField, SiteParts } from '../../admin/src/contracts.ts';
import type { HeldEntries } from '../../admin/src/entry-pages.ts';
import { PAGE } from '../../admin/src/site.ts';
import { adminPool, type DatabaseSettings } from './database.ts';
import { NotAsShown } from './import.ts';
import { Stop } from './installation.ts';
import { LOST } from './checking.ts';
import { isAmiss, keepSource, mendSource, type Source } from './origin/records.ts';
import { Broken, check, seen, sound, type Problem, type Project } from './project.ts';
import { mediaLink } from './releases/drawing.ts';
import { templateDesign } from './releases/design.ts';
import { finish } from './stored.ts';
import { keptAfter, planEntries, planParts, type HeldPart } from './update-parts.ts';
import { alike, clean, few, filled, lower, nameIn, OWN_KINDS, short, TYPES } from './update-words.ts';

/** What is on the installation, as far as a newer version of its project touches it. */
export interface Now {
  id: string; name: string; digest: string; template: string;
  /** The project’s own collection. `fields` are all of its fields in order, with the ones an owner added. */
  collection: string; revision: number; label: string; plural: string; titleField: string;
  /** It only stands there, as the project has no entries of its own. Nobody can make one, so nothing is said of any. */
  none: boolean;
  fields: Field[]; retired: Field[]; ready: ReadyField[];
  /** Fields that an owner put away. They keep their IDs, and not their names. */
  away: Field[];
  /** Every field ID on the site. Each is used once, for good. */
  known: { [fieldId: string]: { collection: string; owner: 'project' | 'site'; type: string; target: string | null; shared: boolean } };
  /** The collections an owner made, and their entries by name. One that was put away keeps its ID and its entries, and not its name. `off` are fields of it that were put away. */
  others: { id: string; label: string; plural: string; nameField: string; apart: boolean; away: boolean; off: Field[]; entries: { id: string; name: string; body: Body }[] }[];
  /** What each earlier version of the project said a field is, in the form or only ready for. A release can still be drawn with that design. */
  past: { [fieldId: string]: string[] };
  /** What a field can link to. `sum` is of a picture’s bytes. `added`: someone added it here, so no version of the project has it. */
  targets: { kind: string; id: string; label: string; sum: string | null; added: boolean; document?: { file: string; type: string; size: number } | null }[];
  entries: { id: string; body: Body }[];
  /** The site’s own pages, menus and settings: what the project here says of them, the collection of each, and their entries. */
  given: SiteParts | null; parts: { [part: string]: HeldPart }; kept: { [entry: string]: Body };
  /** Of each page, the fields that ever had something in them there. Those are never filled by a project again. */
  ever: { [entry: string]: string[] };
  /** Copies that could still be published, and what external agents may set now. */
  waiting: number; agents: { client: string; fields: string[] }[]; publishes: boolean;
}
export interface Plan {
  /** Why it can’t be done, if it can’t. */
  refused: Problem[];
  /** What it does, one line each, under a heading. */
  says: { about: string; lines: string[] }[];
}
export type Updated = { project: Project } & ({ status: 'already'; /** But where it is from wasn’t kept, and is now. */ mended?: true } | { status: 'done' } | { status: 'shown' | 'moved'; plan: Plan; mark: string });

const sum = (text: string) => createHash('sha256').update(text).digest('hex');
/**
 * The fields the project has once it is here. A design can be ready for a field that an earlier version had in the form. An
 * owner can’t add one with that ID any more, so it stays the project’s, after the ones it lists, with the label it has there.
 */
function taken(now: Now, p: Project): Project {
  const adopted = (p.schema.ready ?? []).flatMap(r => now.known[r.id]?.owner === 'project' && now.known[r.id]!.collection === now.collection ? [...now.fields, ...now.retired].filter(f => f.id === r.id).map(f => ({ ...f, label: r.label })) : []);
  if (!adopted.length) return p;
  const ids = new Set([...p.schema.fields, ...adopted].map(f => f.id));
  const fields = [...p.schema.fields, ...adopted.map(f => { if (f.type !== 'date' || !f.notBefore || ids.has(f.notBefore)) return f; const { notBefore: _, ...rest } = f; return rest; })];
  return { ...p, schema: { ...p.schema, fields }, links: [...p.links, ...adopted.flatMap(f => { const kind = now.known[f.id]!.target; return kind ? [{ field: f.id, kind }] : []; })] };
}

/** Compares a sound project with what is here. It asks nothing and changes nothing. */
export function planUpdate(now: Now, given: Project): Plan {
  const p = taken(now, given);
  const file = join(p.at, 'wiblet.json'), refused: Problem[] = [], says: Plan['says'] = [];
  const no = (reason: string, fix: string, id?: string) => { refused.push({ ...((id === undefined ? undefined : p.written(id)) ?? { file }), says: reason, fix }); };
  const about = (heading: string, lines: string[]) => { if (lines.length) says.push({ about: heading, lines }); };
  const { schema } = p, one = lower(schema.label), several = lower(schema.plural ?? `${schema.label}s`), n = (count: number) => `${count} ${count === 1 ? one : several}`;
  const titled = (e: Now['entries'][number]) => nameIn(e.body, now.titleField) || 'one without a title';
  const holding = (field: string) => now.entries.filter(e => filled(e.body[field]));
  const target = (field: string) => p.links.find(l => l.field === field)?.kind ?? null;
  const theirs = now.fields.filter(f => now.known[f.id]?.owner === 'site');
  /** A design from before can’t be drawn on a site where the field is something else. */
  const other = (id: string, type: string) => now.past[id]?.find(was => !alike(was, type));

  // ---- Fields ----
  const fields: string[] = [], mine = new Set(schema.fields.map(f => f.id));
  if (schema.none && schema.titleField !== now.titleField) no(`This site has a collection of its own, ${now.plural ?? now.label}, and wiblet.json says nothing of entries now.`, 'keep "schema" and "fixtures". The pages don’t have to show any of it.');
  else if (schema.titleField !== now.titleField) no(`Each ${one} goes by its ${now.titleField}, and here it would go by ${schema.titleField}.`, `set "titleField" back to "${now.titleField}". You can give that field another label.`);
  for (const f of schema.fields) {
    const has = now.known[f.id], was = now.fields.find(x => x.id === f.id) ?? now.retired.find(x => x.id === f.id);
    if (!has) {
      const collection = now.others.find(c => c.id === f.id)?.label ?? (f.id === now.collection ? now.label : undefined);
      if (collection) no(`The new field ${f.id} has the ID of ${collection}, a collection on this site.`, 'give the field another ID. Each is used once on a site.');
      const was = other(f.id, f.type);
      if (was) no(`An earlier version’s pages were ready for ${f.id} as ${TYPES[was]}, and here it would be ${TYPES[f.type]}. Nobody could go back to a release made with them.`, 'give the field another ID.');
      fields.push(`New: ${f.label}, ${TYPES[f.type]}. It is empty in ${now.entries.length ? n(now.entries.length) : `every new ${one}`}.`);
    } else if (has.owner === 'site') {
      const here = has.collection === now.collection;
      no(`${f.id} is a field that an owner added in the admin${here ? '' : ' to another collection'}${now.away.some(x => x.id === f.id) ? ' and put away' : ''}, so the project can’t bring one with that ID.`,
        here && ['text', 'long-text', 'date', 'choice'].includes(f.type) ? `keep it under "ready", where the page design can use it, or give the project’s field another ID.` : 'give the project’s field another ID.');
    } else if (has.collection !== now.collection) no(`${f.id} is a field of ${Object.values(now.parts).find(x => x.collection === has.collection)?.label ?? has.collection} on this site, so ${several} can’t have one with that ID.`, 'give the field another ID. Each is used once on a site.');
    else if (!was || (has.target !== target(f.id)) || !alike(was.type, f.type)) {
      const kind = (type: string, list: string | null) => type === 'choice' ? `a choice from ${list}` : TYPES[type]!;
      no(`${f.label} (${f.id}) was ${kind(was?.type ?? has.type, has.target)}, and would become ${kind(f.type, target(f.id))}. What people wrote in it would mean something else.`,
        `give the new field an ID of its own. ${f.id} then leaves the form, and everything in it is kept.`);
    } else {
      if (was.type === 'long-text' && f.type === 'text') {
        const lines = now.entries.filter(e => /[\r\n]/.test(String(e.body[f.id] ?? '')));
        if (lines.length) no(`${f.label} (${f.id}) would become one line of text, but it has several lines in ${n(lines.length)}: ${few(lines.map(titled))}.`, 'keep "long-text", or put each of those on one line first.');
      }
      if (now.retired.some(x => x.id === f.id)) fields.push(`Back again: ${f.label}, with what ${holding(f.id).length ? `${n(holding(f.id).length)} had in it` : 'was in it, which is nothing'}.`);
      else {
        if (was.label !== f.label) fields.push(`${was.label} is now called ${f.label}.`);
        if (was.type !== f.type) fields.push(`${f.label} is now ${TYPES[f.type]}. What is in it stays.`);
        if (was.help !== f.help) fields.push(`${f.label} has ${f.help === undefined ? 'no help any more' : 'other help'}.`);
        const after = (x: Field) => x.type === 'date' ? x.notBefore : undefined;
        if (was.type === 'date' && after(was) !== after(f)) fields.push(after(f) ? `${f.label} can’t come before ${schema.fields.find(x => x.id === after(f))!.label} any more.` : `${f.label} no longer has to follow another date.`);
        if (given.schema.ready?.some(r => r.id === f.id) && !now.ready.some(r => r.id === f.id)) fields.push(`${f.label} stays in the form, because the pages are still ready for it.`);
      }
      // Asked of what is here with the new rule, so also when the other date is what came back.
      const first = f.type === 'date' ? f.notBefore : undefined;
      if (first && !(was.type === 'date' && was.notBefore === first && now.fields.some(x => x.id === f.id) && now.fields.some(x => x.id === first))) {
        const early = now.entries.filter(({ body }) => typeof body[first] === 'string' && typeof body[f.id] === 'string' && body[f.id]! < body[first]!);
        if (early.length) fields.push(`${f.label} comes before ${schema.fields.find(x => x.id === first)!.label} in ${n(early.length)}: ${few(early.map(titled))}. Nothing is changed there, but ${early.length === 1 ? 'it' : 'each'} has to be put right before it can go out.`);
      }
    }
  }
  const gone = now.fields.filter(f => now.known[f.id]?.owner === 'project' && !mine.has(f.id));
  for (const f of gone) {
    const held = holding(f.id);
    fields.push(`Gone from the form: ${f.label}. ${held.length ? `${n(held.length)} ${held.length === 1 ? 'has' : 'have'} something in it: ${few(held.map(titled))}. That stays in ${held.length === 1 ? 'its draft' : 'their drafts'}, and comes back if a later version has “${f.id}” again.` : 'Nothing is in it.'}`);
  }
  const order = (list: Field[]) => list.map(f => f.id).filter(id => mine.has(id) && now.fields.some(f => f.id === id)).join();
  if (order(now.fields) !== order(schema.fields)) fields.push('The fields are in another order.');
  if (theirs.length) fields.push(`Kept as ${theirs.length === 1 ? 'it is' : 'they are'}: ${few(theirs.map(f => f.label), 10)}, which an owner added.`);
  for (const f of theirs) if (schema.fields.some(x => x.label.toLowerCase() === f.label.toLowerCase())) no(`The project would have a field called ${f.label}, and an owner added one with that name.`, 'give it another label, or have the owner rename theirs under Collections and fields first.');

  for (const f of p.schema.fields.slice(given.schema.fields.length)) for (const other of given.schema.fields) if (other.label.toLowerCase() === f.label.toLowerCase()) no(`Two fields would be called ${f.label}: ${other.id}, and ${f.id}, which stays in the form because the pages are still ready for it.`, `give one of them another label, or take ${f.id} out of "ready".`);

  // ---- What the design is ready for ----
  const ready: string[] = [];
  for (const r of schema.ready ?? []) {
    const has = now.known[r.id];
    const was = has ? undefined : other(r.id, r.type);
    if (was) no(`The design is ready for ${r.id} as ${TYPES[r.type]}, and an earlier version’s was as ${TYPES[was]}. Nobody could go back to a release made with that one.`, 'match its type, or give this another ID.');
    if (has && (has.collection !== now.collection || !alike(has.type, r.type))) no(`The design is ready for ${r.id} as ${TYPES[r.type]}, but on this site that is ${has.collection === now.collection ? TYPES[has.type] : 'a field of another collection'}.`, 'match its type, or give this another ID.');
    else if (now.others.some(c => c.id === r.id) || r.id === now.collection || (has?.owner !== 'project' && now.targets.some(t => t.kind === r.id))) no(`The design is ready for ${r.id}, but that is the ID of something else on this site.`, 'give this another ID. Each is used once on a site.');
    else if (now.away.some(x => x.id === r.id)) { if (!now.ready.some(x => x.id === r.id)) ready.push(`The pages can show ${now.away.find(x => x.id === r.id)!.label}, once an owner brings it back.`); }
    else if (has?.owner === 'site' && !now.ready.some(x => x.id === r.id)) ready.push(`The pages can show ${now.fields.find(f => f.id === r.id)?.label ?? r.label}, which an owner added.`);
    else if (!has && !now.ready.some(x => x.id === r.id)) ready.push(`An owner can add ${r.label} under Collections and fields, and the pages show it.`);
  }
  for (const r of now.ready) if (now.known[r.id]?.owner !== 'project' && !mine.has(r.id) && !schema.ready?.some(x => x.id === r.id)) ready.push(now.known[r.id] ? `The pages no longer show ${[...now.fields, ...now.away].find(f => f.id === r.id)?.label ?? r.label}. The field and what is in it stay.` : `The pages are no longer ready for ${r.label}.`);

  // ---- Names, pictures and lists ----
  const names: string[] = [];
  if (now.name !== p.name) names.push(`The site is now called ${p.name}.`);
  const plural = schema.plural ?? `${schema.label}s`;
  if (now.label !== schema.label || now.plural !== plural) names.push(`${now.plural} are now called ${plural}, and one of them ${lower(schema.label)}.`);
  for (const c of now.others) if (!c.away && [schema.label, plural].some(w => [c.label, c.plural].some(x => x.toLowerCase() === w.toLowerCase()))) no(`The project calls its entries ${plural}, and an owner made a collection called ${c.plural}.`, 'give one of them another name.');
  const added = p.targets.filter(t => !now.targets.some(x => x.kind === t.kind && x.id === t.id)), kinds = new Set(now.targets.map(t => t.kind));
  for (const kind of new Set([...added.map(t => t.kind), ...p.links.map(l => l.kind)])) if (!OWN_KINDS.includes(kind) && !kinds.has(kind) && (now.others.some(c => c.id === kind) || kind === now.collection || now.known[kind]?.owner === 'site')) no(`The list ${kind} has the ID of something an owner made on this site.`, 'give the list another name. Each ID is used once on a site.');
    else if (!OWN_KINDS.includes(kind) && !kinds.has(kind) && now.past[kind] && !now.known[kind] && !schema.fields.some(f => f.id === kind)) no(`The list ${kind} has the ID of a field that an earlier version was ready for. Nobody could go back to that version.`, 'give the list another name.');
  for (const t of p.targets) {
    const was = now.targets.find(x => x.kind === t.kind && x.id === t.id), what = t.kind === 'asset' ? `The picture ${t.id}` : `${t.id}, in ${t.kind},`;
    if (!was) continue;
    if (was.label !== t.label) no(`${what} was called ${was.label}, and would be called ${t.label}. Whatever uses it would change without anyone choosing that.`, `put the name back, or give ${t.label} an ID of its own.`);
    else if (was.sum !== (t.src ? sum(t.src) : null)) no(`${what} is another file than before. Whatever uses it would change without anyone choosing that.`, 'put the file back, or give the new picture an ID of its own. People then choose it where they want it.');
  }
  const lists = [...new Set(added.map(t => t.kind))].map(kind => { const them = added.filter(t => t.kind === kind); return `New ${kind === 'asset' ? them.length === 1 ? 'picture' : 'pictures' : `in ${kind}`}: ${few(them.map(t => t.label))}. ${now.targets.some(t => !t.added) ? 'Whoever could use every one there was' : `Whoever can make ${now.none || schema.none ? 'entries' : several}, or approve or publish here,`} can use ${them.length === 1 ? 'it' : 'them'}.`; });
  // One that came with content, under the hash of its bytes, was never in the project.
  const dropped = now.targets.filter(t => !t.added && !p.targets.some(x => x.kind === t.kind && x.id === t.id) && !(t.kind === 'asset' && /^p-[0-9a-f]{32}$/.test(t.id)));
  if (dropped.length) lists.push(`Not in the project any more, and kept here because drafts and releases may use ${dropped.length === 1 ? 'it' : 'them'}: ${few(dropped.map(t => t.label))}.`);

  const parts = planParts(now, p, no);
  gone.push(...parts.gone);
  about('Names', names); about('Fields', fields); says.push(...parts.says); about('Collections made here', planEntries(now, p, no)); about('Pictures and lists', lists); about('Ready for', ready);
  const lent = now.agents.filter(a => a.fields.some(f => gone.some(g => g.id === f)));
  if (lent.length) about('Agents', lent.map(a => `${a.client} can no longer set ${few(gone.filter(g => a.fields.includes(g.id)).map(g => g.label))}. Whatever else it was lent stays.`));
  return { refused, says };
}

/** Only document references in the content this version can draw, scoped to the field as in a release. */
function documentsFor(now: Now, records: Project['fixtures'], kept: Project['kept'], held: HeldEntries, links: Project['links']) {
  const fields = new Set(links.filter(l => l.kind === '_file').map(l => l.field));
  const files = new Map(now.targets.filter(t => t.kind === '_file').map(t => [t.id, t]));
  const used = new Map<string, Project['targets'][number]>();
  for (const entries of [records, kept, ...Object.values(held).map(h => h.entries)]) {
    for (const body of Object.values(entries)) for (const [field, value] of Object.entries(body)) {
      if (!fields.has(field) || !value || typeof value !== 'object' || !('file' in value) || typeof value.file !== 'string') continue;
      const t = files.get(value.file);
      if (t?.document) used.set(`${field} ${t.id}`, { field, kind: t.kind, id: t.id, ...mediaLink({ label: t.label, ...t.document }) });
    }
  }
  return [...used.values()];
}
/** The project as this installation would have it: with the fields an owner added, and with its real entries in place of the fixtures. */
function installed(now: Now, given: Project): Project {
  const p = taken(now, given);
  const theirs = now.fields.filter(f => now.known[f.id]?.owner === 'site'), fields = [...p.schema.fields, ...theirs];
  const { ready: _, ...schema } = p.schema;
  const kept = keptAfter(now, p), held = p.schema.parts?.collections ? heldIn(now) : {};
  const links = [...p.links, ...theirs.flatMap(f => now.known[f.id]!.target ? [{ field: f.id, kind: now.known[f.id]!.target! }] : []),
      ...(p.schema.parts?.collections ?? []).flatMap(c => c.fields.flatMap(f => now.known[f.id]?.collection === c.id && now.known[f.id]!.target ? [{ field: f.id, kind: now.known[f.id]!.target! }] : []))];
  const fixtures = Object.fromEntries((now.entries.length ? now.entries : Object.entries(p.fixtures).map(([id, body]) => ({ id, body: body as Body }))).map(({ id, body }) => [id, Object.fromEntries(fields.map(f => [f.id, body[f.id] ?? null]))]));
  const targets = [...now.targets.filter(t => t.kind !== '_file'), ...p.targets];
  return {
    ...p, schema: { ...schema, fields }, links, fixtures, kept,
    ...(p.schema.parts?.collections ? { held } : {}),
    // A stand-in for each picture. Only whether it is there matters here.
    targets: [...documentsFor(now, fixtures, kept, held, links),
      ...new Map(targets.map(t => [`${t.kind} ${t.id}`, { kind: t.kind, id: t.id, label: t.label, ...(t.kind === 'asset' ? { src: `data:image/svg+xml,${encodeURIComponent(t.id)}` } : {}) }])).values(),
      ...now.others.flatMap(c => c.entries.map(e => ({ kind: c.id, id: e.id, label: e.name }))), ...now.entries.map(e => ({ kind: now.collection, id: e.id, label: nameIn(e.body, now.titleField) || e.id }))],
  };
}
/** What an owner’s collections hold, but for what was put away and the fields that only owners get: those never go out. */
const heldIn = (now: Now): HeldEntries => Object.fromEntries(now.others.filter(c => !c.apart && !c.away).map(c => [c.id, { name: c.nameField, entries: Object.fromEntries(c.entries.map(e => [e.id, Object.fromEntries(Object.entries(e.body).filter(([f]) => (!now.known[f] || now.known[f]!.shared) && !c.off.some(x => x.id === f)))])) }]));
/** Draws every page with what is really here, as `check` does with the fixtures, and says which pages come, go or change. */
async function tryPages(now: Now, p: Project): Promise<{ problems: Problem[]; lines: string[] }> {
  const site = installed(now, p), off = new Set((now.away ?? []).map(f => f.id)), real = Object.fromEntries(now.entries.map(e => [e.id, Object.fromEntries(Object.entries(e.body).filter(([f]) => !off.has(f)))])), named = (words: string) => now.entries.reduce((s, { id, body }) => s.replaceAll(id, () => `<${nameIn(body, now.titleField) || id}>`), words);
  const tried = now.entries.length || p.schema.parts ? await check(site, true) : { problems: [], shared: [] }, problems = tried.problems.map(q => ({ ...q, says: `With what is on this site: ${short(named(q.says), 600)}` }));
  if (problems.length) return { problems, lines: [] };
  const drawn = async (code: string, given: Parameters<typeof seen>[1]) => new Map((await seen(code, given)).map(page => [page.path, page]));
  const { links, targets } = site, after = await drawn(p.code, { parts: p.schema.parts, records: now.entries.length ? site.fixtures : {}, kept: site.kept, links, targets, held: site.held ?? {} });
  let before: typeof after;
  // The one that is here passed its check with fixtures only, so it may stop on something real. Then there is nothing to compare with.
  try {
    const held = heldIn(now), oldLinks = [...links.filter(l => l.kind !== '_file'),
      ...Object.keys(now.known).filter(field => now.known[field]!.target === '_file').map(field => ({ field, kind: '_file' }))];
    const oldTargets = [...targets.filter(t => t.kind !== '_file'), ...documentsFor(now, real, now.kept, held, oldLinks)];
    before = await drawn(now.template, { parts: now.given, records: real, kept: now.kept, links: oldLinks, targets: oldTargets, held });
  }
  catch { return { problems, lines: ['The version here now can’t draw every page, so there is nothing to compare with.'] }; }
  const nowhere = after.get(LOST)!.digest !== before.get(LOST)!.digest; after.delete(LOST); before.delete(LOST);
  const list = (paths: string[]) => few(paths.map(named), 5), lines: string[] = (tried.shared ?? []).map(says => `${short(named(says), 600)} Until then only one of them can go out.`);
  const come = [...after.keys()].filter(x => !before.has(x)), go = [...before.keys()].filter(x => !after.has(x)), stay = [...after.keys()].filter(x => before.has(x)), other = stay.filter(x => after.get(x)!.digest !== before.get(x)!.digest);
  if (come.length) lines.push(`New: ${list(come)}.`);
  if (go.length) lines.push(`Gone: ${list(go)}.`);
  // `check` lets these through: the project may link to what it started, and someone has moved it since.
  const lost = (p.schema.parts?.pages?.start ?? []).map(s => s.path).filter(x => !after.has(x) && [...after.values()].some(page => page.to.includes(x)));
  if (lost.length) lines.push(`Links lead to ${list(lost)}, where this site has no page now. People may have moved it or taken it off.`);
  lines.push(other.length ? `Different, with the same content: ${list(other)}.` : stay.length ? `${come.length || go.length ? 'The others look' : nowhere ? 'The pages look' : 'Every page looks'} the same as before.` : 'None is the same as before.');
  if (nowhere) lines.push('The page for an address that isn’t there is different.');
  return { problems, lines };
}

/** Whether the target `t` is a picture or a document that someone added in the admin. */
const ADDED = "(t.kind = '_file' OR t.kind = 'asset' AND EXISTS (SELECT FROM pictures x WHERE x.site = t.site AND x.id = t.id))";
/** Every other target: from the project, or from content. */
const BROUGHT = `SELECT FROM link_targets t WHERE t.site = $1 AND NOT ${ADDED}`;
async function read(client: PoolClient): Promise<Now | undefined> {
  const { rows: [r] } = await client.query(`SELECT s.id, s.name, s.digest, s.template, c.id AS collection, n.revision::int, c.name_field AS "titleField", n.definition,
      (SELECT json_object_agg(f.id, json_build_object('collection', f.collection, 'owner', f.owner, 'type', f.type, 'target', f.target, 'shared', f.shared)) FROM collection_fields f WHERE f.site = s.id) AS known,
      (SELECT coalesce(json_agg(json_build_object('id', o.id, 'label', m.definition ->> 'label', 'plural', m.definition ->> 'plural', 'nameField', o.name_field, 'apart', o.seen_by = 'owners', 'away', m.definition ? 'putAway', 'off', coalesce(m.definition -> 'away', '[]'),
        'entries', (SELECT coalesce(json_agg(json_build_object('id', e.name, 'name', entry_name(s.id, e.name), 'body', d.body) ORDER BY e.name), '[]') FROM entry_collections e JOIN site_drafts g ON g.site = e.site AND g.name = e.name CROSS JOIN LATERAL read_draft(g.draft) d WHERE e.site = s.id AND e.collection = o.id)) ORDER BY o.id), '[]')
        FROM collections o CROSS JOIN LATERAL newest(s.id, o.id) m WHERE o.site = s.id AND o.owner = 'site' AND NOT EXISTS (SELECT FROM site_parts x WHERE x.site = s.id AND x.collection = o.id)) AS others,
      s.schema -> 'parts' AS given, s.schema ? 'none' AS none,
      (SELECT coalesce(json_object_agg(x.part, json_build_object('collection', x.collection, 'revision', m.revision, 'label', m.definition ->> 'plural', 'fields', m.definition -> 'fields', 'retired', coalesce(m.definition -> 'retired', '[]'), 'templates', coalesce(m.definition -> 'templates', '[]'))), '{}')
        FROM site_parts x CROSS JOIN LATERAL newest(s.id, x.collection) m WHERE x.site = s.id) AS parts,
      (SELECT coalesce(json_object_agg(e.name, d.body ORDER BY e.name), '{}') FROM site_parts x JOIN entry_collections e ON e.site = x.site AND e.collection = x.collection JOIN site_drafts m ON m.site = e.site AND m.name = e.name
        CROSS JOIN LATERAL read_draft(m.draft) d WHERE x.site = s.id) AS kept,
      (SELECT coalesce(json_object_agg(h.name, h.fields), '{}') FROM (SELECT e.name, json_agg(DISTINCT f.key) AS fields FROM site_parts x JOIN entry_collections e ON e.site = x.site AND e.collection = x.collection JOIN site_drafts m ON m.site = e.site AND m.name = e.name
        JOIN edits d ON d.draft = m.draft CROSS JOIN LATERAL jsonb_each(d.body) f WHERE x.site = s.id AND x.part = 'pages' AND jsonb_typeof(f.value) <> 'null' GROUP BY e.name) h) AS ever,
      (SELECT coalesce(json_agg(json_build_object('kind', t.kind, 'id', t.id, 'label', CASE WHEN t.kind = '_file' THEN target_label(t.site, t.kind, t.id) ELSE t.label END,
        'document', (SELECT json_build_object('type', d.type, 'size', d.bytes, 'file', d.sha256) FROM documents d WHERE d.site = t.site AND d.kind = t.kind AND d.id = t.id
          AND NOT EXISTS (SELECT FROM document_ends x WHERE x.site = d.site AND x.id = d.id)),
        'sum', CASE WHEN NOT ${ADDED} THEN encode(sha256(convert_to(t.src, 'UTF8')), 'hex') END, 'added', ${ADDED}) ORDER BY t.kind, t.id), '[]') FROM link_targets t WHERE t.site = s.id) AS targets,
      (SELECT coalesce(json_agg(json_build_object('id', e.name, 'body', d.body) ORDER BY e.name), '[]') FROM entry_collections e JOIN site_drafts m ON m.site = e.site AND m.name = e.name
        CROSS JOIN LATERAL read_draft(m.draft) d WHERE e.site = s.id AND e.collection = c.id) AS entries,
      (SELECT count(*)::int FROM releases.candidates k WHERE k.site = s.id AND NOT EXISTS (SELECT FROM releases.activations a WHERE a.candidate = k.id)
        AND k.base_generation = (SELECT max(a.generation) FROM releases.activations a WHERE a.site = k.site AND a.destination = k.destination)) AS waiting,
      (SELECT coalesce(json_agg(json_build_object('client', d.client, 'fields', (SELECT json_agg(DISTINCT g.field) FROM draft_grants g WHERE g.site = s.id AND g.actor = d.actor AND g.action = 'save')) ORDER BY d.client, d.actor), '[]')
        FROM delegations d WHERE d.site = s.id AND d.expires_at > clock_timestamp()) AS agents,
      EXISTS (SELECT FROM releases.destinations d WHERE d.site = s.id) AS publishes,
      (SELECT coalesce(json_object_agg(x.id, x.types), '{}') FROM (SELECT f ->> 'id' AS id, json_agg(DISTINCT f ->> 'type') AS types
        FROM installation.site_versions v CROSS JOIN LATERAL jsonb_array_elements((v.schema -> 'fields') || coalesce(v.schema -> 'ready', '[]')
          || coalesce(v.schema #> '{parts,pages,fields}', '[]') || coalesce(v.schema #> '{parts,details,fields}', '[]') || coalesce(v.schema #> '{parts,design,fields}', '[]')) f GROUP BY f ->> 'id') x) AS past
    FROM installation.sites s JOIN collections c ON c.site = s.id AND c.owner = 'project' CROSS JOIN LATERAL newest(s.id, c.id) n`);
  if (!r) return undefined;
  const { definition: { label, plural, fields, retired = [], ready = [], away = [] }, ...rest } = r;
  // An ID can be a word that every object has, such as constructor.
  const own = <T extends object>(o: T): T => Object.assign(Object.create(null), o);
  return { ...rest, known: own(rest.known), past: own(rest.past), ever: own(rest.ever), label, plural, fields, retired, ready, away, agents: rest.agents.map((a: Now['agents'][number]) => ({ ...a, fields: a.fields ?? [] })) };
}

/** The parts are in it only on a site that has them. A page that is made or moved then changes it, like an entry does. */
const markOf = (now: Now, p: Project, says: Plan['says']) => sum(JSON.stringify([now.digest, p.digest, now.revision, says,
  ...(Object.keys(now.parts).length ? [Object.entries(now.parts).map(([part, { revision }]) => [part, revision]), Object.entries(now.kept).map(([id, body]) => [id, body[PAGE.path] ?? null, body[PAGE.template] ?? null])] : [])])).slice(0, 8);
/** What an update would do now. It asks and tries, and holds nobody up. */
async function look(client: PoolClient, p: Project): Promise<{ now: Now; plan: Plan; whole: Plan; mark: string } | undefined> {
  const now = await read(client);
  if (!now) throw new Stop('There is no site here yet. Import it instead. Nothing was changed.');
  if (now.id !== p.id) throw new Stop(`The site here is ${now.name} (${now.id}), and this is another project, ${p.name} (${p.id}). An update takes a newer version of the same one. Nothing was changed.`);
  if (now.digest === p.digest) return undefined;
  const plan = planUpdate(now, p);
  if (plan.refused.length) throw refusal(plan.refused);
  const pages = await tryPages(now, p);
  if (pages.problems.length) throw refusal(pages.problems);
  const whole = shown(now, plan, pages.lines);
  return { now, plan, whole, mark: markOf(now, p, whole.says) };
}

/**
 * Puts a newer version of the installation’s own project in the place of the one it has, and keeps everything people made
 * there. For the operator’s terminal, like the import, and with the same trust in the project’s code. Without `agreed` it
 * only says what would happen, and with the same files puts right where the site is from. With the mark that gave, it does exactly that, or nothing if it would be something else by now.
 */
export async function updateSite(s: DatabaseSettings, at: string, { agreed, builds, shown: files, by, source, storing }: { agreed?: string | undefined; builds?: string | undefined; /** How the digest of the files starts that someone looked at. */ shown?: string; /** Who asks, where that isn’t whoever has this computer. */ by?: string; /** Where it is from, which is stored with it or not at all. */ source?: Source; /** Hears the number of the transaction before it ends. */ storing?: (number: string) => void } = {}): Promise<Updated> {
  const project = await sound(at), p: Project = project;
  if (files !== undefined && !(files && p.digest.startsWith(files))) throw new NotAsShown();
  const admin = adminPool(s); // Checked before the database is asked for anything.
  try {
    const client = await admin.connect(); client.on('error', () => {}); // What was asked for says so.
    /** Another version came in meanwhile, so what would change now is said, and nothing is done. */
    const afresh = async (): Promise<Updated> => {
      await client.query('ROLLBACK');
      const again = await look(client, p);
      return again ? { project: p, status: agreed === undefined ? 'shown' : 'moved', plan: again.whole, mark: again.mark } : await already();
    };
    /** It is here. Then only where it is from can be missing. */
    const already = async (): Promise<Updated> => {
      if (!source || !await isAmiss(client, source)) return { project: p, status: 'already' };
      await client.query("ROLLBACK; BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '5s'"); await client.query('SELECT FROM installation.installation FOR UPDATE');
      if (by !== undefined && (await client.query('SELECT installation.owned_by($1) AS yes', [by])).rows[0].yes !== true) throw new Stop('Only an owner can bring in a newer version. Nothing was changed.');
      if ((await client.query('SELECT digest FROM installation.sites')).rows[0]?.digest !== p.digest) return await afresh();
      if (!await mendSource(client, source)) return { project: p, status: 'already' };
      await finish(client, s, storing); return { project: p, status: 'already', mended: true };
    };
    try {
      const seen = await look(client, p);
      if (!seen) return await already();
      const { now, plan, whole, mark } = seen;
      if (agreed !== mark) return { project: p, status: agreed === undefined ? 'shown' : 'moved', plan: whole, mark };

      // Built as publishing will, before anything is stored, so a design that can’t be is found now.
      if (builds) await templateDesign(p.id, p.schema, p.code, builds);
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '5s'");
      await client.query('SELECT FROM installation.installation FOR UPDATE'); // Another update waits here, then finds this one.
      await client.query('SELECT pg_advisory_xact_lock(structure_turn($1))', [p.id]);
      // After the turn, as giving someone a job does. A change to the structure holds its owner’s row before it, but only to share, as this does.
      await client.query('SELECT FROM site_owners WHERE site = $1 ORDER BY actor FOR SHARE', [p.id]);
      if (by !== undefined && (await client.query('SELECT installation.owned_by($1) AS yes', [by])).rows[0].yes !== true) throw new Stop('Only an owner can bring in a newer version. Nothing was changed.');
      for (const what of [now.collection, ...Object.values(now.parts).map(x => x.collection).sort()]) await client.query('SELECT hold_entries($1, $2)', [p.id, what]);
      // Every save waits now, for as short a time as this takes. Drawing pages would take longer, so the rest is compared.
      const held = (await read(client))!;
      if (held.digest === p.digest) return await already();
      const last = planUpdate(held, p);
      if (last.refused.length || markOf(held, p, last.says) !== markOf(now, p, plan.says)) return await afresh();
      await store(client, held, taken(held, p));
      await client.query('UPDATE installation.sites SET name = $2, digest = $3, schema = $4, template = $5 WHERE id = $1', [p.id, p.name, p.digest, JSON.stringify(p.schema), p.code]);
      if (source) await keepSource(client, source, false);
      await finish(client, s, storing);
      return { project: p, status: 'done' };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (['55P03', '40P01'].includes((error as { code?: string }).code ?? '')) throw new Stop('Someone’s work held this up for too long. Nothing was changed. Try again.');
      throw error;
    } finally { client.release(true); } // Closing it also ends a transaction that returned early.
  } finally { await admin.end(); }
}
const refusal = (problems: Problem[]) => new Broken(problems.map(q => ({ ...q, says: clean(q.says), fix: clean(q.fix) })), 'Nothing was changed. The site goes on with the version it has.');

function shown(now: Now, { refused, says }: Plan, pages: string[]): Plan {
  const last = [`${now.none ? 'What people wrote' : `Every ${lower(now.label)}`}, its history, everyone’s access and what an owner made here ${now.entries.length || now.none ? 'stay as they are' : 'are left alone'}.`,
    ...(now.publishes ? [`Visitors see no change until someone publishes one.${now.waiting ? ` ${now.waiting === 1 ? 'A copy that waits' : `${now.waiting} copies that wait`} to be published ${now.waiting === 1 ? 'keeps' : 'keep'} the design ${now.waiting === 1 ? 'it was' : 'they were'} made with.` : ''}`] : [])];
  return { refused, says: [...says, { about: 'Pages', lines: pages }, { about: 'Not touched', lines: last }] };
}

/** Puts pictures and list entries beside the content. Take the site’s turn first, so that none comes in between. */
export async function addTargets(client: PoolClient, site: string, added: Project['targets']): Promise<void> {
  if (!added.length) return;
  // A right that ends just now ends first, or waits for this and then ends here too. So what counts is read after these.
  await client.query('SELECT FROM link_grants WHERE site = $1 ORDER BY kind, id, actor FOR SHARE', [site]);
  await client.query(`SELECT FROM releases.grants WHERE site = $1 AND NOT EXISTS (${BROUGHT}) ORDER BY destination, actor, action FOR SHARE`, [site]);
  // Owners, everyone with a job here, and whoever could use every picture and list entry there was that nobody added in the
  // admin, until the first of those rights ends. If there were none, whoever may make an entry, and whoever has to see one before it goes out.
  const { rows: people } = await client.query(`SELECT DISTINCT ON (actor) actor, ends FROM (
      SELECT actor, NULL::timestamptz AS ends, 0 AS rank FROM site_owners WHERE site = $1
      UNION ALL SELECT actor, NULL, 0 FROM team($1)
      UNION ALL SELECT g.actor, min(g.expires_at), 1 FROM link_grants g JOIN link_targets t USING (site, kind, id) WHERE g.site = $1 AND NOT ${ADDED} AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())
        GROUP BY g.actor HAVING count(*) = (SELECT count(*) FROM (${BROUGHT}) b)
      UNION ALL SELECT actor, expires_at, 1 FROM (SELECT site, actor, expires_at FROM draft_creators UNION ALL SELECT site, actor, expires_at FROM releases.grants WHERE action IN ('approve', 'publish')) c
        WHERE site = $1 AND (expires_at IS NULL OR expires_at > clock_timestamp()) AND NOT EXISTS (${BROUGHT})) w
    WHERE NOT EXISTS (SELECT FROM delegations d WHERE d.actor = w.actor) ORDER BY actor, rank, ends DESC NULLS FIRST`, [site]);
  for (const t of added) {
    await client.query('INSERT INTO link_targets (site, kind, id, label, src) VALUES ($1, $2, $3, $4, $5)', [site, t.kind, t.id, t.label, t.src ?? null]);
    for (const { actor, ends } of people) await client.query('INSERT INTO link_grants (site, kind, id, actor, expires_at) VALUES ($1, $2, $3, $4, $5)', [site, t.kind, t.id, actor, ends]);
  }
}
async function store(client: PoolClient, now: Now, p: Project): Promise<void> {
  await addTargets(client, p.id, p.targets.filter(t => !now.targets.some(x => x.kind === t.kind && x.id === t.id)));
  const links = JSON.stringify(Object.fromEntries(p.links.map(l => [l.field, l.kind])));
  await client.query('SELECT update_project($1, $2::jsonb, $3::jsonb)', [p.id, JSON.stringify(p.schema), links]);
  if (!p.schema.parts && !Object.keys(now.parts).length) return;
  // Whoever claimed the installation, or else another owner. What is new starts as an edit of theirs.
  const { rows: [who] } = await client.query('SELECT o.actor FROM site_owners o CROSS JOIN installation.installation i WHERE o.site = $1 ORDER BY o.actor <> i.owner, o.actor LIMIT 1', [p.id]);
  if (!who) throw new Stop('Nobody owns this site any more, so nobody could have what is new. Nothing was changed.');
  await client.query('SELECT put_parts($1, $2, $3::jsonb, $4::jsonb)', [p.id, who.actor, JSON.stringify(p.schema.parts ?? {}), links]);
}

/** The plan as the terminal shows it. */
export const planned = ({ says }: Plan): string => says.map(({ about, lines }) => `${about}\n${lines.map(l => `  ${clean(l)}`).join('\n')}`).join('\n');
