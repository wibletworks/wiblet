import { contributed, testOwnerSponsor } from './stage-contributors.ts';
import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { Body, Field, Json, PageLink, RecordSchema, Served } from '../../../admin/src/contracts.ts';
import { isDate } from '../../../admin/src/dates.ts';
import { same } from '../../../admin/src/json.ts';
import type { Activation as Shown, ApproveRequest, Between, Blocker, BringLine, BringRequest, Brings, Candidate, Change, Comparison, Difference, Finding, FreezeRequest, FreezeResult, Intent, ActResult, Names, PageCheck, PastRelease, ReleaseGateway, ReleaseHistory, Report, RestoreRequest, StageGateway, WaitingCopy, StillServed } from '../../../admin/src/release-contracts.ts';
import { DESIGN, DETAILS, MENUS, PAGE } from '../../../admin/src/site.ts';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { canonical, largeOf, NotSwitched, sha256, Unreadable, type Activation, type Bundle, type Manifest, type Source, type writeDelivery } from '../../../../internal/publishing/delivery.ts';
import { isFilm } from '../../../../internal/publishing/players.ts';
import { readStage, ticket, visit as visitTo } from '../../../../internal/publishing/access.ts';
import { endShown, show, type Where } from './copies.ts';
import { Ended } from '../room/ask.ts';
import { assemble, covered, loadDesign, lostIn, mismatches, onPage, pagesOf, picture, sharing, Unfit, vanishing, type Built, type Content, type Pinned } from './design.ts';
import { compare, readAll } from './findings.ts';
import { lineage, merge, nodeOf, type Links, type Merged, type Side, type Switch } from './merge.ts';
import { reportsOn } from './reports.ts';
import { BEFORE, letterOf, TERMS, WITH, type Terms } from './stages.ts';
import { structureOf, type Kind, type Structure } from './structure.ts';

/** What the server knows about publishing to one stage. The same for everyone. */
export interface Publishing {
  destination: string;
  /** Explicit opt-in for the installed Test stage only, shared by human and agent gateways. */
  testOwnerReleases?: true;
  delivery: ReturnType<typeof writeDelivery>;
  /** Where compiled page designs are kept. */
  builds: string;
  /** The design the site’s code has now. A release keeps the one it was made with. */
  design: Built;
  /** The fields the site came with. What the database has for them now comes first, once it has any. */
  schema: RecordSchema;
  /** Where this server finds the destination, if not at the address people use. */
  reach?: string;
  /** Where the documents of a release come from. Left out, none can go out. */
  large?: Source;
  /** The delivery folder, for a stage that may be private. */
  folder?: string;
  /** The address where whole copies are shown for a limited time. Left out, none are. */
  copies?: string;
}

type Part = Candidate['included'][number];
/** The part of a candidate that is stored as it is shown, and that its digest covers together with the bundle. */
type Fixed = Pick<Candidate, 'base' | 'destination' | 'preparedBy' | 'preparedAt' | 'note' | 'included' | 'leftOut' | 'pages'> & Required<Pick<Candidate, 'removes' | 'design'>> & Pick<Candidate, 'restores'>
  /** The structure it was made under, by collection. It stays here: a number that jumps tells of a field someone can’t see. */
  & { schemas?: { [collection: string]: number }; brings?: Brings };
interface Row { id: string; digest: string; bundle: string; content: string; baseGeneration: number; fixed: Fixed; contributors: string[] }
interface Author { actor: string; sponsor: string | null; name: string | null; client: string | null; revision: number }
interface Drafts { [recordId: string]: { revision: number; body: Body; /** What the draft still has in fields that an owner put away. In `body` they are empty. */ away?: Body } }
/** The entries that a page design draws itself, whichever collection each is in. */
const entriesIn = (c: Content): { [recordId: string]: Body } => Object.assign({}, ...Object.values(c.entries ?? {}).map(h => h.entries));
/** What a release or a copy has of one entry: a record with pages, one that the design draws or that is only linked to, or one of the site’s own pages, menus and settings. */
const bodyIn = (c: Content, recordId: string): Body | undefined => c.records[recordId] ?? Object.values(c.entries ?? {}).find(h => Object.hasOwn(h.entries, recordId))?.entries[recordId] ?? c.linked?.[recordId] ?? c.parts?.[recordId];
/** Where a value leads, as `targets` in structure.ts gives it. */
type Target = ReturnType<Structure['targets']>[number];
const blank = (v: Json | undefined) => v === undefined || v === null || (typeof v === 'string' && !v.trim());
/** Nothing, as a field holds it that nobody filled in. A menu has a list. */
const none = (v: Json) => v === null || v === '' || Array.isArray(v) && !v.length;

class Stop extends Error { answer: { status: 'changed'; message: string; removes?: PageLink[] } | { status: 'denied' }; constructor(answer: Stop['answer']) { super(answer.status); this.answer = answer; } }
const changed = (message: string) => new Stop({ status: 'changed', message });
const denied = () => new Stop({ status: 'denied' });

/** What one stage asks of another when something is brought across. */
interface Neighbour {
  reconcile(value: Value, held: boolean): Promise<void>;
  serving(value: Value): Promise<Activation | null>;
  /** Takes part there, and may see all it serves now. */
  inside(value: Value, s: Structure): Promise<boolean>;
  place(value: Value): Promise<Candidate['destination']>;
  last(value: Value, upTo: number): Promise<{ [field: string]: Last }>;
  /** Approves a copy there, asking what that stage asks. The copy, or null if this very request was applied before. */
  sign(value: Value, s: Structure, i: Intent, key: string): Promise<Row | null>;
  /** The newest copy there with these very pages, if this person could approve it now. */
  alike(value: Value, s: Structure, bundle: string): Promise<Candidate['together'] | null>;
}
/** The newest copy that changed a field on one stage, and how far the draft had got then. */
interface Last { releaseId: string; generation: number; head: number | null }

