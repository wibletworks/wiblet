import type { Body } from '../src/contracts.ts';
import type { Collection, CollectionField } from '../connected/connection.ts';
import type { Stand } from './example-server.ts';

const NAMES = ['Iris Calloway', 'Tomas Reve', 'Oona Blyth', 'Per Lindqvist', 'Mira Vale', 'Hanne Oduya', 'Sol Abernathy', 'Kit Marsh', 'Ana Brook', 'Lev Aronson', 'June Teller', 'Bo Castellan', 'Wren Okafor', 'Dara Finch'];
const mine = (id: string, label: string, type: CollectionField['type'], more: Partial<CollectionField> = {}): CollectionField => ({ id, label, type, owner: 'site', shared: true, ...more });

/**
 * Quarry Steps some months on, for checks of Collections and fields: what its project brought, fields its owner added, artists
 * that the pages show, and publications that nothing on the site leads to. Changes are made as the database makes them, but for its rules on who may.
 */
export function owned(here: Stand): void {
  const main = here.collections.find(c => c.main)!, { entries } = here.content;
  Object.assign(main, { owner: 'project', revision: 4, ready: [] });
  main.fields = [...main.fields.map(f => ({ ...f, owner: 'project' as const, shared: true })), mine('artist', 'Artist', 'choice', { target: 'artist' }), mine('lender', 'Lender', 'text', { help: 'Who lent the work, for the loan form.' }), mine('notes', 'Notes for the hang', 'long-text', { shared: false })];
  const made = (id: string, label: string, plural: string, nameField: string, fields: CollectionField[], more: Partial<Collection> = {}): Collection => ({ id, label, plural, nameField, mayAdd: true, owner: 'site', revision: fields.length, seenBy: 'everyone', keptBy: 'creators', fields, ...more });
  here.collections.splice(1, 0,
    made('artist', 'Artist', 'Artists', 'name', [mine('name', 'Name', 'text', { display: 'title' }), mine('born-in', 'Born in', 'text'), mine('biography', 'Biography', 'long-text', { help: 'Two or three sentences.' }), mine('website', 'Website', 'text')]),
    made('publication', 'Publication', 'Publications', 'publication-title', [mine('publication-title', 'Title', 'text', { display: 'title' }), mine('printed', 'Printed', 'date'), mine('written-by', 'Written by', 'choice', { target: 'artist' }), mine('blurb', 'Blurb', 'long-text')], { keptBy: 'owners' }));
  const add = (collection: string, id: string, body: Body) => { entries[id] = { collection, revision: 1, body }; };
  NAMES.forEach((name, n) => add('artist', `artist-${n}`, { name, 'born-in': n % 3 ? 'Leith' : null, biography: null, website: null }));
  ['Stone, slowly', 'Ninety steps', 'What the lift heard'].forEach((title, n) => add('publication', `publication-${n}`, { 'publication-title': title, printed: null, 'written-by': `artist-${n}`, blurb: null }));
  Object.values(entries).filter(e => e.collection === main.id).forEach((e, n) => Object.assign(e.body, { artist: `artist-${n}`, lender: n ? null : 'The harbour office', notes: null }));

  // Visitors have the artists already.
  for (const [id, e] of Object.entries(entries)) if (e.collection === main.id && here.published[id]) here.published[id] = structuredClone(e.body);

  /** What was written in each field that is put away, and in each entry of such a collection. */
  const kept = new Map<string, Body>(), held = new Map<string, (typeof entries)[string]>();
  const putOut = (c: Collection, id: string, more: object) => {
    const f = c.fields.find(f => f.id === id)!, was: Body = {};
    c.away = [...c.away ?? [], { ...f, at: '2027-01-04T09:30:00Z', ...more }]; c.fields = c.fields.filter(x => x !== f);
    for (const [entry, e] of Object.entries(entries)) if (e.collection === c.id) { was[entry] = e.body[id] ?? null; delete e.body[id]; }
    kept.set(id, was);
  };
  const putBack = (c: Collection, id: string, label?: string) => {
    const { at: _, with: __, ...f } = c.away!.find(f => f.id === id)!;
    c.away = c.away!.filter(f => f.id !== id); if (!c.away.length) delete c.away; c.fields = [...c.fields, { ...f, label: label ?? f.label }];
    for (const [entry, e] of Object.entries(entries)) if (e.collection === c.id) e.body[id] = kept.get(id)![entry] ?? null;
  };
  const before = new Map<string, object>(), idOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const asked = (fields: { id: string; label: string; type: CollectionField['type']; target?: string }[]) => fields.map(({ id, label, type, target }) => mine(id, label, type, target ? { target } : {}));
  here.change = (change, operationId) => {
    const again = before.get(operationId), saved = (more: object) => { const said = { status: 'saved', ...more }; before.set(operationId, said); return said; };
    if (again) return again;
    const wrong = (issues: object) => ({ status: 'invalid', issues }), c = [...here.collections, ...here.away].find(c => c.id === change.collection), taken = 'Something here has that name already.';
    if ('label' in change && !change.label) return wrong({ label: 'Give this a name.' });
    if (change.make === 'collection') {
      if (here.collections.some(c => [c.label, c.plural].includes(change.label))) return wrong({ label: taken });
      const id = change.id ?? idOf(change.label);
      here.collections.splice(-1, 0, made(id, change.label, change.plural, `${id}-name`, [mine(`${id}-name`, change.nameLabel, 'text', { display: 'title' }), ...asked(change.fields ?? [])], { revision: 1, seenBy: change.seenBy, keptBy: change.keptBy }));
      return saved({ collection: id, revision: 1 });
    }
    if (change.base !== c!.revision) return { status: 'stale' };
    if (change.make === 'away' || change.make === 'back') {
      here.content.mark += '+'; c!.revision!++;
      const all = [...here.collections, ...here.away];
      if (change.make === 'away') {
        if (change.field) putOut(c!, change.field, {});
        else {
          for (const x of all) for (const f of x.fields.filter(f => f.target === c!.id && x !== c)) { putOut(x, f.id, { with: c!.id }); x.revision!++; }
          const its = Object.entries(entries).filter(([, e]) => e.collection === c!.id);
          for (const [id, e] of its) { held.set(id, e); here.called[id] = String(e.body[c!.nameField!]); delete entries[id]; }
          here.collections = here.collections.filter(x => x !== c); here.away = [...here.away, { ...c!, at: '2027-01-04T09:30:00Z', entries: its.length }];
        }
      } else if (change.field) {
        if (c!.fields.some(f => f.label === (change.label ?? c!.away!.find(f => f.id === change.field)!.label))) { c!.revision!--; return wrong({ label: taken }); }
        putBack(c!, change.field, change.label);
      } else {
        const { at: _, entries: __, ...back } = c!; Object.assign(back, change.label ? { label: change.label, plural: change.plural } : {});
        here.away = here.away.filter(x => x !== c); here.collections = [...here.collections.slice(0, 1), back, ...here.collections.slice(1)];
        for (const [id, e] of held) if (e.collection === c!.id) { entries[id] = e; held.delete(id); }
        for (const x of all) for (const f of (x.away ?? []).filter(f => f.with === c!.id)) { putBack(x, f.id); x.revision!++; }
      }
      return saved({ collection: c!.id, revision: c!.revision });
    }
    if ('label' in change && c!.fields.some(f => f.label === change.label && f.id !== change.field) && !change.plural) return wrong({ label: taken });
    if (change.make === 'field') {
      const { label, help, type, target, ready, shared } = change, id = ready ?? (c!.away?.some(f => f.id === idOf(label)) ? `${idOf(label)}-2` : idOf(label)); // An ID is never used again.
      c!.fields = [...c!.fields, mine(id, label, type, { shared, ...(help ? { help } : {}), ...(target ? { target } : {}) })];
      for (const e of Object.values(entries)) if (e.collection === c!.id) e.body[id] = null;
      here.content.mark += '+'; c!.revision!++;
      return saved({ collection: c!.id, revision: c!.revision, field: id });
    }
    if (change.make === 'fields') {
      c!.fields = [...c!.fields, ...asked(change.fields)]; here.content.mark += '+';
      for (const e of Object.values(entries)) if (e.collection === c!.id) for (const f of change.fields) e.body[f.id] = null;
    } else if (change.make === 'order') c!.fields = [...c!.fields.filter(f => !change.fields.includes(f.id)), ...change.fields.map((id: string) => c!.fields.find(f => f.id === id)!)];
    else if (change.field) c!.fields = c!.fields.map(f => { if (f.id !== change.field) return f; const { help, ...rest } = f, says = change.help ?? help; return { ...rest, label: change.label, ...(says ? { help: says } : {}) }; });
    else Object.assign(c!, { label: change.label, plural: change.plural });
    c!.revision!++;
    return saved({ collection: c!.id, revision: c!.revision });
  };
}
