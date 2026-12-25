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

  const before = new Map<string, object>(), idOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  here.change = (change, operationId) => {
    const again = before.get(operationId), saved = (more: object) => { const said = { status: 'saved', ...more }; before.set(operationId, said); return said; };
    if (again) return again;
    const wrong = (issues: object) => ({ status: 'invalid', issues }), c = here.collections.find(c => c.id === change.collection), taken = 'Something here has that name already.';
    if ('label' in change && !change.label) return wrong({ label: 'Give this a name.' });
    if (change.make === 'collection') {
      if (here.collections.some(c => [c.label, c.plural].includes(change.label))) return wrong({ label: taken });
      const id = idOf(change.label);
      here.collections.splice(-1, 0, made(id, change.label, change.plural, `${id}-name`, [mine(`${id}-name`, change.nameLabel, 'text', { display: 'title' })], { revision: 1, seenBy: change.seenBy, keptBy: change.keptBy }));
      return saved({ collection: id, revision: 1 });
    }
    if (change.base !== c!.revision) return { status: 'stale' };
    if ('label' in change && c!.fields.some(f => f.label === change.label && f.id !== change.field) && !change.plural) return wrong({ label: taken });
    if (change.make === 'field') {
      const { label, help, type, target, ready, shared } = change, id = ready ?? idOf(label);
      c!.fields = [...c!.fields, mine(id, label, type, { shared, ...(help ? { help } : {}), ...(target ? { target } : {}) })];
      for (const e of Object.values(entries)) if (e.collection === c!.id) e.body[id] = null;
      here.content.mark += '+'; c!.revision!++;
      return saved({ collection: c!.id, revision: c!.revision, field: id });
    }
    if (change.make === 'order') c!.fields = [...c!.fields.filter(f => !change.fields.includes(f.id)), ...change.fields.map((id: string) => c!.fields.find(f => f.id === id)!)];
    else if (change.field) c!.fields = c!.fields.map(f => { if (f.id !== change.field) return f; const { help, ...rest } = f, says = change.help ?? help; return { ...rest, label: change.label, ...(says ? { help: says } : {}) }; });
    else Object.assign(c!, { label: change.label, plural: change.plural });
    c!.revision!++;
    return saved({ collection: c!.id, revision: c!.revision });
  };
}