/** One stage for one person. `all` has every stage of the site, this one too, and `other` gives the rest of them. */
function stageOf(host: Host, who: { actor: string; name: string }, site: string, p: Publishing, all: Publishing[], other: (stage: string) => Neighbour | undefined) {
  const { actor } = who, at = p.destination, where: Where | undefined = p.folder ? { site, stage: at, folder: p.folder } : undefined;

  /** `turn` takes the destination’s lock: nothing about it changes until this ends. It never waits longer than a client does. With another stage, both, always in the same order. */
  const run = <T>(work: (value: Value, s: Structure) => Promise<T>, turn = true, also?: string) => host.transact(async value => {
    await value("SELECT set_config('transaction_timeout', '7s', true), set_config('lock_timeout', '3s', true), set_config('wiblet.terms', 'access search after together needs fronts', true)", []); // Which terms this program heeds.
    if (turn) await value('SELECT id FROM releases.destinations WHERE site = $1 AND id = ANY (ARRAY(SELECT jsonb_array_elements_text($2::jsonb))) ORDER BY id FOR UPDATE', [site, JSON.stringify([at, ...(also === undefined ? [] : [also])])]);
    for (const stage of [at, ...(also === undefined || also === at ? [] : [also])].sort()) await (stage === at ? reconcile : other(stage)?.reconcile)?.(value, turn);
    return work(value, await structureOf(value, site, p.schema, p.design.design.contract.entries));
  });
  /** A refusal undoes whatever was written on the way to it. */
  const answered = <T>(work: Promise<T>, operationId?: string) => work.catch(async (error: unknown) => {
    if (error instanceof Stop) return error.answer;
    if (error instanceof Unfit) return changed(error.message).answer;
    // While the folder is in use, that can be this very request, sent before. So say nothing about it: the person’s screen asks later.
    if (error instanceof NotSwitched && !await busy() && !(await p.delivery.since(-1)).some(s => s.operationId === operationId)) return changed('Something else is publishing here, or already has. Nothing was done. Look again.').answer;
    throw error;
  });
  const json = async <T>(value: Value, statement: string, values: string[]) => { const said = await value(statement, values); return said === undefined ? undefined : JSON.parse(said) as T; };

  /** A publish past its last check goes on without the database’s turn. Only its lock on the folder shows that. */
  const busy = () => p.delivery.busy().catch(error => { if (error instanceof Unreadable) return true; throw error; });

  // ---- What is live ----

  const recorded = async (value: Value) => Number(await value('SELECT coalesce(max(generation), -1) FROM releases.activations WHERE site = $1 AND destination = $2', [site, at]));
  /** Adds switches the folder has and the database lacks, as after a crash. A publish is never repeated to find out. */
  async function reconcile(value: Value, held: boolean): Promise<void> {
    const live = await p.delivery.live().catch(unreadable);
    if (!live || live.generation <= await recorded(value)) return;
    if (!held) await value('SELECT id FROM releases.destinations WHERE site = $1 AND id = $2 FOR UPDATE', [site, at]);
    for (const a of await p.delivery.since(await recorded(value))) await record(value, a);
  }
  async function record(value: Value, a: Activation): Promise<void> {
    await value(`INSERT INTO releases.activations (site, destination, generation, release, bundle, candidate, operation, actor, name, at)
      VALUES ($1, $2, $3::bigint, $4, $5, nullif($6, ''), $7, $8, $9, $10::timestamptz)`,
      [site, at, String(a.generation), a.releaseId, a.bundle, a.approved?.candidateId ?? '', a.operationId, a.actor, a.by, a.at]);
    // The folder says it happened. Whatever is here about that request must never keep the rest from being read.
    if (a.approved) await value("INSERT INTO releases.operations (site, actor, id, request, outcome, candidate) VALUES ($1, $2, $3, $4, 'applied', $5) ON CONFLICT DO NOTHING", [site, a.actor, a.operationId,
      intentKey('publish', { candidateId: a.approved.candidateId, digest: a.approved.digest, expectedGeneration: a.generation - 1, policyVersion: a.approved.policy }), a.approved.candidateId]);
  }
  /** Null when it can’t be read, or when the folder is older than the record of it. Then nobody knows, and nothing may be done. */
  async function serving(value: Value): Promise<Activation | null> {
    const live = await p.delivery.live().catch(unreadable);
    return live && live.generation >= await recorded(value) ? live : null;
  }
  const manifestOf = async (value: Value, bundle: string) => { const m = await json<Manifest>(value, 'SELECT manifest FROM releases.bundles WHERE hash = $1', [bundle]); if (!m) throw new Error('a release is missing from the database'); return m; };
  const contentOf = async (value: Value, hash: string) => { const c = await json<Content>(value, 'SELECT body FROM releases.contents WHERE hash = $1', [hash]); if (!c) throw new Error('a release’s content is missing from the database'); return c; };
  const bytesOf = (value: Value) => async (hash: string) => { const b = await value("SELECT encode(bytes, 'base64') FROM releases.files WHERE hash = $1", [hash]); if (b === undefined) throw new Error('a published file is missing from the database'); return Buffer.from(b, 'base64'); };
  /** A release with all its files. Many come in one answer, because there is one for each page, and never more than 8 MB unless one is larger by itself, because pictures can be. */
  async function bundleOf(value: Value, digest: string): Promise<Bundle> {
    const manifest = await manifestOf(value, digest), files: Bundle['files'] = new Map(), needed = [...new Set([...manifest.pages, ...manifest.media.filter(m => m.size === undefined)].map(f => f.file).concat(manifest.missing))];
    const from = 'FROM releases.files WHERE hash = ANY (ARRAY(SELECT jsonb_array_elements_text($1::jsonb)))', sizes = (await json<{ [hash: string]: number }>(value, `SELECT coalesce(json_object_agg(hash, octet_length(bytes)), '{}') ${from}`, [JSON.stringify(needed)]))!;
    for (let at = 0, next = 0; at < needed.length; at = next) {
      for (let all = 0; next < needed.length && (next === at || all + sizes[needed[next]!]! <= 8e6); next++) all += sizes[needed[next]!]!;
      const found = (await json<{ [hash: string]: string }>(value, `SELECT coalesce(json_object_agg(hash, encode(bytes, 'base64')), '{}') ${from}`, [JSON.stringify(needed.slice(at, next))]))!;
      for (const hash of needed.slice(at, next)) { if (found[hash] === undefined) throw new Error('a published file is missing from the database'); files.set(hash, Buffer.from(found[hash], 'base64')); }
    }
    return { digest, manifest, files, ...(p.large ? { large: p.large } : {}) };
  }
  const termsFor = async (value: Value, stage: string): Promise<Terms> => await json<Terms>(value, TERMS, [site, stage]) ?? BEFORE;
  const terms = (value: Value) => termsFor(value, at);
  const place = async (value: Value) => (await json<Candidate['destination']>(value, "SELECT json_build_object('id', id, 'label', label, 'url', url) FROM releases.destinations WHERE site = $1 AND id = $2", [site, at]))!;

  // ---- Who may do and see what ----

  // Preserve the authenticated actor in records, approvals, field checks and receipts.
  const ownerStage = at === 'test' && p.testOwnerReleases === true;
  const principal = async (value: Value, person: string) => ownerStage
    ? await testOwnerSponsor(value, site, person) ?? person : person;
  const may = async (value: Value, act: 'prepare' | 'approve' | 'publish', person = actor) => await value('SELECT releases.may($1, $2, $3, $4)', [site, at, await principal(value, person), act]) === 't';
  const involved = async (value: Value, person = actor) => await may(value, 'prepare', person) || await may(value, 'approve', person) || await may(value, 'publish', person);
  const policy = async (value: Value) => (await json<{ version: number; independent: boolean }>(value, "SELECT json_build_object('version', version, 'independent', independent) FROM releases.policies WHERE site = $1 AND destination = $2 ORDER BY version DESC LIMIT 1", [site, at]))!;
  /** Whether this person may do all of it, also with work of their own. `mayApprove` still decides for each copy. */
  const alone = async (value: Value) => await may(value, 'prepare') && await may(value, 'approve') && await may(value, 'publish') && !(await policy(value)).independent && await value('SELECT releases.owns($1, $2)', [site, await principal(value, actor)]) === 't';
  /** When the first of their rights that end by themselves does, because a visit may rest on it. */
  const rightsEnd = async (value: Value) => Number(await value(`SELECT extract(epoch FROM min(e)) * 1000 FROM (SELECT expires_at AS e FROM releases.grants WHERE site = $1 AND destination = $2 AND actor = $3
    UNION ALL SELECT expires_at FROM draft_grants WHERE site = $1 AND actor = $3 AND action = 'read' UNION ALL SELECT expires_at FROM link_grants WHERE site = $1 AND actor = $3) x WHERE e > clock_timestamp()`, [site, at, actor]) ?? Infinity);
  // Each of the next four asks the database one question, however many there are: a site can have thousands of fields that differ. What decides is the same function there for one as for all.
  /** Which of these someone may link to and see. It holds the rows behind each yes until the transaction ends, always in the same order. */
  async function mayLink(value: Value, targets: Target[], person = actor): Promise<(t: Target) => boolean> {
    const key = (t: Target) => `${t.kind} ${t.id}`, asked = [...new Map(targets.map(t => [key(t), t])).values()].sort((a, b) => a.kind < b.kind || a.kind === b.kind && a.id < b.id ? -1 : 1);
    const said = asked.length ? (await json<boolean[]>(value, `SELECT json_agg(hold_link($1, t ->> 'kind', t ->> 'id', $2) ORDER BY nth) FROM (SELECT * FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY a(t, nth) ORDER BY nth) x`, [site, person, JSON.stringify(asked)]))! : [];
    const yes = new Set(asked.filter((_, n) => said[n] === true).map(key));
    return t => yes.has(key(t));
  }
  /** The fields each of these entries has for this person: the one field policy, asked for all of them at once. */
  const granted = async (value: Value, recordIds: Iterable<string>, act: 'read' | 'save', person = actor): Promise<Map<string, Set<string>>> => {
    const ids = [...new Set(recordIds)];
    return new Map(ids.length ? Object.entries((await json<{ [recordId: string]: string[] }>(value, 'SELECT json_object_agg(id, granted_fields($1, id, $2, $3)) FROM jsonb_array_elements_text($4::jsonb) id', [site, person, act, JSON.stringify(ids)]))!).map(([id, fields]) => [id, new Set(fields)]) : []);
  };
  /** Whether the draft could hold each of these values: `links` as a link, for a field that is one, and `fits` as what a field of the site’s own pages, menus and settings takes. */
  async function storable(value: Value, s: Structure, changes: Change[]): Promise<Map<Change, { links: boolean; fits: boolean }>> {
    const asked = changes.map(c => ({ field: c.fieldId, value: c.value, kind: s.links[c.fieldId], type: s.part(c.recordId) && s.field(c.fieldId)!.type }));
    const said = asked.length ? (await json<{ links: boolean; fits: boolean }[]>(value, `SELECT json_agg(json_build_object('links', x ->> 'kind' IS NULL OR link_shaped(x ->> 'kind', x -> 'value'),
        'fits', x ->> 'type' IS NULL OR fits(x ->> 'type', x -> 'value') AND (x ->> 'type' <> 'option' OR listed($1, x ->> 'field', x -> 'value'))) ORDER BY nth) FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY a(x, nth)`, [site, JSON.stringify(asked)]))! : [];
    return new Map(changes.map((c, n) => [c, said[n]!]));
  }
  /** What these values link to is called: as the first of these copies or releases has it, and otherwise now. For values this person may see. */
  async function namesOf(value: Value, s: Structure, parts: { fieldId: string; values: (Json | undefined)[] }[], ...from: Content[]): Promise<Names> {
    const found = new Map<string, Target & { fieldId: string; own: boolean; name: string | undefined }>();
    for (const { fieldId, values } of parts) for (const { kind, id } of values.flatMap(v => s.targets(fieldId, v))) {
      if (found.has(`${fieldId} ${id}`)) continue;
      const entry = s.kinds[kind] ?? s.parts[kind], name = from.map(c => entry ? bodyIn(c, id)?.[entry.schema.titleField] : c.links[fieldId]?.[id]?.label).find((n): n is string => typeof n === 'string');
      found.set(`${fieldId} ${id}`, { fieldId, id, kind, own: !!entry, name });
    }
    const ask = [...found.values()].filter(x => x.name === undefined);
    const said = ask.length ? (await json<(string | null)[]>(value, `SELECT json_agg(CASE WHEN (x ->> 'own')::boolean THEN entry_name($1, x ->> 'id') ELSE (SELECT target_label(t.site, t.kind, t.id) FROM link_targets t WHERE t.site = $1 AND t.kind = x ->> 'kind' AND t.id = x ->> 'id') END ORDER BY nth)
      FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY a(x, nth)`, [site, JSON.stringify(ask)]))! : [];
    ask.forEach((x, n) => { x.name = said[n] ?? undefined; });
    const names: Names = {};
    for (const { fieldId, id, name } of found.values()) if (name !== undefined) (names[fieldId] ??= {})[id] = name;
    return names;
  }
  /** Which of these values are this person’s to see: the field, and what it links to. */
  async function visible<T extends { recordId: string; fieldId: string; value: Json | undefined }>(value: Value, s: Structure, parts: T[]): Promise<T[]> {
    // Links first: that can wait for someone who is taking a right away, and by then the fields may have gone too.
    const to = parts.map(x => s.targets(x.fieldId, x.value)), may = await mayLink(value, to.flat()), fields = await granted(value, parts.map(x => x.recordId), 'read');
    return parts.filter((x, n) => fields.get(x.recordId)!.has(x.fieldId) && to[n]!.every(may));
  }
  /** Every value in the copy, on both sides, or nothing. A reviewer never approves something with a part left out. */
  async function sees(value: Value, s: Structure, included: Part[], person = actor): Promise<boolean> {
    const links = included.flatMap(i => [i.before, i.after].flatMap(v => s.targets(i.fieldId, v)));
    if (!links.every(await mayLink(value, links, person))) return false;
    const fields = await granted(value, included.map(i => i.recordId), 'read', person);
    return included.every(i => fields.get(i.recordId)!.has(i.fieldId));
  }
  /** What was found once, so that a request with several questions about the same pages asks for each part of them once. Never kept from one request to the next, and the last check before a switch begins with nothing. */
  interface Found { open?: Promise<{ design: string; content: Content }[]>; fields: Map<string, Set<string>>; uses: Map<string, boolean>; clear: Map<string, boolean> }
  const nothingYet = (): Found => ({ fields: new Map(), uses: new Map(), clear: new Map() });
  /**
   * The part of these pages that isn’t public anyway, by record and field: what no open stage serves now with this same page design. Under another
   * design an open stage can hold a value that none of its pages show.
   */
  async function hidden(value: Value, m: Manifest, found: Found): Promise<{ recordId: string; fieldId: string; value: Json }[]> {
    const content = await contentOf(value, m.content), known = (await (found.open ??= (async () => {
      const now: { design: string; content: Content }[] = [];
      for (const q of all) if ((await termsFor(value, q.destination)).access === 'open') {
        const live = await q.delivery.live().catch(unreadable), its = live && await manifestOf(value, live.bundle);
        if (its) now.push({ design: its.design, content: await contentOf(value, its.content) });
      }
      return now;
    })())).filter(k => k.design === m.design);
    return Object.entries({ ...content.records, ...content.linked, ...content.parts, ...entriesIn(content) }).flatMap(([recordId, body]) => Object.entries(body).filter(([f, v]) => !blank(v) && !known.some(k => same(bodyIn(k.content, recordId)?.[f] ?? null, v))).map(([fieldId, v]) => ({ recordId, fieldId, value: v })));
  }
  /**
   * The one question about a private stage: whether this person takes part there and may see all of `bundle`. An open one hides nothing. Whoever is
   * turned away gets the answer for a stage that isn’t there, because even “you can’t see this” would tell of something.
   */
  async function clear(value: Value, s: Structure, bundle: string, person = actor, found = nothingYet()): Promise<boolean> {
    const before = found.clear.get(`${person} ${bundle}`);
    if (before !== undefined) return before;
    const said = await (async () => {
      if ((await terms(value)).access === 'open') return true;
      if (!await involved(value, person)) return false;
      const parts = await hidden(value, await manifestOf(value, bundle), found);
      for (const [id, fields] of await granted(value, parts.map(x => x.recordId).filter(id => !found.fields.has(`${person} ${id}`)), 'read', person)) found.fields.set(`${person} ${id}`, fields);
      if (!parts.every(x => found.fields.get(`${person} ${x.recordId}`)!.has(x.fieldId))) return false;
      const links = parts.flatMap(x => s.targets(x.fieldId, x.value)), key = (t: Target) => `${person} ${t.kind} ${t.id}`;
      const fresh = links.filter(t => !found.uses.has(key(t))), may = await mayLink(value, fresh, person);
      for (const t of fresh) found.uses.set(key(t), may(t));
      return links.every(t => found.uses.get(key(t)));
    })();
    found.clear.set(`${person} ${bundle}`, said);
    return said;
  }
  /** The same about what is served now. Nobody can say it of a stage that can’t be read. */
  async function clearNow(value: Value, s: Structure, person = actor, found?: Found): Promise<boolean> {
    if ((await terms(value)).access === 'open') return true;
    const live = await serving(value);
    return !!live && clear(value, s, live.bundle, person, found);
  }
  /** Every value the copy changes, on both sides, and on a private stage everything else on its pages too. */
  const seesCopy = async (value: Value, s: Structure, c: Row, person = actor, found?: Found) => await sees(value, s, c.fixed.included, person) && await clear(value, s, c.bundle, person, found);
  /** Whether this copy is theirs to open. On a private stage what is served now may hold something newer that they can’t see, and a copy tells of it. */
  const opens = async (value: Value, s: Structure, c: Row, found?: Found) => await involved(value) && await seesCopy(value, s, c, actor, found) && (!await serving(value) || await clearNow(value, s, actor, found));
  /** Why this person can’t approve this copy, or true. */
  async function mayApprove(value: Value, c: Row, person = actor): Promise<true | string> {
    if (!await may(value, 'approve', person)) return 'A reviewer needs to approve this.';
    if (!(ownerStage ? await contributed(value, site, person, c.contributors) : c.contributors.includes(person))) return true;
    if ((await policy(value)).independent) return 'Someone who didn’t work on this change needs to approve it.';
    return await value('SELECT releases.owns($1, $2)', [site, await principal(value, person)]) === 't' || 'Only an owner of the site may approve their own work.';
  }

  /** What each of these fields is now, for a screen that was opened before an owner added one. Only fields it is given values for. */
  const fieldsOf = (s: Structure, parts: { fieldId: string }[]): Field[] => [...new Set(parts.map(x => x.fieldId))].flatMap(id => s.field(id) ?? []);
  /** Whether a design has a place for this field, or for the name of an entry like this one. */
  function shows(s: Structure, { design: { contract: { fields, parts, entries } } }: Built, recordId: string, fieldId: string): boolean {
    const k = s.linked(recordId), part = s.part(recordId)?.part;
    if (part) return !!parts && (part === 'menus' ? parts.menus.includes(recordId.slice(MENUS.length)) : part === 'pages' && Object.values<string>(PAGE).includes(fieldId) || Object.hasOwn(parts.fields, fieldId));
    if (!k) return Object.hasOwn(fields, fieldId);
    const its = s.asks(entries, k.id);
    if (fieldId !== k.schema.titleField) return !!its && Object.hasOwn(its, fieldId) && !s.closed(fieldId);
    return !!its || [...Object.keys(fields), ...Object.values(entries ?? {}).flatMap(e => Object.keys(e.fields))].some(f => s.links[f] === k.id);
  }
  const notShown = (s: Structure, recordId: string, fieldId: string) => { const k = s.linked(recordId); return s.drawn(recordId) && s.closed(fieldId) ? `Only owners can see ${s.label(fieldId)}, so it never goes out.` : `The page design doesn’t show ${k && fieldId === k.schema.titleField ? k.schema.plural ?? k.schema.label : s.label(fieldId)}, so this stays in the draft.`; };
  /** Says what an entry is when it has no pages of its own, in the site’s own words. */
  const told = <T extends { recordId: string }>(s: Structure, rows: T[]): (T & { kind?: string; drawn?: string })[] => rows.map(x => { const p = s.part(x.recordId), k = s.linked(x.recordId) ?? (p?.part === 'menus' ? p : undefined); return k ? { ...x, kind: k.schema.label, ...(s.drawn(x.recordId) ? { drawn: k.schema.titleField } : {}) } : x; });

  // ---- Comparing drafts with what is live ----

  // OFFSET 0 has each name looked at once, and not for every grant there is.
  const readDrafts = async (value: Value, s: Structure): Promise<Drafts> => {
    const found = await json<{ [recordId: string]: Drafts[string] & { collection: string | null } }>(value, `SELECT coalesce(json_object_agg(m.name, json_build_object('revision', d.revision, 'body', d.body,
      'collection', (SELECT e.collection FROM entry_collections e JOIN collections c ON c.site = e.site AND c.id = e.collection WHERE e.site = $1 AND e.name = m.name AND c.owner = 'site'))), '{}')
    FROM (SELECT DISTINCT name FROM draft_grants WHERE site = $1 AND actor = $2 AND action = 'read' OFFSET 0) m, load_draft($1, m.name, $2) d WHERE m.name ~ '^[A-Za-z0-9_-]{1,100}$'`, [site, actor]) ?? {};
    // One made since the structure was read would pass for a record with pages.
    const mine = Object.fromEntries(Object.entries(found).filter(([id, d]) => d.collection === ((s.linked(id) ?? s.part(id))?.id ?? null) && (!s.linked(id)?.gone || s.drawn(id))));
    // What was put away is empty as far as any copy goes. Whoever can’t see it isn’t told of it here either.
    if (s.away.size) for (const [id, d] of Object.entries(mine)) for (const f of s.away.keys()) if (Object.hasOwn(d.body, f)) { (d.away ??= {})[f] = d.body[f]!; d.body[f] = null; }
    return mine;
  };
  /** Who changed each of these fields, newest first, since it was as it is live. Up to the revision that was read, because a later save may have landed since. */
  const authors = async (value: Value, asked: { recordId: string; fieldId: string; live: Json; revision: number }[]) => asked.length ? (await json<Author[][]>(value, `SELECT json_agg((SELECT coalesce(json_agg(json_build_object('actor', a.actor, 'sponsor', a.sponsor, 'client', a.client, 'revision', a.revision,
      'name', identity.person_name(coalesce(a.sponsor, a.actor))) ORDER BY a.revision DESC), '[]') FROM releases.authors($1, x ->> 'recordId', x ->> 'fieldId', x -> 'live', (x ->> 'revision')::bigint) a) ORDER BY nth)
    FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY q(x, nth)`, [site, JSON.stringify(asked)]))! : [];
  type Hand = Omit<Author, 'revision'>;
  /**
   * For each of these values, whoever had a part in exactly it at any time, because the draft can have gone back to what is live in between, or what is
   * live have moved to something it once held: so counted from what each earlier copy started from as well, on any stage. If it was changed on the way out, only that
   * copy knows of it. All in one question, because it reads every copy there has been.
   */
  async function hadPart(value: Value, asked: { recordId: string; fieldId: string; live: Json; value: Json }[]): Promise<Hand[][]> {
    const found = asked.length ? await json<(Hand & { n: number })[]>(value, `WITH a AS (SELECT n, "recordId" AS label, "fieldId" AS field, coalesce(live, 'null') AS live, coalesce(value, 'null') AS val
        FROM jsonb_to_recordset($2::jsonb) AS r(n int, "recordId" text, "fieldId" text, live jsonb, value jsonb)),
      went AS MATERIALIZED (SELECT i ->> 'recordId' AS label, i ->> 'fieldId' AS field, i -> 'before' AS was, i -> 'after' AS val, (i -> 'differsFromDraft')::boolean AS apart, c.contributors
        FROM releases.candidates c, jsonb_array_elements(c.fixed -> 'included') i WHERE c.site = $1)
      SELECT coalesce(json_agg(json_build_object('n', w.n, 'actor', w.who, 'sponsor', d.sponsor, 'client', d.client, 'name', identity.person_name(coalesce(d.sponsor, w.who))) ORDER BY w.n, w.who), '[]') FROM (
        SELECT a.n, who FROM a, releases.writers($1, a.label, a.field, a.live, a.val) who
        UNION SELECT b.n, who FROM (SELECT DISTINCT a.*, went.was FROM a JOIN went USING (label, field, val)) b, releases.writers($1, b.label, b.field, b.was, b.val) who
        UNION SELECT a.n, who FROM a JOIN went USING (label, field, val), unnest(went.contributors) who WHERE went.apart) w
      LEFT JOIN drafts.delegations d ON d.actor = w.who`, [site, JSON.stringify(asked.map((x, n) => ({ n, ...x })))]) ?? [] : [];
    const by: Hand[][] = asked.map(() => []);
    for (const w of found) by[w.n]!.push(w);
    return by;
  }
  const nameOf = (a: Hand | undefined) => a && (a.client ? `${a.client}, an agent for ${a.name ?? 'someone'}` : a.name) || undefined;

  /** The entries of other collections that these bodies link to. */
  const linksOf = (s: Structure, bodies: (Body | undefined)[]) => new Set(bodies.flatMap(b => Object.entries(s.links).flatMap(([f, kind]) => s.kinds[kind] ? s.targets(f, b?.[f]).map(t => t.id) : [])));
  /** Whether there is nothing to send of this one: a page that is off the site, here and there, or a menu that the project no longer has. */
  const away = (s: Structure, id: string, draft: Body, live: Body | undefined): boolean => {
    const part = s.part(id)?.part;
    return part === 'pages' ? draft[PAGE.path] === null && !live?.[PAGE.path] : part === 'menus' && !live && !p.design.design.contract.parts?.menus.includes(id.slice(MENUS.length));
  };
  /** An entry that is only linked to counts once something that goes out links to it, in a draft this person can read or in what is served. */
  async function differences(value: Value, s: Structure, content: Content, drafts: Drafts, design: string): Promise<(Difference & { authors: Author[] })[]> {
    // What an owner put away is only of interest where a page has it. Anything else couldn’t be taken off, and nobody would see that it was.
    const drawn = s.away.size ? [await designed(design), p.design] : [], seen = (recordId: string, fieldId: string, live: Json) => !s.away.has(fieldId) || !blank(live) && drawn.some(b => shows(s, b, recordId, fieldId));
    const goes = (id: string, body: Body): Body => { const can = s.counted(id, body); return Object.fromEntries(can.filter(f => Object.hasOwn(body, f.id)).map(f => [f.id, body[f.id]!])); }; // A field that no page shows leads nowhere.
    const used = linksOf(s, [...Object.entries(drafts).filter(([id]) => !s.linked(id) || s.drawn(id)).map(([id, d]) => s.linked(id) ? goes(id, d.body) : d.body), ...Object.values(content.records), ...Object.values(entriesIn(content))]);
    const own = entriesIn(content), differs = Object.entries(drafts).flatMap(([recordId, { body, revision }]) => {
      const had = bodyIn(content, recordId);
      // One that was put away is taken off with its pages. As a name it goes with what links to it.
      if (s.linked(recordId)?.gone && !Object.hasOwn(own, recordId)) return [];
      return (s.linked(recordId) && !s.drawn(recordId) && !used.has(recordId) || away(s, recordId, body, had) ? [] : s.counted(recordId, body, had)).flatMap(({ id: fieldId }) => {
        if (!Object.hasOwn(body, fieldId)) return []; // Withheld. It leaves no trace here either.
        const live = had?.[fieldId] ?? null, draft = body[fieldId]!;
        return same(live, draft) || live === null && none(draft) || !seen(recordId, fieldId, live) ? [] : [{ recordId, fieldId, value: live, live, draft, revision, body }];
      });
    });
    const theirs = await visible(value, s, differs), wrote = await authors(value, theirs.map(({ recordId, fieldId, live, revision }) => ({ recordId, fieldId, live, revision }))), names = await whoPutAway(value, s, theirs);
    // Whoever put a field away is the one who takes it off, whatever anyone wrote in it.
    const by = theirs.map(({ fieldId }, n): Author[] => { const its = s.away.get(fieldId); return its ? [{ actor: its.by, sponsor: null, client: null, revision: Infinity, name: names[its.by] ?? null }] : wrote[n]!; });
    // The newest release that changed each field, and how far the draft had got when that copy was made, or the one on another stage that it was brought from.
    const before = await last(value, Number.MAX_SAFE_INTEGER, theirs);
    return theirs.map(({ recordId, fieldId, live, draft, body }, n) => {
      const authors = by[n]!, changedBy = nameOf(authors[0]), newest = before[`${recordId}.${fieldId}`], corrected = newest && newest.head !== null && newest.head >= (authors[0]?.revision ?? 0);
      return { recordId, recordTitle: s.title(recordId, bodyIn(content, recordId), body), fieldId, live, draft, ...(s.away.has(fieldId) ? { away: true as const } : {}), authors, ...(changedBy ? { changedBy } : {}), ...(corrected ? { corrected: { releaseId: newest.releaseId } } : {}) };
    });
  }
  const whoPutAway = async (value: Value, s: Structure, among: { fieldId: string }[]) => {
    const people = [...new Set(among.flatMap(x => s.away.get(x.fieldId)?.by ?? []))];
    return people.length ? (await json<{ [person: string]: string | null }>(value, 'SELECT json_object_agg(p, identity.person_name(p)) FROM jsonb_array_elements_text($1::jsonb) p', [JSON.stringify(people)]))! : {};
  };
  /** Whose work each is. Someone may have brought back words that were somebody else’s before the draft last matched what is live, so that is asked too. */
  async function owned(value: Value, all: (Difference & { authors: Author[] })[]): Promise<typeof all> {
    const had = await hadPart(value, all.map(d => ({ recordId: d.recordId, fieldId: d.fieldId, live: d.live, value: d.draft })));
    return all.map((d, n) => {
      // An agent’s words are said to be for someone, so that person isn’t named again for the same part.
      const theirs: Hand[] = [...d.authors, ...(d.away ? [] : had[n]!).filter((a, _, all) => !all.some(x => x.sponsor === a.actor))].filter(a => a.actor !== actor);
      const others = [...new Set(theirs.map(a => nameOf(a) ?? 'Someone else'))];
      return { ...d, ...(others.length ? { others } : d.authors.length ? { mine: true as const } : {}) };
    });
  }

  // ---- Making a fixed copy ----

  /** Why a value can’t go on a page, whoever wrote it. The draft may hold it: a draft can be unfinished. */
  function unfit(s: Structure, fieldId: string, v: Json): string | null {
    const f = s.field(fieldId)!;
    if (v === null) return null;
    if (f.type === 'date') return isDate(v) ? null : `${f.label} isn’t a date.`;
    if (f.type === 'image') return typeof v !== 'object' || Array.isArray(v) || typeof v.asset !== 'string' || !v.asset ? `Choose a picture for ${f.label}, or take it out.`
      : typeof v.alt !== 'string' || !v.alt.trim() ? `Describe the picture in ${f.label} for people who can’t see it.` : null;
    if (f.type === 'document') return typeof v === 'object' && !Array.isArray(v) && typeof v.file === 'string' && v.file ? null : `Choose a document for ${f.label}, or take it out.`;
    if (f.type === 'video') return !isFilm(v) ? `Paste the address of ${f.label} again.` : v.title.trim() ? null : `Give the film in ${f.label} a title, for people who can’t see it.`;
    if (f.type === 'menu') return Array.isArray(v) && v.every(i => { const { label, entry, href } = Object(i) as Body; return !blank(label) && (!blank(entry) || !blank(href)); }) ? null : 'Every item needs a name, and a page or an address to go to.';
    return typeof v === 'string' ? null : `${f.label} isn’t text.`;
  }
  /** Whether each of these records can stand on its pages. Values that exist only in the draft are named, never added. */
  function gaps(s: Structure, built: Built, records: Content['records'], touched: string[], drafts: Drafts, where: string): string[] {
    return touched.flatMap(id => {
      const body = records[id]!, title = s.title(id, body, drafts[id]?.body), out: string[] = [];
      for (const [fieldId, { required }] of Object.entries(built.design.contract.fields)) {
        if (!required || !blank(body[fieldId])) continue;
        out.push(blank(drafts[id]?.body[fieldId]) ? `${title} needs ${s.label(fieldId)} before it can go out.` : `${title} needs ${s.label(fieldId)}, which is only in the draft. Include it, or leave ${title} out of ${where}.`);
      }
      for (const f of s.schema.fields) {
        if (f.type !== 'date' || !f.notBefore) continue;
        const [start, end] = [body[f.notBefore], body[f.id]];
        if (isDate(start) && isDate(end) && end < start) out.push(`${title}: ${f.label} would be before ${s.label(f.notBefore)}.`);
      }
      return out;
    });
  }
  /**
   * The same for the site’s own pages, and for every menu here: one can link to a page that this copy takes away. `touched` are
   * the pages to look at. A page needs an address only if its draft has one, because clearing it takes the page off the site.
   * `brought` is for a copy out of what another stage serves: which, whether its page design comes too, and what both serve, for the title of a page that the copy doesn’t have.
   */
  async function partGaps(s: Structure, built: Built, { records, parts = {}, entries }: Pick<Content, 'records' | 'parts' | 'entries'>, touched: string[], drafts: Drafts, where: string, brought?: { from: string; design: boolean; known: Content[] }): Promise<string[]> {
    const { templates = {} } = built.design.contract.parts ?? {}, called = (id: string) => s.title(id, bodyIn({ records, parts, links: {} }, id), ...(brought?.known ?? []).map(c => bodyIn(c, id)), drafts[id]?.body);
    const pages = touched.filter(id => s.part(id)?.part === 'pages').flatMap(id => {
      const body = parts[id] ?? {}, title = called(id), design = body[PAGE.template];
      if (blank(body[PAGE.path])) return blank(drafts[id]?.body[PAGE.path]) || !where ? [] : [`${title} needs ${s.label(PAGE.path)}, which is only in the draft. Include it, or leave ${title} out of ${where}.`];
      const out = [PAGE.title, PAGE.template].filter(f => blank(body[f])).map(f => blank(drafts[id]?.body[f]) ? `${title} needs ${s.label(f)} before it can go out.` : `${title} needs ${s.label(f)}, which is only in the draft. Include it, or leave ${title} out of ${where}.`);
      if (typeof design === 'string' && design && !Object.hasOwn(templates, design)) out.push(`${title} uses a template that the page design ${brought?.design ? `from ${brought.from} doesn’t have. Keep the one ${where} has, or give ${title} another template there first`
        : brought ? `of this copy doesn’t have. Take the one from ${brought.from} too, or leave ${title} out`
        : where ? `of this copy doesn’t have. Include the newer page design, or leave ${title} out` : 'there was then doesn’t have'}.`);
      return out;
    });
    const lost = (await lostIn(built, { records, parts, ...(entries ? { entries } : {}) })).filter(l => l.entry); // One that goes nowhere yet is for unfit to name.
    return [...pages, ...lost.map(l => `${called(l.menu)}: ${l.label} goes to ${called(l.entry)}, which wouldn’t be on ${where || 'the site'}. Include that page, or take ${l.label} out of the menu.`)];
  }
  /** The entries these link to, each with its name out of `known`, and the links to one that isn’t there or has no name. A copy holds no others, and none that it has whole. */
  function hold(s: Structure, { records, entries, linked: known = {} }: Pick<Content, 'records' | 'entries' | 'linked'>): { linked?: NonNullable<Content['linked']>; without: { recordId: string; fieldId: string; id: string }[] } {
    const held: NonNullable<Content['linked']> = {}, without: { recordId: string; fieldId: string; id: string }[] = [], own = entriesIn({ records, links: {}, ...(entries ? { entries } : {}) });
    for (const [recordId, body] of Object.entries({ ...records, ...own })) for (const [fieldId, kind] of Object.entries(s.links)) {
      const entry = s.kinds[kind], id = entry ? s.targets(fieldId, body[fieldId])[0]?.id : undefined;
      if (!id) continue;
      const name = (own[id] ?? (s.linked(id) ? known : records)[id])?.[entry!.schema.titleField];
      if (blank(name)) without.push({ recordId, fieldId, id }); else if (!own[id]) held[id] = { [entry!.schema.titleField]: name! };
    }
    return { ...(Object.keys(held).length ? { linked: held } : {}), without };
  }
  /**
   * What this design draws of a content’s entries, and nothing else. One that was only a name until now is one of its own. A field it doesn’t ask for goes, because what no page shows
   * is nothing that anybody can read there, and it would be public again unread as soon as a later design asked for it. An entry it doesn’t draw is a name again, for as long as something links to it.
   */
  function fitted(s: Structure, { design: { contract } }: Built, content: Content): Content {
    const names: NonNullable<Content['linked']> = {}, { entries: _, linked: __, ...rest } = content, next: Content = { ...rest };
    for (const [id, body] of [...Object.entries(content.linked ?? {}), ...Object.entries(entriesIn(content))]) {
      const k = s.linked(id), its = k && s.asks(contract.entries, k.id);
      if (!k) { if (content.linked?.[id]) names[id] = body; } // One of the site’s own collection.
      // Nothing new of a collection that was put away: only an entry that has its pages already keeps them, until somebody takes those off.
      else if (!its || k.gone && content.linked?.[id]) names[id] = { [k.schema.titleField]: body[k.schema.titleField] ?? null };
      else inside(next, k)[id] = Object.fromEntries(Object.entries(body).filter(([f]) => f === k.schema.titleField || Object.hasOwn(its, f) && !s.closed(f)));
    }
    const { linked } = hold(s, { ...next, linked: names });
    if (linked) next.linked = linked;
    if (canonical(next) === canonical(content)) return content;
    // And what its pictures and lists were called then, only for what is still there.
    next.links = {};
    for (const body of [...Object.values(next.records), ...Object.values(next.parts ?? {}), ...Object.values(entriesIn(next))]) for (const f of Object.keys(s.links)) for (const { id } of s.targets(f, body[f])) { const pin = content.links[f]?.[id]; if (pin) (next.links[f] ??= {})[id] = pin; }
    return next;
  }
  const inside = (content: Content, k: Kind) => ((content.entries ??= {})[k.id] ??= { name: k.schema.titleField, entries: {} }).entries;
  /** Whether each entry that the design draws can stand there: it needs its name. */
  function entryGaps(s: Structure, content: Pick<Content, 'entries'>, touched: string[] | null, drafts: Drafts, where: string): string[] {
    return Object.values(content.entries ?? {}).flatMap(({ name, entries }) => Object.entries(entries).filter(([id, body]) => (!touched || touched.includes(id)) && blank(body[name])).map(([id, body]) => { const title = s.title(id, body, drafts[id]?.body);
      return blank(drafts[id]?.body[name]) ? `${title} needs ${s.label(name)} before it can go out.` : `${title} needs ${s.label(name)}, which is only in the draft. Include it, or leave ${title} out of ${where}.`; }));
  }
  /** Pins what each link to something that came with the project means now, and keeps what an earlier release already pinned. */
  async function pin(value: Value, s: Structure, bodies: Body[], before: Content['links']): Promise<{ links: Content['links']; fresh: Map<string, Buffer> }> {
    const links: Content['links'] = {}, fresh = new Map<string, Buffer>();
    for (const body of bodies) for (const [fieldId, kind] of Object.entries(s.links)) {
      const id = s.kinds[kind] ? undefined : s.targets(fieldId, body[fieldId])[0]?.id; // An entry’s name is in the copy itself.
      if (!id || links[fieldId]?.[id]) continue;
      let pinned: Pinned | undefined = before[fieldId]?.[id];
      if (!pinned && kind === '_file') {
        // One that was taken out has no draft with it, so only someone who read this earlier gets here.
        const d = await json<{ label: string; type: string; size: number; file: string }>(value, `SELECT json_build_object('label', target_label(d.site, '_file', d.id), 'type', d.type, 'size', d.bytes, 'file', d.sha256) FROM documents d
          WHERE d.site = $1 AND d.id = $2 AND NOT EXISTS (SELECT FROM document_ends x WHERE x.site = d.site AND x.id = d.id)`, [site, id]);
        if (!d) throw changed(`The document in ${s.label(fieldId)} was removed. Choose another.`);
        await p.large?.open(d.file).then(f => f.close(), () => { throw changed(`The file of ${d.label} can’t be read on this server. Add the same document again, which mends it.`); });
        pinned = d;
      }
      if (!pinned) {
        const t = await json<{ label: string; src: string | null }>(value, "SELECT json_build_object('label', target_label(site, kind, id), 'src', src) FROM link_targets WHERE site = $1 AND kind = $2 AND id = $3", [site, kind, id]);
        if (!t) throw changed(`${s.label(fieldId)} names something that isn’t there.`);
        pinned = { label: t.label };
        if (t.src) { const { type, bytes } = picture(t.src), file = sha256(bytes); fresh.set(file, bytes); pinned = { ...pinned, file, type }; }
      }
      (links[fieldId] ??= {})[id] = pinned;
    }
    return { links, fresh };
  }

  interface Making { operationId: string; key: string; live: Activation; was: Manifest; bundle: Bundle; content: Content; included: Part[]; leftOut: Fixed['leftOut']; contributors: string[]; heads: { [key: string]: number | null }; note: string; restores?: NonNullable<Fixed['restores']>; brings?: Brings; removing?: string[] }
  async function keep(value: Value, s: Structure, m: Making): Promise<FreezeResult> {
    if (m.bundle.digest === m.live.bundle) throw changed('Nothing here differs from what is served now.');
    const { manifest } = m.bundle, destination = await place(value);
    const file = (pages: Manifest['pages'], path: string) => pages.find(x => x.path === path)?.file;
    const link = ({ path, label }: PageLink) => ({ path, label });
    const pages = manifest.pages.filter(x => x.file !== file(m.was.pages, x.path)).map(link), removes = m.was.pages.filter(x => !file(manifest.pages, x.path)).map(link);
    if (canonical(removes.map(r => r.path).sort()) !== canonical([...m.removing ?? []].sort())) throw new Stop({ status: 'changed', ...(removes.length ? { message: `This takes ${removes.map(r => r.path).join(' and ')} off ${destination.label}. Look again and agree to that first.`, removes } : { message: 'No page would be taken away now. Look again.' }) });
    for (const [hash, bytes] of m.bundle.files) await value("INSERT INTO releases.files VALUES ($1, decode($2, 'base64')) ON CONFLICT DO NOTHING", [hash, bytes.toString('base64')]);
    for (const { file, size } of largeOf(manifest)) await value('INSERT INTO releases.large_files VALUES ($1, $2::bigint) ON CONFLICT DO NOTHING', [file, String(size)]);
    await value('INSERT INTO releases.contents VALUES ($1, $2) ON CONFLICT DO NOTHING', [manifest.content, canonical(m.content)]);
    await value('INSERT INTO releases.bundles VALUES ($1, $2) ON CONFLICT DO NOTHING', [m.bundle.digest, canonical(manifest)]);
    const fixed: Fixed = { base: { releaseId: m.live.releaseId, generation: m.live.generation }, destination, preparedBy: who.name, preparedAt: new Date().toISOString(), note: m.note,
      included: m.included, leftOut: m.leftOut, pages, removes, design: { before: m.was.design, after: manifest.design }, ...(Object.keys(s.kinds).length ? { schemas: s.revisions([...Object.keys(m.content.linked ?? {}), ...Object.keys(m.content.parts ?? {}), ...Object.keys(entriesIn(m.content))]) } : {}), ...(m.restores ? { restores: m.restores } : {}), ...(m.brings ? { brings: m.brings } : {}) };
    const id = await value('INSERT INTO releases.candidates (site, destination, base_generation, digest, bundle, content, fixed, contributors, heads) VALUES ($1, $2, $3::bigint, $4, $5, $6, $7::jsonb, ARRAY(SELECT jsonb_array_elements_text($8::jsonb)), $9::jsonb) RETURNING id',
      [site, at, String(m.live.generation), `sha256:${sha256(canonical({ site, bundle: m.bundle.digest, fixed }))}`, m.bundle.digest, manifest.content, JSON.stringify(fixed), JSON.stringify([...new Set(m.contributors)]), JSON.stringify(m.heads)]);
    await settle(value, actor, m.operationId, m.key, id!);
    return { status: 'frozen', candidateId: id! };
  }

  // ---- Operations: each ID acts at most once ----

  const settle = (value: Value, person: string, id: string, key: string, candidate: string) => value("INSERT INTO releases.operations (site, actor, id, request, outcome, candidate) VALUES ($1, $2, $3, $4, 'applied', $5)", [site, person, id, key, candidate]);
  const prior = (value: Value, id: string) => json<{ request: string; outcome: 'applied' | 'refused'; candidate: string | null }>(value, "SELECT json_build_object('request', request, 'outcome', outcome, 'candidate', candidate) FROM releases.operations WHERE site = $1 AND actor = $2 AND id = $3", [site, actor, id]);
  /** The candidate a repeat of the same request already made or acted on. */
  async function repeated(value: Value, id: string, key: string): Promise<string | null> {
    const seen = await prior(value, id);
    if (!seen) return null;
    if (seen.outcome === 'applied' && seen.request === key) return seen.candidate;
    throw changed('That request was already settled.');
  }

  /** Starts both kinds of copy. Gives what is live, once everything about the request itself holds. */
  async function begin(value: Value, s: Structure, r: { operationId: string; expectedGeneration: number }, key: string): Promise<{ again: string } | { live: Activation; was: Manifest; content: Content }> {
    if (!await may(value, 'prepare')) throw denied();
    const again = await repeated(value, r.operationId, key);
    if (again) return { again };
    const live = await serving(value), { label: where } = await place(value);
    if (live && !await clearNow(value, s)) throw denied();
    if (!live) throw changed(`We can’t read what ${where} serves now, so nothing can be prepared.`);
    if (live.generation !== r.expectedGeneration) throw changed(`${where} now serves ${live.releaseId}. Compare again before making a copy.`);
    const was = await manifestOf(value, live.bundle);
    return { live, was, content: await contentOf(value, was.content) };
  }
  /** A design needs every field it was made for in every record, if only empty. One made under another design can lack some. */
  const whole = (s: Structure, { design: { contract: { fields } } }: Built, records: Content['records']): Content['records'] => Object.fromEntries(Object.entries(records).map(([id, body]) =>
    [id, { ...Object.fromEntries(Object.entries(fields).filter(([f, { ready }]) => !ready && !Object.hasOwn(body, f) && s.field(f)).map(([f]) => [f, null])), ...body }]));
  const partFields = (s: Structure) => Object.values(s.parts).flatMap(k => [...k.schema.fields, ...k.retired]);
  const awayOf = (s: Structure) => [...s.away.values()].flatMap(a => a.own ? a.field : []);
  const misfits = (s: Structure, { design }: Built) => mismatches(design, s.schema, [...s.retired, ...awayOf(s)], partFields(s), Object.fromEntries(Object.values(s.kinds).map(k => [k.id, k.schema.fields.filter(f => !s.closed(f.id))])));
  const usable = (s: Structure, built: Built) => { const wrong = misfits(s, built); if (wrong.length) throw changed(wrong.join(' ')); return built; };
  const designed = (id: string) => id === p.design.id ? Promise.resolve(p.design) : loadDesign(id, p.builds);

  async function freeze(r: FreezeRequest): Promise<FreezeResult> {
    if (r.destinationId !== at) return { status: 'denied' };
    const key = `freeze ${sha256(canonical(r))}`;
    return answered(run(async (value, s): Promise<FreezeResult> => {
      const start = await begin(value, s, r, key);
      if ('again' in start) return { status: 'frozen', candidateId: start.again };
      const { live, was } = start, { label: where } = await place(value);
      if (r.design !== undefined && r.design !== p.design.id) throw changed('The page design changed since you looked. Compare again.');
      const built = usable(s, await designed(r.design ?? was.design)), content = fitted(s, built, start.content);

      const drafts = await readDrafts(value, s), all = await differences(value, s, content, drafts, was.design);
      const records = built.id === was.design ? structuredClone(content.records) : whole(s, built, structuredClone(content.records)), names = { ...Object.fromEntries(Object.entries(start.content.entries ?? {}).flatMap(([, h]) => Object.entries(h.entries).map(([id, body]) => [id, { [h.name]: body[h.name] ?? null }]))), ...content.linked }, parts = structuredClone(content.parts ?? {}), next: Content = { records, links: {}, ...(content.entries ? { entries: structuredClone(content.entries) } : {}) };
      const included: Part[] = [], contributors = ownerStage ? [actor, await principal(value, actor)] : [actor], seen = new Set<string>(), wrong: string[] = [], differing = new Map(all.map(d => [`${d.recordId}.${d.fieldId}`, d]));
      // Asked for all of them at once, and used below one by one, in the order they were sent. The first line there refuses the rest.
      const real = r.changes.filter(c => { const draft = drafts[c.recordId]?.body; return draft && Object.hasOwn(draft, c.fieldId) && s.field(c.fieldId) && !s.gone(c.fieldId); });
      // This can wait for someone who is taking a grant away, so it comes first, with all that `sees` asks for at the end. The right to save is asked for after it.
      const may = await mayLink(value, real.flatMap(c => [c.value, bodyIn(content, c.recordId)?.[c.fieldId]].flatMap(v => s.targets(c.fieldId, v)))), fits = await storable(value, s, real);
      const savable = await granted(value, real.filter(c => !same(c.value, drafts[c.recordId]!.body[c.fieldId])).map(c => c.recordId), 'save');
      for (const c of r.changes) {
        const draft = drafts[c.recordId]?.body, id = `${c.recordId}.${c.fieldId}`;
        // One answer for a field out of sight and one that isn’t there.
        if (!draft || !Object.hasOwn(draft, c.fieldId) || !s.field(c.fieldId) || s.gone(c.fieldId)) throw denied();
        if (seen.has(id)) throw changed(`${s.label(c.fieldId)} is in this request twice.`);
        seen.add(id);
        if (c.away && !s.away.has(c.fieldId)) throw changed(`${s.label(c.fieldId)} was brought back meanwhile, so nothing was taken off. Look again.`);
        if (s.away.has(c.fieldId) && c.value !== null) throw changed(`${s.label(c.fieldId)} was put away, so it can only be taken off. To keep it, leave it out here, or have an owner bring it back.`);
        const known = !s.part(c.recordId) || s.counted(c.recordId, draft, bodyIn(content, c.recordId)).some(f => f.id === c.fieldId), here = known && shows(s, built, c.recordId, c.fieldId);
        if (!here) throw changed(notShown(s, c.recordId, c.fieldId) + (known && built.id !== p.design.id && shows(s, p.design, c.recordId, c.fieldId) ? ' The site’s new page design does show it, so include that too.' : ''));
        const part = s.part(c.recordId), theirs = same(c.value, draft[c.fieldId]), kind = s.links[c.fieldId], now = bodyIn(content, c.recordId)?.[c.fieldId] ?? null, before = bodyIn(start.content, c.recordId)?.[c.fieldId] ?? null, entry = s.linked(c.recordId), title = s.title(c.recordId, bodyIn(content, c.recordId), draft);
        // Sending a value the draft doesn’t have is writing one, so it takes the right to.
        if (!theirs && !savable.get(c.recordId)?.has(c.fieldId)) throw denied();
        if (!s.targets(c.fieldId, c.value).every(may)) throw denied();
        const difference = differing.get(id);
        if (difference?.corrected && c.replaces !== difference.corrected.releaseId) throw changed(`${where} was corrected in ${difference.corrected.releaseId}, after the draft’s ${s.label(c.fieldId)} was written. Choose which one goes out.`);
        const unready = unfit(s, c.fieldId, c.value) ?? (part && !blank(c.value) && !fits.get(c)!.fits ? `${s.label(c.fieldId)} can’t go out like this. Choose it again.` : null) ?? (kind && !fits.get(c)!.links ? `${s.label(c.fieldId)} can’t be stored like this. Choose it again.` : null);
        if (unready) wrong.push(`${title}: ${unready}`);
        else if (entry && !entry.gone && c.fieldId === entry.schema.titleField && blank(c.value)) wrong.push(`${title} needs ${s.label(c.fieldId)} before it can go out.`);
        if (same(now, c.value)) continue;
        // The name of one that was put away stands for all of it: it goes from the site whole.
        if (entry?.gone) { delete inside(next, entry)[c.recordId]; }
        else if (entry) { if (s.asks(built.design.contract.entries, entry.id)) (inside(next, entry)[c.recordId] ??= {})[c.fieldId] = c.value; else names[c.recordId] = { [c.fieldId]: c.value }; }
        else if (part) (parts[c.recordId] ??= {})[c.fieldId] = c.value;
        else (records[c.recordId] ??= Object.fromEntries(Object.keys(built.design.contract.fields).filter(f => [...s.schema.fields, ...s.retired, ...awayOf(s)].some(x => x.id === f)).map(f => [f, null])))[c.fieldId] = c.value;
        // Its name can stay where something still links to it. What really goes is listed below.
        if (entry?.gone) contributors.push(...(difference?.authors ?? []).map(a => a.actor));
        if (same(before, c.value) || entry?.gone) continue;
        included.push({ recordId: c.recordId, recordTitle: title, fieldId: c.fieldId, before, after: c.value, differsFromDraft: !theirs });
        // Also when the draft has moved on since: the value may still be theirs, and nobody can tell.
        contributors.push(...(difference?.authors ?? []).flatMap(a => a.sponsor ? [a.actor, a.sponsor] : [a.actor]));
      }
      const { linked: held, without } = hold(s, { ...next, linked: names });
      for (const [id, k] of Object.entries(next.entries ?? {})) if (!Object.keys(k.entries).length) delete next.entries![id];
      if (next.entries && !Object.keys(next.entries).length) delete next.entries;
      included.push(...takenOff(s, start.content, { ...next, ...(held ? { linked: held } : {}) }));
      // Also what goes of an entry only because the new design has no place for it, or with one that was put away. Whoever reviews the copy sees that too.
      for (const i of changes(s, { records, links: {}, ...(start.content.entries ? { entries: start.content.entries } : {}), ...(start.content.linked ? { linked: start.content.linked } : {}) }, { ...next, ...(held ? { linked: held } : {}) }))
        if (s.linked(i.recordId) && !included.some(x => x.recordId === i.recordId && x.fieldId === i.fieldId)) included.push({ ...i, differsFromDraft: !same(i.after, drafts[i.recordId]?.body[i.fieldId] ?? null) });
      contributors.push(...(await hadPart(value, included.map(i => ({ recordId: i.recordId, fieldId: i.fieldId, live: i.before, value: i.after })))).flat().map(a => a.actor));
      if (!await sees(value, s, included)) throw denied(); // They would make a copy they can’t open.
      for (const { recordId, fieldId, id } of without) {
        // Only something in this request can link to what isn’t served, so whoever sent it may see its name.
        const field = s.label(fieldId), title = s.title(recordId, bodyIn(next, recordId), drafts[recordId]?.body), its = s.titleField(id), name = drafts[id]?.body[its];
        if (!seen.has(`${id}.${its}`)) wrong.push(blank(name) ? `${title}: what ${field} links to has no ${s.label(its)} yet. Fill that in and include it, or leave ${field} out.` : `${title}: ${field} is ${name}, which is only in the draft. Include ${name} too, or leave ${field} out.`);
      }
      for (const i of included) if (s.linked(i.recordId) && !blank(i.after) && !held?.[i.recordId] && !Object.hasOwn(entriesIn(next), i.recordId)) wrong.push(`Nothing in this copy links to ${i.recordTitle}. Leave it out, or include what links to it.`);
      // A new design can need more of every page, not only of those with a change.
      wrong.push(...gaps(s, built, records, built.id === was.design ? [...new Set(included.map(i => i.recordId))].filter(id => !s.linked(id) && !s.part(id)) : Object.keys(records), drafts, where),
        ...await partGaps(s, built, { ...next, records, parts }, built.id === was.design ? [...new Set(included.map(i => i.recordId))] : Object.keys(parts), drafts, where), ...entryGaps(s, next, built.id === was.design ? included.map(i => i.recordId) : null, drafts, where));
      if (wrong.length) throw changed([...new Set(wrong)].join(' '));

      const { links, fresh } = await pin(value, s, [...Object.values(records), ...Object.values(parts), ...Object.values(entriesIn(next))], content.links), stored = bytesOf(value);
      Object.assign(next, { links }, held ? { linked: held } : {}, Object.keys(parts).length ? { parts } : {});
      const heads = { ...headsOf(drafts), ...await unwritten(value, s, built, live, drafts, included) };
      return keep(value, s, { operationId: r.operationId, key, live, was, content: next, bundle: await assemble(built, next, async h => fresh.get(h) ?? stored(h)), included, contributors, heads, note: r.note, removing: r.removes ?? [], leftOut: left(all, included) });
    }).catch(error => { throw error instanceof Unfit && error.cause instanceof Ended && r.changes.length > 100 ? new Unfit(`${error.message} With fewer new pages at once it may work.`) : error; }));
  }
  const left = (all: Difference[], included: Part[]): Fixed['leftOut'] => { const goes = new Set(included.map(i => `${i.recordId}.${i.fieldId}`)); return all.filter(d => !goes.has(`${d.recordId}.${d.fieldId}`))
    .map(d => ({ recordId: d.recordId, recordTitle: d.recordTitle, fieldId: d.fieldId, ...(d.changedBy ? { changedBy: d.changedBy } : {}) })); };

  /** Every switch of every stage, with where a copy was brought from. */
  const switches = async (value: Value) => await json<Switch[]>(value, `SELECT coalesce(json_agg(json_build_object('stage', a.destination, 'generation', a.generation, 'release', a.release, 'bundle', a.bundle,
      'from', CASE WHEN c.fixed ? 'brings' THEN json_build_object('stage', c.fixed #>> '{brings,from,id}', 'generation', (c.fixed #>> '{brings,from,generation}')::bigint) END) ORDER BY a.destination, a.generation), '[]')
    FROM releases.activations a LEFT JOIN releases.candidates c ON c.id = a.candidate WHERE a.site = $1`, [site]) ?? [];
  /** Copies approved in one act that both went out. Only while that is the last such act for each of them, because then both went out after it. */
  const twins = async (value: Value) => await json<[string, string][]>(value, `WITH p AS (SELECT * FROM releases.pairs WHERE site = $1)
    SELECT coalesce(json_agg(json_build_array(a.destination || ' ' || a.generation, b.destination || ' ' || b.generation) ORDER BY p.id), '[]') FROM p JOIN releases.activations a ON a.candidate = p.one JOIN releases.activations b ON b.candidate = p.two
    WHERE NOT EXISTS (SELECT FROM p later WHERE later.id > p.id AND (later.one IN (p.one, p.two) OR later.two IN (p.one, p.two)))`, [site]) ?? [];
  const history = async (value: Value) => { const all = await switches(value); return { all, line: lineage(all, await twins(value)) }; };
  /** Everyone who had a part in any copy that put a value in one of these fields, among these switches. */
  const wrote = async (value: Value, among: Switch[], included: Part[]) => await json<string[]>(value, `SELECT coalesce(json_agg(DISTINCT who), '[]') FROM releases.activations a JOIN releases.candidates c ON c.id = a.candidate, unnest(c.contributors) who
    WHERE a.site = $1 AND a.destination || ' ' || a.generation = ANY (ARRAY(SELECT jsonb_array_elements_text($2::jsonb)))
      AND EXISTS (SELECT FROM jsonb_array_elements(c.fixed -> 'included') i JOIN jsonb_array_elements($3::jsonb) w ON w ->> 0 = i ->> 'recordId' AND w ->> 1 = i ->> 'fieldId')`,
    [site, JSON.stringify(among.map(nodeOf)), JSON.stringify(included.map(i => [i.recordId, i.fieldId]))]) ?? [];
  /** For each field that a copy here ever changed, by `record.field`, the newest one up to that generation. Only of `among`, if that is given. */
  const last = async (value: Value, upTo: number, among?: { recordId: string; fieldId: string }[]) => among && !among.length ? {} : await json<{ [field: string]: Last }>(value, `SELECT coalesce(json_object_agg(k, json_build_object('releaseId', release, 'generation', generation, 'head', head)), '{}') FROM (
      SELECT DISTINCT ON (k) k, a.release, a.generation, coalesce(c.heads -> k, c.heads -> (i ->> 'recordId')) AS head FROM releases.activations a JOIN releases.candidates c ON c.id = a.candidate,
        jsonb_array_elements(c.fixed -> 'included') i, LATERAL (SELECT (i ->> 'recordId') || '.' || (i ->> 'fieldId') AS k) x
      WHERE a.site = $1 AND a.destination = $2 AND a.generation <= $3::bigint${among ? ' AND k IN (SELECT jsonb_array_elements_text($4::jsonb))' : ''} ORDER BY k, a.generation DESC) n`,
    [site, at, String(upTo), ...(among ? [JSON.stringify(among.map(x => `${x.recordId}.${x.fieldId}`))] : [])]) ?? {};
  /** Entries that were put away and that go here, though their names still show where something links to them. Their pages can be all that goes, so each has a line of its own. */
  const takenOff = (s: Structure, was: Content, next: Content): Part[] => { const there = entriesIn(next); return Object.entries(entriesIn(was)).flatMap(([recordId, body]) => { const k = s.linked(recordId), fieldId = k?.schema.titleField;
    return k?.gone && !there[recordId] && next.linked?.[recordId] ? [{ recordId, recordTitle: s.title(recordId, body), fieldId: fieldId!, before: body[fieldId!] ?? null, after: null, differsFromDraft: false, stays: true as const }] : []; }); };
  /** What changes from one content to the next, entries with only a name included. A name that goes is no longer linked to, and that is in the list already. */
  function changes(s: Structure, was: Content, next: Content): Part[] {
    const out: Part[] = [];
    for (const recordId of new Set([...Object.keys(was.records), ...Object.keys(next.records)])) for (const f of [...s.schema.fields, ...s.retired, ...awayOf(s)]) {
      const before = was.records[recordId]?.[f.id] ?? null, after = next.records[recordId]?.[f.id] ?? null;
      if (!same(before, after)) out.push({ recordId, recordTitle: s.title(recordId, was.records[recordId], next.records[recordId]), fieldId: f.id, before, after, differsFromDraft: false });
    }
    for (const recordId of new Set([...Object.keys(was.parts ?? {}), ...Object.keys(next.parts ?? {})])) for (const { id: fieldId } of partFields(s)) {
      const before = was.parts?.[recordId]?.[fieldId] ?? null, after = next.parts?.[recordId]?.[fieldId] ?? null;
      if (!same(before, after) && !(none(before) && none(after))) out.push({ recordId, recordTitle: s.title(recordId, was.parts?.[recordId], next.parts?.[recordId]), fieldId, before, after, differsFromDraft: false });
    }
    const [had, has] = [entriesIn(was), entriesIn(next)];
    for (const recordId of new Set([...Object.keys(had), ...Object.keys(has)])) for (const fieldId of new Set([...Object.keys(had[recordId] ?? {}), ...Object.keys(has[recordId] ?? {})])) {
      const before = bodyIn(was, recordId)?.[fieldId] ?? null, after = bodyIn(next, recordId)?.[fieldId] ?? null;
      if (!same(before, after)) out.push({ recordId, recordTitle: s.title(recordId, bodyIn(was, recordId), bodyIn(next, recordId)), fieldId, before, after, differsFromDraft: false });
    }
    for (const [recordId, body] of Object.entries(next.linked ?? {})) if (s.linked(recordId) && !had[recordId]) for (const [fieldId, after] of Object.entries(body)) {
      const before = was.linked?.[recordId]?.[fieldId] ?? null;
      if (!same(before, after)) out.push({ recordId, recordTitle: s.title(recordId, was.linked?.[recordId], body), fieldId, before, after, differsFromDraft: false });
    }
    return out;
  }

  /**
   * How far the draft counts as having got, for what goes without anybody having corrected it: what an owner put away, and what this design has no place for. If it is brought back, or a later
   * design asks for it again, it can go out like any change, unless what was served was newer than the draft already.
   */
  async function unwritten(value: Value, s: Structure, built: Built, live: Activation, drafts: Drafts, included: Part[]): Promise<{ [field: string]: number | null }> {
    const off = included.filter(({ recordId, fieldId, after }) => { const k = s.linked(recordId), its = k && s.asks(built.design.contract.entries, k.id); return blank(after) && (s.away.has(fieldId) || k && !(its && (fieldId === k.schema.titleField || Object.hasOwn(its, fieldId)))); });
    const had = await last(value, live.generation, off);
    return Object.fromEntries(off.map(i => { const k = `${i.recordId}.${i.fieldId}`, d = drafts[i.recordId]; return [k, k in had && !same(d?.away?.[i.fieldId] ?? d?.body[i.fieldId] ?? null, i.before) ? had[k]!.head : -1]; }));
  }

  /** An earlier release, or only its page design, as a new copy on top of what is live. No draft is read into it or changed. */
  async function restore(r: RestoreRequest): Promise<FreezeResult> {
    if (r.destinationId !== at) return { status: 'denied' };
    const key = `restore ${sha256(canonical(r))}`;
    return answered(run(async (value, s) => {
      const start = await begin(value, s, r, key);
      if ('again' in start) return { status: 'frozen', candidateId: start.again };
      const { live, was, content } = start;
      const old = await value('SELECT bundle FROM releases.activations WHERE site = $1 AND destination = $2 AND release = $3 AND generation > 0', [site, at, r.releaseId]);
      if (!old) throw changed('That release isn’t in the history of this destination.');
      const then = await manifestOf(value, old), built = usable(s, await designed(then.design));
      const next = r.part === 'all' ? await contentOf(value, then.content) : fitted(s, built, { ...content, records: whole(s, built, content.records) });
      if (r.part === 'design') { const wrong = [...gaps(s, built, content.records, Object.keys(content.records), {}, ''), ...await partGaps(s, built, content, Object.keys(content.parts ?? {}), {}, '')]; if (wrong.length) throw changed(wrong.join(' ')); }
      const bundle = r.part === 'all' ? await bundleOf(value, old) : await assemble(built, next, bytesOf(value));
      const included = [...takenOff(s, content, next), ...changes(s, content, next)], past = await history(value), its = past.all.find(x => x.stage === at && x.release === r.releaseId)!;
      if (!await sees(value, s, included)) throw denied();
      const drafts = await readDrafts(value, s);
      for (const i of included) i.differsFromDraft = !same(i.after, drafts[i.recordId]?.body[i.fieldId] ?? null);
      return keep(value, s, { operationId: r.operationId, key, live, was, content: next, bundle, included, contributors: [actor, ...(ownerStage ? [await principal(value, actor)] : []), ...await wrote(value, past.line.ancestors(nodeOf(its)), included)], heads: { ...headsOf(drafts), ...await unwritten(value, s, built, live, drafts, included) }, note: r.note, restores: { releaseId: r.releaseId, part: r.part }, removing: r.removes, leftOut: left(await differences(value, s, next, drafts, built.id), included) });
    }));
  }

  // ---- Bringing across what another stage serves ----

  interface Across { source: Activation; place: Candidate['destination']; mine: Content; live: Activation; was: Manifest; content: Content; from: Manifest; bases: (Switch | undefined)[]; line: ReturnType<typeof lineage>; merged: Merged; built: Built; included: Part[]; /** The stage would stay as it is. */ nothing: boolean; removes: PageLink[]; /** `covered`: those that a page’s template hides, and not the design. */ drops: Between['drops']; covered: Between['drops']; wrong: string[]; lines: BringLine[]; designSince?: string; heads: { [field: string]: Last } }
  /** Both sides, what they have in common and what a copy would get. Null when this person takes no part in the source, or can’t see all of either side. Nothing is read from the drafts. */
  async function across(value: Value, s: Structure, fromId: string, choices: BringRequest['choices'], design: BringRequest['design']): Promise<Across | null> {
    const there = fromId === at ? undefined : other(fromId);
    if (!there || !await involved(value) || !await there.inside(value, s) || !await clearNow(value, s)) return null;
    const [source, live] = [(await there.serving(value))!, await serving(value)], { label: where } = await place(value), origin = await there.place(value);
    if (!live) throw new Unreadable('what is served now is not known');
    const [from, was] = [await manifestOf(value, source.bundle), await manifestOf(value, live.bundle)], content = await contentOf(value, was.content);
    const { line } = await history(value), bases = line.nearest(nodeOf({ stage: fromId, generation: source.generation }), nodeOf({ stage: at, generation: live.generation }));
    const side = async (m: Manifest): Promise<Side> => ({ design: m.design, content: await contentOf(value, m.content) });
    const manifests = await Promise.all(bases.map(b => b && manifestOf(value, b.bundle)));
    const drew = new Map(await Promise.all([was, from, ...manifests.flatMap(m => m ?? [])].map(async (m): Promise<[string, Built]> => [m.design, await designed(m.design)])));
    const links: Links = { targets: (f, v) => s.targets(f, v).map(t => t.id), name: id => s.linked(id)?.schema.titleField ?? null,
      place: (design, id, f) => { const k = s.linked(id), its = k && design !== null && s.asks(drew.get(design)!.design.contract.entries, k.id); return !k || !!its && (f === null || f === k.schema.titleField || Object.hasOwn(its, f)); } };
    // The start they share was empty, and drawn with whatever each stage began with.
    const [mine, theirs] = [await side(from), { design: was.design, content }], merged = merge(await Promise.all(manifests.map(m => m ? side(m) : { design: null, content: { records: {}, links: {} } })), mine, theirs, links, choices, design);
    const built = await designed(merged.design?.take === 'source' ? from.design : was.design), next = merged.exact ? mine.content : fitted(s, built, { ...merged.content, records: whole(s, built, merged.content.records) }), unfitted = merged.content;
    merged.content = next;

    const included = [...takenOff(s, content, next), ...changes(s, content, next)], wrong = misfits(s, built), all = built.id !== was.design;
    for (const { fieldId, id } of merged.clash) wrong.push(`${(await namesOf(value, s, [{ fieldId, values: [s.links[fieldId] === 'asset' ? { asset: id } : s.links[fieldId] === '_file' ? { file: id } : id] }], next))[fieldId]?.[id] ?? s.label(fieldId)} isn’t the same on both sides. Take ${s.label(fieldId)} from one side wherever it is used.`);
    for (const { recordId, fieldId } of hold(s, next).without) wrong.push(`${s.title(recordId, bodyIn(next, recordId))}: ${s.label(fieldId)} links to something that isn’t in this copy. Take both from the same side.`);
    const touched = [...new Set(included.map(i => i.recordId))];
    if (!wrong.length) wrong.push(...gaps(s, built, next.records, all ? Object.keys(next.records) : touched.filter(id => next.records[id]), {}, where), ...await partGaps(s, built, next, all ? Object.keys(next.parts ?? {}) : touched.filter(id => next.parts?.[id]), {}, where, { from: origin.label, design: all, known: [mine.content, content] }), ...entryGaps(s, next, all ? null : touched, {}, where)); // An entry that only one side has is on the lines, so whoever can’t see its title gets none of this.
    let pages: PageLink[] = was.pages;
    if (!wrong.length) try { pages = await pagesOf(built, next); } catch { wrong.push('The page design stopped while listing its pages. Its developer has to correct that.'); }
    const twice = pages.find(({ path }, n) => pages.findIndex(x => x.path === path) !== n);
    if (twice && (next.parts || next.entries)) wrong.push(sharing(pages, twice.path));
    const removes = was.pages.filter(x => !pages.some(y => y.path === x.path)).map(({ path, label }) => ({ path, label }));
    const now = await designed(was.design), called = (d: { recordId: string; fieldId: string }) => ({ ...d, recordTitle: s.title(d.recordId, bodyIn(content, d.recordId), bodyIn(next, d.recordId)) });
    const had = (id: string, f: string) => { const v = bodyIn(content, id)?.[f]; return !blank(v) && !none(v!) && (s.part(id)?.part !== 'pages' || onPage(now, bodyIn(content, id), f)); }; // What only the source has can’t stop showing here.
    const lost = wrong.length || !all ? [] : (await vanishing(now, built, next, [...s.schema.fields, ...s.retired, ...awayOf(s), ...partFields(s)].map(f => f.id).filter(f => Object.values({ ...content.records, ...content.parts }).some(b => !blank(b[f]) && !none(b[f]!))), had)).map(called);
    // Of an entry that a design draws, the site’s code says itself what it shows. One example of each field here too.
    const those = entriesIn(next), less = wrong.length || !all ? [] : Object.entries(entriesIn(content)).flatMap(([recordId, body]) => Object.keys(body).filter(f => !blank(body[f]) && f !== s.titleField(recordId) && !blank(bodyIn(unfitted, recordId)?.[f]) && !Object.hasOwn(those[recordId] ?? {}, f)).map(fieldId => ({ fieldId, recordId })))
      .filter((d, n, them) => them.findIndex(x => x.fieldId === d.fieldId) === n).map(called);
    const hides = wrong.length ? [] : covered(now, built, content.parts, next.parts, path => pages.some(x => x.path === path)).filter(d => !lost.some(l => l.fieldId === d.fieldId && l.recordId === d.recordId)).map(called).sort((a, b) => a.recordTitle < b.recordTitle ? -1 : 1); // An ID says nothing about the order.

    /** Whether visitors will find it. The address counts by itself, because clearing it takes the page away. */
    const reaches = (recordId: string, fieldId: string) => shows(s, built, recordId, fieldId) && (s.part(recordId)?.part !== 'pages' || fieldId === PAGE.path || onPage(built, bodyIn(next, recordId), fieldId));
    const [heads, here] = [await there.last(value, source.generation), await last(value, live.generation)], after = Math.max(0, ...bases.map(b => b?.stage === at ? b.generation : 0));
    const lines = merged.lines.map(({ recordId, fieldId, has, verdict, take }): BringLine => {
      const held = (c: Content) => fieldId === null ? null : bodyIn(c, recordId)?.[fieldId] ?? null;
      // Of a whole entry, the newest change to any part of it.
      const [newest] = verdict === 'goes' ? [] : Object.entries(here).filter(([k, l]) => (fieldId === null ? k.startsWith(`${recordId}.`) : k === `${recordId}.${fieldId}`) && l.generation > after).map(([, l]) => l).sort((x, y) => y.generation - x.generation);
      return { recordId, recordTitle: s.title(recordId, bodyIn(content, recordId), bodyIn(mine.content, recordId)), fieldId, ...(has ? { has } : {}), source: held(mine.content), target: held(content), take, ...(newest ? { since: newest.releaseId } : {}), ...(take === 'source' && (fieldId === null ? has === 'source' && s.linked(recordId) && !Object.hasOwn(those, recordId) : !reaches(recordId, fieldId)) ? { unseen: true as const } : {}) };
    });
    const designSince = merged.design && merged.design.verdict !== 'goes' ? await value(`SELECT a.release FROM releases.activations a JOIN releases.candidates c ON c.id = a.candidate WHERE a.site = $1 AND a.destination = $2 AND a.generation > $3::bigint
      AND c.fixed #>> '{design,before}' <> c.fixed #>> '{design,after}' ORDER BY a.generation DESC LIMIT 1`, [site, at, String(after)]) : undefined;
    // Every value on the lines, also the ones that stay behind.
    if (!await sees(value, s, [...included, ...parts(lines, mine.content, content)])) return null;
    return { source, place: origin, mine: mine.content, live, was, content, from, bases, line, merged, built, included, nothing: !all && canonical(content) === canonical(next), removes, drops: [...lost, ...less, ...hides], covered: hides, wrong, lines, ...(designSince ? { designSince } : {}), heads };
  }
  /** Each value on these lines, with a whole entry’s one by one. */
  const parts = (lines: BringLine[], source: Content, target: Content): Part[] => lines.flatMap(({ recordId, recordTitle, fieldId, has, source: before, target: after }) => fieldId !== null ? [{ recordId, recordTitle, fieldId, before, after, differsFromDraft: false }]
    : Object.entries(bodyIn(has === 'source' ? source : target, recordId)!).map(([f, v]) => ({ recordId, recordTitle, fieldId: f, before: null, after: v, differsFromDraft: false })));
  const named = (bases: (Switch | undefined)[]) => bases.flatMap(b => b?.release ?? []);
  /** Which release a third stage had is that stage’s to tell. The letter it begins with says which stage. */
  const known = async (value: Value, s: Structure, base: (string | null)[], ...ours: string[]) => {
    const out: (string | null)[] = [];
    for (const name of base) {
      const stage = all.find(q => letterOf(q.destination) === name?.split('-')[0])?.destination;
      out.push(stage !== undefined && (ours.includes(stage) || await other(stage)?.inside(value, s)) ? name : null);
    }
    return out;
  };

  async function between({ from, to, choices = [], design }: { from: string; to: string; choices?: BringRequest['choices']; design?: BringRequest['design'] }): Promise<Between | null> {
    if (to !== at) return null;
    return run(async (value, s) => {
      const a = await across(value, s, from, choices, design);
      if (!a) return null;
      const { merged, built } = a, lines = told(s, a.lines), of = (verdict: string) => lines.filter((_, n) => merged.lines[n]!.verdict === verdict), values = parts(a.lines, a.mine, a.content);
      return {
        from: { ...a.place, releaseId: a.source.releaseId, generation: a.source.generation }, to: { ...await place(value), releaseId: a.live.releaseId, generation: a.live.generation }, base: await known(value, s, named(a.bases), at, from),
        goes: of('goes'), kept: of('kept'), choose: of('choose'), ...(merged.design ? { design: { source: a.from.design, target: a.was.design, ...merged.design, ...(a.designSince ? { since: a.designSince } : {}) } } : {}),
        exact: merged.exact, nothing: a.nothing, drops: a.drops, removes: a.removes, wrong: [...new Set(a.wrong)],
        fields: fieldsOf(s, [...values, ...a.drops]), names: await namesOf(value, s, values.map(x => ({ fieldId: x.fieldId, values: [x.before, x.after] })), a.merged.content, a.content, a.mine),
      };
    }, false, from);
  }

  /** A copy for this stage out of what another one serves, and what this one keeps. Approved and published like any other. */
  async function bring(r: BringRequest): Promise<FreezeResult> {
    if (r.to !== at) return { status: 'denied' };
    const key = `bring ${sha256(canonical(r))}`;
    return answered(run(async (value, s) => {
      const start = await begin(value, s, r, key);
      if ('again' in start) return { status: 'frozen', candidateId: start.again };
      const a = await across(value, s, r.from, r.choices, r.design);
      if (!a) throw denied();
      const { merged, built, included, source, place: from } = a, { label: where } = await place(value);
      if (source.releaseId !== r.releaseId) throw changed(`${from.label} now serves ${source.releaseId}. Look again before bringing it.`);
      if (merged.strange.length || r.design && !merged.design) throw changed('Something you chose doesn’t differ any more. Look again.');
      const open = a.lines.filter(l => l.take === null);
      if (open.length || merged.design && !merged.design.take) throw changed(`${from.label} and ${where} both changed ${[...open.map(l => l.fieldId === null ? l.recordTitle : `${s.label(l.fieldId)} in ${l.recordTitle}`), ...(merged.design && !merged.design.take ? ['the page design'] : [])].join(' and ')}. Choose which one goes out.`);
      if (a.wrong.length) throw changed([...new Set(a.wrong)].join(' '));
      if (a.nothing) throw changed(`${where} would stay as it is. Nothing here differs from what it serves.`);
      const drops = [...new Set(a.drops.map(d => d.fieldId))].sort(), gone = a.drops.filter(d => !a.covered.includes(d));
      if (canonical(drops) !== canonical([...new Set(r.drops)].sort())) throw changed(drops.length ? [...(gone.length ? [`The page design this brings has no place for ${gone.map(d => s.label(d.fieldId)).join(' and ')}, which ${where} shows now.`] : []),
        ...(a.covered.length ? [`${where} shows ${a.covered.map(d => `${s.label(d.fieldId)} in ${d.recordTitle}`).join(' and ')} now, and with this copy it wouldn’t.`] : []), 'Look again and agree to that first.'].join(' ') : 'No field would stop showing now. Look again.');

      usable(s, built);
      const bundle = merged.exact ? await bundleOf(value, source.bundle) : await assemble(built, merged.content, bytesOf(value)), drafts = await readDrafts(value, s);
      for (const i of included) i.differsFromDraft = !same(i.after, drafts[i.recordId]?.body[i.fieldId] ?? null);
      // How far the draft had got when the source got each of these, because someone may have gone on since.
      const heads = { ...headsOf(drafts), ...Object.fromEntries(included.flatMap(({ recordId, fieldId }) => { const k = `${recordId}.${fieldId}`, head = a.heads[k]?.head; return typeof head === 'number' ? [[k, head]] : []; })), ...await unwritten(value, s, built, a.live, drafts, included) };
      return keep(value, s, { operationId: r.operationId, key, live: a.live, was: a.was, content: merged.content, bundle, included, heads, note: r.note, removing: r.removes,
        contributors: [actor, ...await wrote(value, a.line.ancestors(nodeOf({ stage: r.from, generation: source.generation })), included)], leftOut: left(await differences(value, s, merged.content, drafts, built.id), included),
        brings: { from: { ...from, releaseId: source.releaseId, generation: source.generation }, base: named(a.bases), exact: merged.exact, kept: a.lines.filter(l => l.take === 'target'), drops } });
    }, true, r.from));
  }

  // ---- Reading, approving and publishing a copy ----

  const row = (value: Value, id: string) => json<Row>(value, `SELECT json_build_object('id', id, 'digest', digest, 'bundle', bundle, 'content', content, 'baseGeneration', base_generation, 'fixed', fixed, 'contributors', contributors)
    FROM releases.candidates WHERE id = $1 AND site = $2 AND destination = $3`, [id, site, at]);
  /** The approval that counts now, or why the last one doesn’t. */
  async function approval(value: Value, s: Structure, c: Row, found?: Found): Promise<{ given: { id: string; by: string; at: string; actor: string } | null; ended?: string }> {
    const last = await json<{ id: string; by: string; at: string; actor: string; policy: number; digest: string }>(value, `SELECT json_build_object('id', id::text, 'by', name, 'at', at, 'actor', actor, 'policy', policy, 'digest', digest)
      FROM releases.approvals WHERE candidate = $1 ORDER BY id DESC LIMIT 1`, [c.id]);
    if (!last || last.digest !== c.digest) return { given: null };
    if (last.policy !== (await policy(value)).version) return { given: null, ended: 'The review rules changed after this was approved.' };
    // A right given back doesn’t bring back what ended with it.
    const over = await value('SELECT EXISTS (SELECT FROM releases.ended WHERE site = $1 AND destination = $2 AND actor = $3 AND at > (SELECT at FROM releases.approvals WHERE id = $4::bigint))', [site, at, await principal(value, last.actor), last.id]) === 't';
    if (over || await mayApprove(value, c, last.actor) !== true || !await seesCopy(value, s, c, last.actor, found)) return { given: null, ended: 'The person who approved this may no longer approve it.' };
    return { given: last };
  }
  async function activated(value: Value, c: Row): Promise<Shown | null> {
    return await json<Shown>(value, `SELECT json_build_object('operationId', operation, 'releaseId', release, 'generation', generation, 'by', name, 'at', at,
      'check', json_strip_nulls(json_build_object('state', check_state, 'at', check_at, 'pages', check_pages))) FROM releases.activations WHERE candidate = $1 AND site = $2 AND destination = $3`, [c.id, site, at]) ?? null;
  }
  /** The release this copy starts from. For every copy that can still go out, that is what is served now. */
  const under = async (value: Value, c: Row) => manifestOf(value, (await value('SELECT bundle FROM releases.activations WHERE site = $1 AND destination = $2 AND generation = $3::bigint', [site, at, String(c.baseGeneration)]))!);
  /** What is wrong with its pages. Only what this person may see: whoever opens a copy sees both sides of all that it changes. */
  async function findings(value: Value, c: Row): Promise<Finding[]> {
    const [next, was] = [await manifestOf(value, c.bundle), await under(value, c)], { access, search } = await terms(value);
    const said = await readAll([...next.pages, ...was.pages].map(x => x.file), async hashes => (await json<{ [hash: string]: string }>(value, "SELECT json_object_agg(hash, encode(bytes, 'base64')) FROM releases.files WHERE hash IN (SELECT jsonb_array_elements_text($1::jsonb))", [JSON.stringify(hashes)])) ?? {});
    return compare(next, was, said, { listed: search && access === 'open', site: c.fixed.destination.url, first: Number(c.baseGeneration) === 0 });
  }
  const reports = async (value: Value, c: Row): Promise<Report[]> => { const { needs } = await terms(value); return needs ? reportsOn(value, site, c, needs, (await policy(value)).version) : []; };
  /** What stops this copy although nothing about it changed: the site’s fields no longer fit its page design, something is wrong with its pages, a report on it is missing or bad, or its pages have to be seen on another stage first. */
  async function blockers(value: Value, s: Structure, c: Row, wrong?: Finding[], said?: Report[]): Promise<Blocker[]> {
    const first = await unseen(value, s, c), plain = { recordId: '', fieldId: '' };
    return [...misfits(s, await designed(c.fixed.design.after)).map((message, i) => ({ id: `design-${i}`, ...plain, message })),
      ...(wrong ?? await findings(value, c)).filter(f => f.stops).map(({ message }, i) => ({ id: `finding-${i}`, ...plain, message })),
      ...(said ?? await reports(value, c)).filter(r => r.state !== 'passed').map(({ check, message }) => ({ id: `report-${check}`, ...plain, message })), ...(first ? [{ id: 'after', ...plain, message: first }] : [])];
  }
  /** Why the stage that comes before this one doesn’t let it through: it has to serve this very bundle now, and to have been checked. */
  async function unseen(value: Value, s: Structure, c: Row): Promise<string | null> {
    const { after } = await terms(value);
    if (!after) return null;
    const there = other(after), live = await there?.serving(value);
    const checked = live?.bundle === c.bundle ? await value('SELECT check_state FROM releases.activations WHERE site = $1 AND destination = $2 AND generation = $3::bigint', [site, after, String(live.generation)]) : undefined;
    if (checked === 'matched') return null;
    const { label: here } = c.fixed.destination;
    // Someone with no part there hears that there is something before this, and not what.
    if (!there || !await there.inside(value, s)) return `These pages have to be seen somewhere else before they can go to ${here}.`;
    const { label } = await there.place(value);
    return live?.bundle === c.bundle ? `${label} has these pages, but nobody has checked them there. Check them first.` : `${label} has to serve exactly these pages, checked, before they can go to ${here}. Bring them there first.`;
  }

  /** What a copy says of the stage it came from, for someone who takes part there and may see all it serves now, and every value that was left behind then. What stops showing here is for everyone. */
  async function broughtTo(value: Value, s: Structure, brings: Brings): Promise<NonNullable<Candidate['brings']>> {
    const { from, kept, base, drops } = brings, there = other(from.id), less = { elsewhere: true as const, drops };
    if (!there || !await there.inside(value, s)) return less;
    const then = (await switches(value)).find(x => x.stage === from.id && x.generation === from.generation)!, content = await contentOf(value, (await manifestOf(value, then.bundle)).content);
    if (!await sees(value, s, kept.flatMap(l => l.has === 'target' ? [] : parts([l], content, content)))) return less;
    return { ...brings, kept: told(s, kept), base: await known(value, s, base, at, from.id) };
  }
  const keptOf = (brings: Candidate['brings']) => brings && 'kept' in brings ? brings.kept.flatMap(l => l.fieldId === null ? [] : [{ fieldId: l.fieldId, values: [l.source, l.target] }]) : [];

  async function candidate(id: string): Promise<{ status: 'ok'; candidate: Candidate } | { status: 'missing' } | { status: 'denied' }> {
    return run(async (value, s) => {
      const c = await row(value, id), found = nothingYet();
      // One answer for a copy out of sight and one that isn’t there. The numbers would otherwise tell how many there are.
      if (!c || !await opens(value, s, c, found)) return { status: 'denied' };
      const fields = await granted(value, c.fixed.leftOut.map(l => l.recordId), 'read'), leftOut: Candidate['leftOut'] = [], going = await contentOf(value, c.content);
      // The title was the preparer’s to see. For anyone who can’t read it in the draft, only what the copy shows.
      for (const l of c.fixed.leftOut) { const mine = fields.get(l.recordId)!; if (mine.has(l.fieldId)) leftOut.push(mine.has(s.titleField(l.recordId)) || l.recordId === DETAILS || l.recordId === DESIGN ? l : { ...l, recordTitle: s.title(l.recordId, bodyIn(going, l.recordId)) }); }
      const { given, ended } = await approval(value, s, c, found), live = await serving(value), wrong = await findings(value, c), said = await reports(value, c), stopped = await blockers(value, s, c, wrong, said), mine = await mayApprove(value, c), { schemas: _, brings, ...fixed } = c.fixed;
      const shownBrings = brings && await broughtTo(value, s, brings);
      // What a link named before is as the release beneath it has it, not as the draft does now.
      const base = await contentOf(value, (await under(value, c)).content);
      let together: Candidate['together'];
      if (!given && mine === true && !stopped.length && live?.generation === c.baseGeneration) for (const { destination } of all) if (!together && await paired(value, destination)) together = await other(destination)!.alike(value, s, c.bundle) ?? undefined;
      return { status: 'ok', candidate: { ...fixed, ...(shownBrings ? { brings: shownBrings } : {}), fields: fieldsOf(s, [...fixed.included, ...leftOut, ...keptOf(shownBrings), ...[...shownBrings?.drops ?? [], ...together?.drops ?? []].map(fieldId => ({ fieldId }))]), names: await namesOf(value, s, [...c.fixed.included.map(i => ({ fieldId: i.fieldId, values: [i.after, i.before] })), ...keptOf(shownBrings)], going, base), id: c.id, digest: c.digest, included: told(s, fixed.included), leftOut: told(s, leftOut), policyVersion: `p${(await policy(value)).version}`,
        approval: given && { by: given.by, at: given.at }, ...(ended ? { approvalEnded: ended } : {}), blockers: stopped, findings: wrong, ...(said.length ? { reports: said } : {}), activation: await activated(value, c),
        serving: live && { releaseId: live.releaseId, generation: live.generation }, may: { approve: mine, publish: await may(value, 'publish') || 'A publisher needs to do this.' }, ...(together ? { together } : {}) } };
    }, false);
  }

  /** Why a stage that should be private can’t be trusted to be, or null. Asked from outside as a stranger. One that doesn’t answer, or has trouble of its own, shows nobody anything. */
  async function ajar(value: Value): Promise<string | null> {
    if ((await terms(value)).access === 'open') return null;
    const { url, label } = await place(value);
    if (p.folder && (await readStage(p.folder).catch(unreadable))?.access !== 'private') return `Nobody can tell who may look at ${label}. Nothing was published. Ask whoever runs Wiblet to restart it.`;
    const got = await visit(url, '/', undefined, p.reach).catch(() => null);
    return !got || got.status === 401 || got.status >= 500 ? null
      : got.status === 403 ? `What answers at ${label}’s address was started for another one. Nothing was published. Ask whoever runs Wiblet to start ${label} again with the same port.`
      : `${label} is meant to be private, but it shows its pages to anyone. Nothing was published. Ask whoever runs Wiblet to restart ${label}.`;
  }

  /** What both acts ask, in the stage’s turn: whether this is still the copy they saw, on top of what is live, by the same rules. Null for a repeat of a request that was applied. */
  async function asked(value: Value, s: Structure, what: 'approve' | 'publish', i: Intent, key: string) {
    const c = await row(value, i.candidateId), found = nothingYet();
    if (!c || !await may(value, what) || !await opens(value, s, c, found)) throw denied();
    if (await repeated(value, i.operationId, key)) return null;
    const live = await serving(value), rules = await policy(value), { label: where } = c.fixed.destination;
    if (!live) throw changed(`We can’t read what ${where} serves now, so nothing was done.`);
    if (i.digest !== c.digest || i.expectedGeneration !== c.baseGeneration) throw changed('This isn’t the copy you reviewed.');
    if (i.policyVersion !== `p${rules.version}`) throw changed('The review rules changed. Look again before going on.');
    if (canonical(await place(value)) !== canonical(c.fixed.destination)) throw changed(`${where} has another address since this copy was made. Make a new one.`);
    if (live.generation !== c.baseGeneration) throw changed(`${where} has moved on to ${live.releaseId}.`);
    const blocked = await blockers(value, s, c);
    if (blocked.length) throw changed(blocked.map(b => b.message).join(' '));
    return { c, rules, given: (await approval(value, s, c, found)).given };
  }
  async function sign(value: Value, s: Structure, i: Intent, key: string): Promise<Row | null> {
    const now = await asked(value, s, 'approve', i, key);
    if (!now) return null;
    const { c, rules, given } = now;
    if (given) throw changed('This is already approved.');
    if (await mayApprove(value, c) !== true) throw denied();
    await value('INSERT INTO releases.approvals (candidate, digest, policy, actor, name) VALUES ($1, $2, $3::bigint, $4, $5)', [c.id, c.digest, String(rules.version), actor, who.name]);
    await settle(value, actor, i.operationId, key, c.id);
    return c;
  }
  /** Whether copies for these two stages may be approved in one act: only for one stage and the one before it, unless the later one says otherwise or has to wait for the earlier. */
  async function paired(value: Value, stage: string): Promise<boolean> {
    const later = [at, stage].find(x => WITH[x] !== undefined && WITH[x] === (x === at ? stage : at));
    if (!later || !other(stage)) return false;
    const { together, after } = await termsFor(value, later);
    return together !== false && !after;
  }
  /** One copy, or two with the very same pages, each for its own stage. Both are approved, or neither. */
  async function approve({ also, ...i }: ApproveRequest): Promise<ActResult> {
    if (i.destinationId !== at) return { status: 'denied' };
    return answered(run(async (value, s) => {
      if (!also) { await sign(value, s, i, intentKey('approve', i)); return { status: 'applied' }; }
      const there = other(also.destinationId);
      if (!there) throw denied();
      const key = canonical(['approve both', ...[i, also].map(x => intentKey('approve', x)).sort()]), one = await sign(value, s, i, key), two = await there.sign(value, s, also, key);
      if (!one && !two) return { status: 'applied' };
      if (!one || !two) throw changed('That request was already settled.');
      if (!await paired(value, also.destinationId)) throw changed(`${one.fixed.destination.label} and ${two.fixed.destination.label} are approved one at a time.`);
      if (one.bundle !== two.bundle) throw changed(`${one.fixed.destination.label} and ${two.fixed.destination.label} would get different pages. Approve each by itself.`);
      await value('INSERT INTO releases.pairs (site, one, two) VALUES ($1, $2, $3)', [site, one.id, two.id]);
      return { status: 'applied' };
    }, true, also?.destinationId), i.operationId);
  }
  async function alike(value: Value, s: Structure, bundle: string): Promise<Candidate['together'] | null> {
    const live = await serving(value);
    if (!live || !await may(value, 'approve')) return null;
    const id = await value(`SELECT id FROM releases.candidates c WHERE site = $1 AND destination = $2 AND base_generation = $3::bigint AND bundle = $4
      AND NOT EXISTS (SELECT FROM releases.activations a WHERE a.candidate = c.id) ORDER BY n DESC LIMIT 1`, [site, at, String(live.generation), bundle]), c = id ? await row(value, id) : undefined, found = nothingYet();
    if (!c || !await opens(value, s, c, found) || await mayApprove(value, c) !== true || canonical(await place(value)) !== canonical(c.fixed.destination) || (await approval(value, s, c, found)).given || (await blockers(value, s, c)).length) return null;
    return { id: c.id, digest: c.digest, destination: c.fixed.destination, base: c.fixed.base, policyVersion: `p${(await policy(value)).version}`, changes: c.fixed.included.length, note: c.fixed.note, ...(c.fixed.design.before === c.fixed.design.after ? {} : { design: c.fixed.design }), ...(c.fixed.restores ? { restores: c.fixed.restores } : {}), ...(c.fixed.removes?.length ? { removes: c.fixed.removes } : {}), ...(c.fixed.brings?.drops.length ? { drops: c.fixed.brings.drops } : {}) };
  }

  /** Puts the documents of a copy where the site can send them. It can take minutes, so nobody’s turn is held meanwhile, and nothing refers to them until the switch. */
  async function brought(candidateId: string, needs?: 'publish'): Promise<void> {
    const manifest = await run(async (value, s) => { const c = await row(value, candidateId); return c && (!needs || await may(value, needs)) && await opens(value, s, c) ? manifestOf(value, c.bundle) : null; }, false);
    if (!manifest || !largeOf(manifest).length) return;
    await p.delivery.prepare({ manifest, ...(p.large ? { large: p.large } : {}) }).catch((error: NodeJS.ErrnoException) => {
      console.error(`The documents of a copy can’t be put in place: ${error.code ?? error.name}`);
      throw changed(error.code === 'ENOSPC' ? 'The disk of the server is full, so its documents can’t go out. Nothing was changed.' : 'A document in this copy can’t be read on the server. Whoever looks after it can find out which with the documents command. Nothing was changed.');
    });
  }

  async function activate(i: Intent): Promise<ActResult> {
    if (i.destinationId !== at) return { status: 'denied' };
    const key = intentKey('publish', i);
    return answered(brought(i.candidateId, 'publish').then(() => run(async (value, s) => {
      const now = await asked(value, s, 'publish', i, key);
      if (!now) return { status: 'applied' };
      const { c, given } = now;
      if (!given) throw changed('This needs approval first.');
      const open = await ajar(value);
      if (open) throw changed(open);
      const bundle = await bundleOf(value, c.bundle);
      const switched = await p.delivery.activate(bundle, { expected: c.baseGeneration, bundle: c.bundle, operationId: i.operationId, actor, by: who.name, at: new Date().toISOString(),
        approved: { candidateId: c.id, digest: c.digest, approval: given.id, policy: i.policyVersion } }, async () => {
        // Only a rename comes after this. It also proves that this transaction, and with it our turn, is still ours.
        const last = nothingYet();
        if (!await may(value, 'publish') || !await seesCopy(value, s, c, actor, last) || !(await approval(value, s, c, last)).given) throw denied();
        const late = await unseen(value, s, c) ?? (await reports(value, c)).find(r => r.state !== 'passed')?.message;
        if (late) throw changed(late);
      });
      await record(value, switched);
      return { status: 'applied' };
    })), i.operationId);
  }

  return {
    freeze, restore, candidate, between, bring,
    /** For a stage that brings something from this one. */
    neighbour: { reconcile, serving, place, last, sign, alike, inside: async (value: Value, s: Structure) => await involved(value) && !!await serving(value) && await clearNow(value, s) } satisfies Neighbour,
    approve, activate,

    async compare({ destinationId }: { recordId?: string; destinationId: string }): Promise<Comparison | null> {
      if (destinationId !== at) return null;
      return run(async (value, s) => {
        if (!await involved(value)) return null;
        const live = await serving(value);
        if (!live) throw new Unreadable('what is served now is not known');
        const was = await manifestOf(value, live.bundle), content = await contentOf(value, was.content);
        if (!await clear(value, s, live.bundle)) return null;
        const drafts = await readDrafts(value, s);
        const found = (await owned(value, await differences(value, s, content, drafts, was.design))).map(({ authors: _, ...d }) => d);
        const records: Comparison['records'] = Object.fromEntries(found.map(d => [d.recordId, {}]));
        for (const x of await visible(value, s, Object.keys(records).flatMap(recordId => { const had = bodyIn(content, recordId); return s.counted(recordId, drafts[recordId]?.body, had).map(f => ({ recordId, fieldId: f.id, value: had?.[f.id] ?? null })); }))) records[x.recordId]![x.fieldId] = x.value;
        // Neither the design served now nor the site’s newest one has a place for these.
        const designs = [await designed(was.design), p.design], unused = found.filter(d => !designs.some(b => shows(s, b, d.recordId, d.fieldId)));
        return { destination: await place(value), serving: { releaseId: live.releaseId, generation: live.generation }, differences: told(s, found), records, fields: fieldsOf(s, found),
          blockers: unused.map(({ recordId, fieldId }) => ({ id: `unused-${recordId}.${fieldId}`, recordId, fieldId, message: notShown(s, recordId, fieldId) })), names: await namesOf(value, s, found.map(d => ({ fieldId: d.fieldId, values: [d.live, d.draft] })), content),
          ...(was.design === p.design.id ? {} : { design: { live: was.design, next: p.design.id } }), ...(await alone(value) ? { alone: true as const } : {}) };
      }, false);
    },

    /** Asks the destination itself for every page, as a visitor would. It never switches anything. */
    async check({ candidateId, generation }: { candidateId: string; generation: number }): Promise<void> {
      const now = async (value: Value) => { const live = await serving(value); return live?.generation === generation && live.approved?.candidateId === candidateId ? live : null; };
      const asked = await run(async (value, s) => {
        const c = await row(value, candidateId);
        if (!c || !await opens(value, s, c) || !await now(value)) return null;
        return { ...await bundleOf(value, c.bundle), removes: c.fixed.removes, url: (await place(value)).url, ...await terms(value).then(async ({ access, fronts }) => access === 'private' ? { fronts: [], stage: p.folder ? await readStage(p.folder) : null } : { fronts: fronts ?? [], stage: null }) };
      }, false);
      if (!asked) return;
      const wants = [...asked.manifest.pages.map(x => ({ path: x.path, status: 200, file: x.file })), ...asked.removes.map(x => ({ path: x.path, status: 404, file: asked.manifest.missing })), ...asked.manifest.media.map(x => ({ path: x.path, status: 200, file: x.file, ...(x.size === undefined ? {} : { size: x.size }) }))];
      const cookie = asked.stage ? `${asked.stage.cookie}=${visitTo(asked.stage, generation)}` : undefined;
      const all = (await Promise.all([undefined, ...asked.fronts].map(async front => (await look(wants, (path, size) => front === undefined ? visit(asked.url, path, size, p.reach, cookie) : visit(front, path, size))).map(x => ({ ...x, front }))))).flat();
      // What each release that was named had, read before the turn is taken, because that can be a lot.
      const had = await run(async value => {
        const found = new Map<string, Manifest>();
        for (const release of new Set(all.flatMap(x => x.matched ? [] : x.got?.release ?? []))) {
          const bundle = await value('SELECT bundle FROM releases.activations WHERE site = $1 AND destination = $2 AND release = $3 AND generation <> $4::bigint', [site, at, release, String(generation)]);
          if (bundle) found.set(release, await manifestOf(value, bundle));
        }
        return found;
      }, false);
      const files = new Map([...had].map(([release, m]) => [release, new Map([...m.pages, ...m.media].map(x => [x.path, x.file]))]));
      const pages = all.map(({ path, matched, got, front }): PageCheck => {
        // A name alone proves nothing: it is an earlier release only if this is exactly what that one had there.
        const release = got?.release, had_ = release && files.get(release), file = had_ && had_.get(path);
        const older = !matched && got && had_ && got.status === (file ? 200 : 404) && got.hash === (file ?? had.get(release)!.missing);
        return { path, result: matched ? 'matched' : !got || got.status >= 500 ? 'unreachable' : older ? 'earlier' : 'different', ...(older ? { release } : {}), ...(front === undefined ? {} : { front }) };
      });
      await run(async value => {
        // If it moved on meanwhile, this says nothing about either release.
        if (await now(value)) await value('UPDATE releases.activations SET check_state = $4, check_at = clock_timestamp(), check_pages = $5::jsonb WHERE site = $1 AND destination = $2 AND generation = $3::bigint',
          [site, at, String(generation), pages.every(x => x.result === 'matched') ? 'matched' : 'failed', JSON.stringify(pages)]);
      });
    },

    // Discovery is a read. Never run reconciliation or inspect candidate contents here.
    async commandAccess(value: Value) {
      if (at !== 'test' || !p.folder) return null;
      // As long as any release screen waits, so a publish under way never keeps this person’s session for longer.
      await value("SELECT set_config('lock_timeout', '3s', true), set_config('wiblet.terms', 'access search after together needs fronts', true)", []);
      if (await value('SELECT id FROM releases.destinations WHERE site=$1 AND id=$2 FOR SHARE', [site, at]) !== at) return null;
      const rights = [];
      for (const part of ['prepare', 'approve', 'publish'] as const) if (await may(value, part)) rights.push(part);
      if (!rights.length || await busy()) return null;
      const live = await serving(value);
      if (!live?.approved || live.generation < 1 || await recorded(value) !== live.generation) return null;
      if (await value(`SELECT a.release FROM releases.activations a
        JOIN releases.candidates c ON c.id=a.candidate AND c.site=a.site AND c.destination=a.destination
          AND c.bundle=a.bundle AND c.base_generation=a.generation-1
        JOIN releases.approvals r ON r.candidate=c.id AND r.digest=c.digest
        WHERE a.site=$1 AND a.destination=$2 AND a.generation=$3::bigint AND a.bundle=$4 AND a.candidate=$5
          AND a.operation=$6 AND c.digest=$7 AND r.id=$8::bigint AND ('p'||r.policy::text)=$9
          AND a.actor=$10 AND a.at=$11::timestamptz`, [site, at, String(live.generation), live.bundle,
          live.approved.candidateId, live.operationId, live.approved.digest, live.approved.approval,
          live.approved.policy, live.actor, live.at]) !== live.releaseId) return null;
      const stage = await readStage(p.folder), configured = await terms(value);
      if (!stage || stage.id !== at || stage.access !== configured.access || stage.search !== configured.search) return null;
      if (configured.access !== 'open' && !await clearNow(value,
        await structureOf(value, site, p.schema, p.design.design.contract.entries))) return null;
      const grants = await value(`SELECT json_agg(json_build_array(action,xmin::text) ORDER BY action)
        FROM releases.grants WHERE site=$1 AND destination=$2 AND actor=$3`, [site, at, await principal(value, actor)]);
      if (!grants) return null;
      return { rights, activation: sha256(canonical(live)), epoch: sha256(canonical([grants, rights, await policy(value)])) };
    },
    /** Where this person can take part in publishing, and how. */
    async destinations(): Promise<(Candidate['destination'] & { may: ('prepare' | 'approve' | 'publish')[]; alone?: true; private?: boolean })[]> {
      return run(async (value, s) => {
        const mine: ('prepare' | 'approve' | 'publish')[] = [], set = await json<Terms>(value, TERMS, [site, at]);
        for (const a of ['prepare', 'approve', 'publish'] as const) if (await may(value, a)) mine.push(a);
        // One that can’t be read is listed for whoever has a part in it. They are told so when they ask for more.
        return mine.length && (!await serving(value) || await clearNow(value, s)) ? [{ ...await place(value), may: mine, ...(await alone(value) ? { alone: true as const } : {}), ...(set ? { private: set.access === 'private' } : {}) }] : [];
      }, false);
    },
    /** One page of a copy or of the release it was built on: the stored public bytes, with pictures put inside, because the preview may not fetch. */
    async page(candidateId: string, side: 'before' | 'after', path: string): Promise<string | null> {
      return run(async (value, s) => {
        const c = await row(value, candidateId);
        if (!c || !await opens(value, s, c)) return null;
        const bundle = side === 'after' ? c.bundle : await value('SELECT bundle FROM releases.activations WHERE site = $1 AND destination = $2 AND generation = $3::bigint', [site, at, String(c.baseGeneration)]);
        return bundle ? shown(await bundleOf(value, bundle), path) : null;
      }, false);
    },
    /** What visitors get at one address now. */
    async servedPage(path: string): Promise<string | null> {
      return run(async (value, s) => { const live = await clearNow(value, s) ? await serving(value) : null; return live && shown(await bundleOf(value, live.bundle), path); }, false);
    },
    /** What each destination has for one entry, for the fields this person may read. */
    async served(recordId: string): Promise<Served[]> {
      return run(async (value, s) => {
        const live = await serving(value);
        // Someone without a part in a private stage isn’t told that it can’t be read either.
        if ((await terms(value)).access !== 'open' && !await involved(value) || live && !await clearNow(value, s)) return [];
        if (!live) throw new Unreadable('what is served now is not known');
        const record = bodyIn(await contentOf(value, (await manifestOf(value, live.bundle)).content), recordId), body: Body = {}, away: string[] = [];
        // A field added since that release is empty in it. Without it here, the draft would seem to differ. One the project no longer has is left out: nobody can see or send it. One that an owner put away is only named, because the draft still has what was in it.
        // A page is asked for as its draft has it now: with the fields that its template there shows.
        const draft = record && s.part(recordId) ? await json<Body>(value, 'SELECT body FROM load_draft($1, $2, $3)', [site, recordId, actor]) : undefined;
        if (record) for (const x of await visible(value, s, [...new Set([...s.counted(recordId, draft, record).map(x => x.id), ...Object.keys(record)])].filter(f => !s.gone(f)).map(fieldId => ({ recordId, fieldId, value: record[fieldId] ?? null })))) if (!s.away.has(x.fieldId)) body[x.fieldId] = x.value; else if (!blank(x.value)) away.push(x.fieldId);
        if (!Object.keys(body).length) return [];
        const state = await value('SELECT check_state FROM releases.activations WHERE site = $1 AND destination = $2 AND generation = $3::bigint', [site, at, String(live.generation)]);
        return [{ destination: await place(value), releaseId: live.releaseId, activatedAt: live.at, check: state === 'matched' || state === 'failed' ? state : 'unknown', body, ...(away.length ? { away } : {}) }];
      }, false);
    },
    /** What visitors have of one field, or of a whole collection through the fields that link to it, for an owner who may put it away or did. Null for anyone else. A stage that can’t be read, or that they can’t see all of, only says so. */
    async still({ collection, field }: { collection: string; field?: string | undefined }): Promise<StillServed | null> {
      return run(async (value, s) => {
        if (await value('SELECT releases.owns($1, $2)', [site, actor]) !== 't') return null;
        const destination = await place(value), live = await serving(value);
        if (!live || !await clearNow(value, s)) return { destination, count: null, titles: [] };
        const m = await manifestOf(value, live.bundle), served_ = await contentOf(value, m.content), own = entriesIn(served_), built = await designed(m.design), fields = field === undefined ? Object.keys(s.links).filter(f => s.links[f] === collection) : [field];
        const on = Object.entries({ ...served_.records, ...own }).filter(([id, body]) => field === undefined && own[id] && s.linked(id)?.id === collection || fields.some(f => !blank(body[f]) && shows(s, built, id, f))).map(([id, body]) => s.title(id, body)).sort((a, b) => a.localeCompare(b, 'en-GB'));
        return { destination, count: on.length, titles: on.slice(0, 5) };
      }, false);
    },
    /** The same for a stage where that failed. It asks for nothing but its name, so what is wrong with the stage isn’t in the way. */
    unread: (): Promise<StillServed | null> => host.transact(async value => await value('SELECT releases.owns($1, $2)', [site, actor]) === 't' ? { destination: await place(value), count: null, titles: [] } : null),
    async waiting(destinationId: string): Promise<WaitingCopy[] | null> {
      if (destinationId !== at) return null;
      return run(async (value, s) => {
        if (!await involved(value)) return null;
        const live = await serving(value), list: WaitingCopy[] = [], found = nothingYet();
        if (!live) throw new Unreadable('what is published can’t be read'); // Not the same as nothing waiting.
        if (!await clearNow(value, s)) return null;
        const ids = await json<string[]>(value, `SELECT coalesce(json_agg(id ORDER BY n DESC), '[]') FROM (SELECT id, n FROM releases.candidates c WHERE site = $1 AND destination = $2 AND base_generation = $3::bigint
          AND NOT EXISTS (SELECT FROM releases.activations a WHERE a.candidate = c.id) ORDER BY n DESC LIMIT 50) c`, [site, at, String(live.generation)]);
        for (const id of ids ?? []) {
          const c = (await row(value, id))!;
          if (!await seesCopy(value, s, c, actor, found)) continue;
          const approved = !!(await approval(value, s, c, found)).given;
          list.push({ candidateId: id, preparedBy: c.fixed.preparedBy, preparedAt: c.fixed.preparedAt, note: c.fixed.note, changes: c.fixed.included.length, approved, mayApprove: !approved && await mayApprove(value, c) === true });
        }
        return list;
      }, false);
    },
    async releases(destinationId: string): Promise<PastRelease[] | null> {
      if (destinationId !== at) return null;
      return run(async (value, s) => {
        if (!await involved(value)) return null;
        const live = await serving(value);
        if (!live) throw new Unreadable('what is served now is not known');
        if (!await clearNow(value, s)) return null;
        const was = await manifestOf(value, live.bundle);
        const past = await json<{ generation: number; releaseId: string; bundle: string; candidate: string | null; by: string; at: string; check: 'not-checked' | 'matched' | 'failed' }[]>(value, `SELECT coalesce(json_agg(json_build_object('generation', generation, 'releaseId', release, 'bundle', bundle, 'candidate', candidate, 'by', name, 'at', at, 'check', check_state) ORDER BY generation DESC), '[]')
          FROM releases.activations WHERE site = $1 AND destination = $2 AND generation > 0`, [site, at]) ?? [];
        const list: PastRelease[] = [], found = nothingYet();
        for (const { bundle, candidate: id, ...r } of past) {
          const m = await manifestOf(value, bundle), c = id ? await row(value, id) : undefined;
          list.push({ ...r, current: r.generation === live.generation, otherDesign: m.design !== was.design, note: c && await seesCopy(value, s, c, actor, found) ? c.fixed.note : '',
            removes: was.pages.filter(x => !m.pages.some(y => y.path === x.path)).map(({ path, label }) => ({ path, label })) });
        }
        return list;
      }, false);
    },
    /** An address that opens this stage for this person, or null. Made in the stage’s turn, so it can’t carry a right that is being taken away. */
    async visit(): Promise<string | null> {
      return run(async (value, s) => {
        const live = await serving(value), { url } = await place(value);
        if (!live || !await involved(value) || !await clearNow(value, s)) return null;
        if ((await terms(value)).access === 'open') return `${url}/`;
        const stage = p.folder ? await readStage(p.folder) : null;
        if (stage?.access !== 'private') throw new Unreadable('who may look at this stage is not known');
        return url + ticket(stage, live.generation, await rightsEnd(value));
      });
    },
    /** Shows a whole copy at an address of its own for a limited time, to whoever may open it here. The database is asked again each time, and the pages never. */
    async preview({ candidateId, hours = 1 }: { candidateId: string; hours?: number }): Promise<{ url: string; until: string } | null> {
      try { await brought(candidateId); } catch (error) { if (error instanceof Stop) return null; throw error; }
      return run(async (value, s) => {
        const c = await row(value, candidateId), live = await serving(value);
        if (!where || !p.copies || !c || !live || !await opens(value, s, c)) return null;
        const stage = await readStage(where.folder);
        if (!stage) return null; // A test site from before stages has no key to let anyone in with.
        const shown = await show(value, where, stage, { candidate: c.id, generation: live.generation, hours, rights: await rightsEnd(value) }, who, () => bundleOf(value, c.bundle));
        return shown && { url: p.copies + shown.path, until: shown.until };
      });
    },
    /** Ends what this person opened of a copy. It says nothing of whether there was anything. */
    async endPreview({ candidateId }: { candidateId: string }): Promise<void> { if (where) await run(value => endShown(value, where, candidateId, actor)); },
    /** For a question about an operation, which names no stage. In a transaction that has every stage’s turn. Whether nothing more can come of a request here. */
    async settled(value: Value): Promise<{ sure: boolean; involved: boolean }> {
      const held = await busy();
      await reconcile(value, true);
      // If the folder can’t be read, a switch may be in it that isn’t recorded yet.
      return { sure: !held && !!await serving(value), involved: await involved(value) };
    },
  };
}

