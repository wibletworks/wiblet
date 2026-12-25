import { isDeepStrictEqual } from 'node:util';
import type { Body, Field, Json, MenuItem, PageTemplate } from '../../admin/src/contracts.ts';
import { DESIGN, DETAILS, MENU, PAGE, partOf, type Part } from '../../admin/src/site.ts';
import { startsOf } from './parts.ts';
import type { Project } from './project.ts';
import type { Now, Plan } from './update.ts';
import { alike, few, filled, lower, nameIn, OWN_KINDS, short, TYPES } from './update-words.ts';

/** One of the site’s own collections: pages, menus, details or design. */
export interface HeldPart { collection: string; revision: number; label: string; fields: Field[]; retired: Field[]; templates: PageTemplate[] }

const OWN: string[] = [...Object.values(PAGE), ...Object.values(MENU)];
const NAMES: { [part in Part]: { heading: string; labels: string[] } } = {
  pages: { heading: 'Pages people edit', labels: ['page', 'pages'] }, menus: { heading: 'Menus', labels: ['menu', 'menus'] }, details: { heading: 'Site details', labels: ['site details'] }, design: { heading: 'Design', labels: ['design'] },
};
const said = (v: Json | undefined, f: Field) => f.type === 'option' ? f.of.find(o => o.value === v)?.label ?? '' : typeof v === 'string' ? short(v, 60) : TYPES[f.type]!;
const same = (a: unknown, b: unknown) => isDeepStrictEqual(a ?? null, b ?? null); // The database keeps no order of keys.

/** A page that is new here goes in without its address if another page has it, as put_parts does. */
const starts = (now: Now, p: Project): { [entry: string]: Body } => Object.fromEntries(Object.entries(startsOf(p.schema.parts) as { [entry: string]: Body }).filter(([id]) => !Object.hasOwn(now.kept, id))
  .map(([id, body]) => [id, body[PAGE.path] && Object.values(now.kept).some(b => b[PAGE.path] === body[PAGE.path]) ? { ...body, [PAGE.path]: null } : body]));
/**
 * What a page that is here gets from the project: words for a field that it didn’t show before and that never had any there. They were in
 * the page’s code until now, and would be gone from it otherwise. put_parts decides it in the same way.
 */
export function begins(now: Now, p: Project): { [entry: string]: Body } {
  const pages = p.schema.parts?.pages, shows = (templates: PageTemplate[], page: Body, field: string) => templates.some(t => t.id === page[PAGE.template] && t.fields.includes(field));
  return Object.fromEntries((pages?.start ?? []).flatMap(s => {
    const here = now.kept[s.id];
    if (!here) return [];
    const more = Object.entries(s.values).filter(([f, v]) => filled(v) && !now.ever[s.id]?.includes(f) && (!now.known[f] || shows(pages!.templates, here, f) && !shows(now.parts.pages?.templates ?? [], here, f)));
    return more.length ? [[s.id, Object.fromEntries(more)]] : [];
  }));
}
/** What the entries of the parts hold once this project is here. */
export function keptAfter(now: Now, p: Project): { [entry: string]: Body } {
  const { parts } = p.schema;
  if (!parts) return {};
  const first = startsOf(parts) as { [entry: string]: Body }, more = begins(now, p);
  const own: { [part in Part]: string[] } = { pages: [...Object.values(PAGE), ...(parts.pages?.fields ?? []).map(f => f.id)], menus: Object.values(MENU), details: (parts.details?.fields ?? []).map(f => f.id), design: (parts.design?.fields ?? []).map(f => f.id) };
  const kept = Object.entries(now.kept).filter(([id]) => partOf(id) === 'menus' || parts[partOf(id)]).map(([id, body]) => [id, Object.fromEntries(own[partOf(id)].map(f => [f, more[id]?.[f] ?? body[f] ?? (now.known[f] || partOf(id) === 'pages' ? null : first[id]?.[f] ?? null)]))]);
  return { ...Object.fromEntries(kept), ...starts(now, p) };
}