// Only for the caller's existing authenticated transaction, never a new connection.
export function heldCommandAccess(value: Value, site: string, actor: string, publishing: Publishing) {
  return stageOf({ transact: run => run(value) }, { actor, name: actor }, site, publishing, [publishing],
    () => undefined).commandAccess(value);
}

/** Take `who` and `site` from the server’s own session, never from a request. With several stages, the first is the one an older screen shows. */
export function releases(host: Host, who: { actor: string; name: string }, site: string, given: Publishing | Publishing[]) {
  const all = [given].flat(), stages: Map<string, ReturnType<typeof stageOf>> = new Map(all.map(p => [p.destination, stageOf(host, who, site, p, all, id => stages.get(id)?.neighbour)])), first = stages.get(all[0]!.destination)!;
  /** A stage that isn’t here gets the answer the first one gives about any other. */
  const on = (destinationId: string) => stages.get(destinationId) ?? first;
  /** A copy belongs to one stage. One that isn’t there is refused there as well. */
  const home = async (candidateId: string) => stages.size === 1 ? first : on(await host.transact(value => value('SELECT destination FROM releases.candidates WHERE id = $1 AND site = $2', [candidateId, site])) ?? '');
  /** One that can’t be read doesn’t take away what the others say, but nothing at all is never said for sure without it. */
  const every = async <T>(ask: (stage: typeof first) => Promise<T[]>) => {
    const said: T[] = []; let lost: unknown;
    for (const stage of stages.values()) await ask(stage).then(some => { said.push(...some); }, error => { if (!(error instanceof Unreadable)) throw error; lost = error; });
    if (lost && !said.length) throw lost;
    return said;
  };

  return {
    compare: r => on(r.destinationId).compare(r),
    freeze: r => on(r.destinationId).freeze(r),
    restore: r => on(r.destinationId).restore(r),
    between: r => on(r.to).between(r),
    bring: r => on(r.to).bring(r),
    approve: (i: ApproveRequest) => on(i.destinationId).approve(i),
    activate: (i: Intent) => on(i.destinationId).activate(i),
    releases: (destinationId: string) => on(destinationId).releases(destinationId),
    waiting: (destinationId: string) => on(destinationId).waiting(destinationId),
    candidate: async (id: string) => (await home(id)).candidate(id),
    check: async (r: { candidateId: string; generation: number }) => (await home(r.candidateId)).check(r),
    page: async (candidateId: string, side: 'before' | 'after', path: string) => (await home(candidateId)).page(candidateId, side, path),
    destinations: () => every(stage => stage.destinations()),
    served: (recordId: string) => every(stage => stage.served(recordId)),
    /** Every stage has its own line, also one that can’t be read, so that nobody takes silence for nothing. */
    still: async (r: { collection: string; field?: string }) => { const said = await Promise.all([...stages.values()].map(stage => stage.still(r).catch(() => stage.unread()))); return said.includes(null) ? null : said as StillServed[]; },
    servedPage: async (path: string, destinationId?: string) => destinationId !== undefined && !stages.has(destinationId) ? null : on(destinationId ?? '').servedPage(path),
    visit: async (destinationId: string) => stages.get(destinationId)?.visit() ?? null,
    preview: async (r: { candidateId: string; hours?: number }) => (await home(r.candidateId)).preview(r),
    endPreview: async (r: { candidateId: string }) => (await home(r.candidateId)).endPreview(r),

    /** After `not-applied` that ID is spent, so a request still on its way can’t land later, on any stage. */
    async operation(operationId: string): ReturnType<ReleaseGateway['operation']> {
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '7s', true), set_config('lock_timeout', '3s', true)", []);
        await value('SELECT id FROM releases.destinations WHERE site = $1 AND id = ANY (ARRAY(SELECT jsonb_array_elements_text($2::jsonb))) ORDER BY id FOR UPDATE', [site, JSON.stringify([...stages.keys()])]);
        // The request says nothing about where it was for, so each of them has to say.
        let sure = true, involved = false;
        for (const stage of stages.values()) { const said = await stage.settled(value); sure &&= said.sure; involved ||= said.involved; }
        // Their own, so they may know it even after losing every right here.
        const live = await value('SELECT candidate FROM releases.activations WHERE site = $1 AND actor = $2 AND operation = $3', [site, who.actor, operationId]);
        if (live) return { status: 'applied' as const, candidateId: live };
        const seen = await value("SELECT json_build_object('outcome', outcome, 'candidate', candidate) FROM releases.operations WHERE site = $1 AND actor = $2 AND id = $3", [site, who.actor, operationId]);
        const known = seen === undefined ? undefined : JSON.parse(seen) as { outcome: 'applied' | 'refused'; candidate: string | null };
        if (known?.outcome === 'applied') return { status: 'applied' as const, candidateId: known.candidate! };
        if (!involved) return { status: 'unknown' as const }; // Nothing is written for someone with no part in this.
        if (!known && !sure) return { status: 'unknown' as const };
        if (!known) await value("INSERT INTO releases.operations (site, actor, id, request, outcome) VALUES ($1, $2, $3, '', 'refused')", [site, who.actor, operationId]);
        return { status: 'not-applied' as const };
      }).catch(error => { if (error?.code === '55P03') return { status: 'unknown' as const }; throw error; }); // Someone still has the turn, perhaps that very request.
    },
  } satisfies ReleaseGateway & ReleaseHistory & StageGateway & { [more: string]: unknown };
}