/** What a newer project does to the pages, menus and settings, for `planUpdate`. `no` takes a reason to refuse it. */
export function planParts(now: Now, p: Project, no: (reason: string, fix: string, id?: string) => void): { says: Plan['says']; gone: Field[] } {
  const says: Plan['says'] = [], gone: Field[] = [], { parts } = p.schema, fresh = starts(now, p);
  const target = (field: string) => p.links.find(l => l.field === field)?.kind ?? null;
  const titled = (e: { body: Body }) => nameIn(e.body, PAGE.title) || 'one without a title';
  const pages = Object.entries(now.kept).filter(([id]) => partOf(id) === 'pages').map(([id, body]) => ({ id, body })).sort((a, b) => titled(a) < titled(b) ? -1 : 1), count = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`;
  /** The pages that get words of the project’s for this field, by name. */
  const more = begins(now, p), begun = (id: string) => Object.keys(more).filter(page => Object.hasOwn(more[page]!, id)).map(page => titled({ body: now.kept[page]! })).sort();
  /** What a new field holds in each page whose template shows it: those that are here, and those that this version brings. */
  const words = (id: string) => {
    const shows = (body: Body) => !!parts?.pages?.templates.some(t => t.id === body[PAGE.template] && t.fields.includes(id)), come = Object.entries(fresh).filter(([page, body]) => partOf(page) === 'pages' && shows(body));
    const full = [...begun(id), ...come.filter(([, body]) => filled(body[id])).map(([, body]) => titled({ body }))].sort(), empty = [...pages.filter(e => shows(e.body) && !more[e.id]?.[id]), ...come.filter(([, body]) => !filled(body[id])).map(([, body]) => ({ body }))].map(titled).sort();
    return full.length ? `It starts with the project’s words in ${few(full)}${empty.length ? `, and empty in ${few(empty)}` : ''}.` : empty.length ? `It starts empty in ${few(empty)}.` : 'No page here shows it yet.';
  };
  for (const part of ['pages', 'menus', 'details', 'design'] as const) {
    const has = now.parts[part], next = parts?.[part], { heading, labels } = NAMES[part], lines: string[] = [];
    if (!next) {
      if (part === 'menus') { if (has) lines.push(...menus(now, p)); }
      else if (has) no(`People edit the ${part === 'pages' ? 'pages' : part === 'details' ? 'site details' : 'design'} on this site, and this version has no place for ${part === 'pages' ? 'them' : part === 'details' ? 'those' : 'it'}.`, `keep “${part}”, in the page code or under "parts" in wiblet.json, with the fields it had.`);
      if (lines.length) says.push({ about: heading, lines });
      continue;
    }
    const clash = has ? undefined : now.others.find(c => !c.away && [c.label, c.plural].some(l => labels.includes(l.toLowerCase())));
    if (clash) no(`The project brings ${heading === 'Pages people edit' ? 'Pages' : heading}, and an owner made a collection called ${clash.plural}.`, 'have the owner give theirs another name under Settings, Collections and fields, first.');
    if (part === 'menus') { lines.push(...menus(now, p)); if (lines.length) says.push({ about: heading, lines }); continue; }

    const of = parts![part]!.fields, entries = part === 'pages' ? pages : [part === 'details' ? DETAILS : DESIGN].flatMap(id => now.kept[id] ? [{ id, body: now.kept[id] }] : []);
    const start = part === 'pages' ? {} : parts![part]!.start, holding = (f: string) => entries.filter(e => filled(e.body[f]));
    for (const f of of) {
      const known = now.known[f.id], was = has && [...has.fields, ...has.retired].find(x => x.id === f.id), past = now.past[f.id]?.find(t => !alike(t, f.type));
      if (!known) {
        const other = now.others.find(c => c.id === f.id)?.label ?? (f.id === now.collection ? now.label : undefined);
        if (other) no(`The new field ${f.id} has the ID of ${other}, a collection on this site.`, 'give the field another ID. Each is used once on a site.', f.id);
        if (past) no(`${f.id} was ${TYPES[past]} in an earlier version, and here it would be ${TYPES[f.type]}. Nobody could go back to a release made with that one.`, 'give the field another ID.', f.id);
        if (has || part !== 'pages') lines.push(`New: ${f.label}, ${TYPES[f.type]}.${part === 'pages' ? ` ${words(f.id)}` : filled(start[f.id]) ? ` It starts as ${said(start[f.id], f)}.` : ' It starts empty.'}`);
        continue;
      }
      if (!has || known.collection !== has.collection || !was) { no(`${f.id} is a field ${known.owner === 'site' ? 'that an owner added in the admin' : `of ${known.collection === now.collection ? now.plural : Object.values(now.parts).find(x => x.collection === known.collection)?.label ?? 'another collection'}`}, so ${part === 'pages' ? 'pages' : `the ${part}`} can’t have one with that ID.`, 'give this field another ID. Each is used once on a site.', f.id); continue; }
      if (known.target !== target(f.id) || !alike(was.type, f.type)) { no(`${f.label} (${f.id}) was ${TYPES[was.type]}${known.target && !OWN_KINDS.includes(known.target) ? ` from ${known.target}` : ''}, and would become ${TYPES[f.type]}${target(f.id) && !OWN_KINDS.includes(target(f.id)!) ? ` from ${target(f.id)}` : ''}. What people chose in it would mean something else.`, `give the new field an ID of its own. ${f.id} then leaves the form, and everything in it is kept.`, f.id); continue; }
      if (was.type === 'long-text' && f.type === 'text') {
        const long = entries.filter(e => /[\r\n]/.test(String(e.body[f.id] ?? '')));
        if (long.length) no(`${f.label} (${f.id}) would become one line of text, but it has several lines${part === 'pages' ? ` in ${count(long.length)}: ${few(long.map(titled))}` : ''}.`, 'keep "long-text", or put it on one line first.', f.id);
      }
      if (f.type === 'option') {
        const lost = entries.filter(e => filled(e.body[f.id]) && !f.of.some(o => o.value === e.body[f.id]));
        if (lost.length) no(`${f.label} is ${few([...new Set(lost.map(e => said(e.body[f.id], was) || String(e.body[f.id])))])} ${part === 'pages' ? `in ${count(lost.length)}` : 'here'}, and this version has no such option.`, 'keep that option, or choose another here first.', f.id);
        else if (!same(f.of, (was as typeof f).of)) lines.push(`${f.label} has other options: ${few(f.of.map(o => o.label), 8)}.`);
      }
      if (has.retired.some(x => x.id === f.id)) lines.push(`Back again: ${f.label}, with what was in it${holding(f.id).length ? '' : ', which is nothing'}.`);
      else {
        if (was.label !== f.label) lines.push(`${was.label} is now called ${f.label}.`);
        if (was.type !== f.type) lines.push(`${f.label} is now ${TYPES[f.type]}. What is in it stays.`);
        if (was.help !== f.help) lines.push(`${f.label} has ${f.help === undefined ? 'no help any more' : 'other help'}.`);
      }
    }
    if (!has && part === 'pages') lines.push(`New: pages that people make and change here${of.length ? `, with ${few(of.map(f => f.label), 8)}` : ''}.`);
    for (const f of has?.fields ?? []) if (!OWN.includes(f.id) && !of.some(x => x.id === f.id)) {
      const held = holding(f.id); gone.push(f);
      lines.push(`Gone from the form: ${f.label}. ${!held.length ? 'Nothing is in it.' : `What is in it${part === 'pages' ? ` in ${count(held.length)}` : ''} stays in the draft, and comes back if a later version has “${f.id}” again.`}`);
    }
    if (has && has.fields.filter(f => of.some(x => x.id === f.id)).map(f => f.id).join() !== of.filter(f => has.fields.some(x => x.id === f.id)).map(f => f.id).join()) lines.push('The fields are in another order.');

    if (part === 'pages') {
      const { templates } = parts!.pages!, old = has?.templates ?? [], names = (ids: string[]) => few(ids.map(id => [...of, ...(has?.fields ?? [])].find(f => f.id === id)?.label ?? id), 8);
      for (const t of templates) {
        const was = old.find(x => x.id === t.id);
        if (!was) { lines.push(`New template: ${t.label}.`); continue; }
        if (was.label !== t.label) lines.push(`The template ${was.label} is now called ${t.label}.`);
        const add = t.fields.filter(f => !was.fields.includes(f)), less = was.fields.filter(f => !t.fields.includes(f));
        if (add.length) lines.push(`Pages made with ${t.label} show ${names(add)} too.${add.filter(f => now.known[f] && begun(f).length).map(f => ` ${names([f])} starts with the project’s words in ${few(begun(f))}.`).join('')}`);
        if (less.length) lines.push(`Pages made with ${t.label} no longer show ${names(less)}. What is in ${less.length === 1 ? 'it' : 'them'} stays.`);
      }
      for (const t of old) if (!templates.some(x => x.id === t.id)) {
        const uses = pages.filter(e => e.body[PAGE.template] === t.id);
        if (uses.length) no(`The template ${t.label} (${t.id}) is gone, and ${count(uses.length)} ${uses.length === 1 ? 'uses' : 'use'} it: ${few(uses.map(titled))}.`, 'keep it, or give each of those another template first.');
        else lines.push(`Nobody can make a page with ${t.label} any more. None uses it.`);
      }
      for (const s of parts!.pages!.start) {
        if (now.entries.some(e => e.id === s.id) || now.others.some(c => c.entries.some(e => e.id === s.id))) no(`The page ${s.id} has the ID of something else on this site.`, 'give the page another ID.', s.id);
        if (!fresh[s.id]) continue;
        const holder = fresh[s.id]![PAGE.path] === null ? pages.find(e => e.body[PAGE.path] === s.path) : undefined;
        lines.push(`New page: ${s.title}, ${holder ? `without an address, because ${titled(holder)} has ${s.path}. Someone can give it another under Pages` : `at ${s.path}`}.`);
      }
      const other = parts!.pages!.start.filter(s => now.kept[s.id] && differs(now, p, s.id, more[s.id]));
      if (other.length) lines.push(`The project now starts ${few(other.map(s => s.title))} with something else. ${other.length === 1 ? 'The page' : 'The pages'} here ${other.length === 1 ? 'keeps' : 'keep'} what ${other.length === 1 ? 'it has' : 'they have'}.`);
    } else if (has && differs(now, p, has.collection)) lines.push(`The project now starts ${lower(heading === 'Design' ? 'the design' : heading)} with other values. Those here stay.`);
    if (lines.length) says.push({ about: heading, lines });
  }
  return { says, gone };
}

/** Whether the project says something else than before about what an entry starts with, in what it had already. */
function differs(now: Now, p: Project, entry: string, but: Body = {}): boolean {
  const was = (startsOf(now.given ?? undefined) as { [entry: string]: Body })[entry], is = (startsOf(p.schema.parts) as { [entry: string]: Body })[entry];
  return !!was && !!is && Object.keys(is).some(f => Object.hasOwn(was, f) && !Object.hasOwn(but, f) && !same(was[f], is[f]));
}
function menus(now: Now, p: Project): string[] {
  const next = p.schema.parts?.menus ?? [], was = now.given?.menus ?? [], items = (n: number) => n ? `with ${n} ${n === 1 ? 'item' : 'items'}` : 'with nothing in it', lines: string[] = [];
  for (const m of next) {
    if (!Object.hasOwn(now.kept, `menu_${m.id}`)) lines.push(`New: ${m.label}, ${items((m.start as MenuItem[]).length)}.`);
    else if (!was.some(x => x.id === m.id)) lines.push(`Back again: ${m.label}, as it was.`);
    else if (differs(now, p, `menu_${m.id}`)) lines.push(`The project now starts ${m.label} with something else. The menu here keeps what it has.`);
  }
  const lost = was.filter(m => !next.some(x => x.id === m.id));
  if (lost.length) lines.push(`Not in the project any more, and kept here: ${few(lost.map(m => m.label))}. The pages don’t show ${lost.length === 1 ? 'it' : 'them'}.`);
  return lines;
}

/** What the pages show of collections that an owner makes here, and what of it this site hasn’t. */
export function planEntries(now: Now, p: Project, no: (reason: string, fix: string, id?: string) => void): string[] {
  const lines: string[] = [], was = now.given?.collections ?? [], next = p.schema.parts?.collections ?? [], at = (path: string) => `${path === '/' ? '' : path}/…`;
  for (const c of next) {
    const here = now.others.find(o => o.id === c.id), before = was.find(x => x.id === c.id), called = here?.plural ?? c.plural;
    if (c.id === now.collection || Object.values(now.parts).some(x => x.collection === c.id)) { no(`The code asks for the collection ${c.id}, and that is ${c.id === now.collection ? now.plural : 'a part of the site itself'}, which the template gets already.`, 'use what it gets, or the ID of a collection that an owner made.', c.id); continue; }
    if (!here && now.known[c.id]) { no(`The code asks for the collection ${c.id}, and that is a field on this site.`, 'copy the ID of the collection from Collections and fields.', c.id); continue; }
    if (!before) lines.push(c.path === undefined ? `New: pages show ${called}.` : `New: a page for each of ${called}, at ${at(c.path)}.`);
    else if (before.path !== c.path) lines.push(before.path === undefined ? `New: a page for each of ${called}, at ${at(c.path!)}.` : c.path === undefined ? `${called} have no pages of their own any more.` : `The pages of ${called} move from ${at(before.path)} to ${at(c.path)}. Nothing answers at the old addresses.`);
    else if (c.path !== undefined && before.address !== c.address) lines.push(`The addresses of ${called} are made from ${c.address === undefined ? 'their names' : c.fields.find(f => f.id === c.address)!.label} now. Nothing answers at the old ones.`);
    if (!here) {
      lines.push(`There is no collection with the ID ${c.id} here, so nothing of it shows yet. An owner can make it under Collections and fields, with the fields that the code asks for.`);
      // An ID is used once on a site, so the owner could never add these.
      for (const f of c.fields) if (now.known[f.id]) no(`The code asks for ${f.id} of ${called}, and on this site that is a field of something else.`, 'give it an ID that isn’t in use here.', `${c.id} ${f.id}`);
      continue;
    }
    if (here.away) { lines.push(`${called} were put away here, so nothing new of it goes out. An owner can bring it back.`); }
    if (here.apart) lines.push(`Only owners can see ${called}, so they have no pages and are in no list. A name still shows where something links to it.`);
    for (const f of c.fields) {
      const known = now.known[f.id];
      if (!known) lines.push(`${here.label} has no field with the ID ${f.id} here, so nothing shows in its place yet.${here.away || here.apart ? '' : ` An owner can add it on the screen of ${called}.`}`);
      else if (known.collection !== c.id) no(`The code asks for ${f.id} of ${called}, and on this site that is a field of something else.`, 'copy the ID of the field from Collections and fields.', `${c.id} ${f.id}`);
      else if (!alike(known.type as Field['type'], f.type)) no(`The code asks for ${f.id} of ${called} as ${TYPES[f.type]}, and on this site it is ${TYPES[known.type as Field['type']]}.`, 'use the one it is.', `${c.id} ${f.id}`);
      else if (f.target !== undefined && known.target !== null && known.target !== f.target) no(`The code says that ${f.id} of ${called} leads to ${f.target}, and on this site it leads to ${known.target}.`, `write ${known.target}, which is the ID of what it leads to.`, `${c.id} ${f.id}`);
      else if (here.off.some(x => x.id === f.id)) lines.push(`${f.id} of ${called} was put away here, so nothing new shows in its place. An owner can bring it back.`);
      else if (!known.shared && !here.apart) lines.push(`Only owners can see ${f.id} of ${called}, so visitors never get it.`);
    }
  }
  for (const c of was) if (!next.some(x => x.id === c.id)) lines.push(`The pages no longer show ${now.others.find(o => o.id === c.id)?.plural ?? c.plural}${c.path === undefined ? '' : ', and those have no pages of their own any more'}. Everything in it stays.`);
  return lines;
}