/** How far each draft had got. A value written after this is newer than the copy. */
const headsOf = (drafts: Drafts) => Object.fromEntries(Object.entries(drafts).map(([id, d]) => [id, d.revision]));
const intentKey = (what: 'approve' | 'publish', i: Pick<Intent, 'candidateId' | 'digest' | 'expectedGeneration' | 'policyVersion'>) => canonical([what, i.candidateId, i.digest, i.expectedGeneration, i.policyVersion]);
const unreadable = (error: unknown) => { if (error instanceof Unreadable) return null; throw error; };

function shown({ manifest, files }: Bundle, path: string): string {
  let html = files.get(manifest.pages.find(x => x.path === path)?.file ?? manifest.missing)!.toString();
  for (const m of manifest.media) if (m.size === undefined) html = html.replaceAll(m.path, `data:${m.type};base64,${files.get(m.file)!.toString('base64')}`);
  return html;
}

/** How long a page may take to give the new release before it is called late, and how many are asked for at once. */
const LATE = 2000, AT_ONCE = 24;
interface Got { status: number; /** Of what it gave, by which one is told from another. */ hash: string; release?: string | undefined }
/** A large one, which has a `size`, isn’t fetched whole: the site checked it before it said that it is there. */
interface Want { path: string; status: number; file: string; size?: number }
/** Asks one address for all of these. What isn’t right yet may be on its way, so it is asked again until the time is up, and whatever answered at least once more. */
export async function look(wants: Want[], ask: (path: string, size?: number) => Promise<Got>): Promise<(Want & { got: Got | null; matched: boolean })[]> {
  const all = wants.map(want => ({ ...want, got: null as Got | null, matched: false })), until = Date.now() + LATE;
  for (let left = all, round = 0, pause = 50; left.length; round++, pause *= 2) {
    const waiting = [...left]; let answered = 0, silent = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      // An address where nobody answers isn’t asked for every page, and one that answers some isn’t waited for without end.
      for (let x; (x = waiting.shift()) && silent < (answered ? 5 : 1) * AT_ONCE;) {
        x.got = await ask(x.path, x.size).catch(() => null);
        if (x.got) answered++; else silent++;
        x.matched = x.got?.status === x.status && x.got.hash === (x.size === undefined ? x.file : String(x.size));
      }
    }));
    left = left.filter(x => !x.matched);
    const late = Date.now() + pause > until;
    if (late && round) break;
    if (late) left = left.filter(x => x.got);
    await new Promise(r => setTimeout(r, pause));
  }
  return all;
}
/** As a visitor would, so whatever stands in between may answer with what it kept. */
const visit = (origin: string, path: string, size?: number, reach = origin, cookie?: string) => new Promise<Got>((ok, no) => {
  const url = new URL(path, origin);
  if (url.origin !== new URL(origin).origin) return no(new Error('another address'));
  const req = httpRequest(new URL(url.pathname + url.search, reach), { agent: false, ...(size === undefined ? {} : { method: 'HEAD' }), headers: { host: url.host, ...(cookie ? { cookie } : {}) }, signal: AbortSignal.timeout(3000) }, res => {
    const got = createHash('sha256'), release = res.headers['x-wiblet-release'];
    res.on('data', c => got.update(c)).on('end', () => ok({ status: res.statusCode!, hash: size === undefined ? got.digest('hex') : String(res.headers['content-length']), ...(typeof release === 'string' ? { release } : {}) })).on('error', no);
  }).on('error', no);
  req.end();
});
