import { request as httpRequest } from 'node:http';
import type { Body, Field, Json, PageLink, RecordSchema, Served } from '../../../admin/src/contracts.ts';
import { isDate } from '../../../admin/src/dates.ts';
import { same } from '../../../admin/src/json.ts';
import type { Activation as Shown, Blocker, Candidate, Change, Comparison, Difference, FreezeRequest, FreezeResult, Intent, ActResult, Names, PageCheck, PastRelease, ReleaseGateway, ReleaseHistory, RestoreRequest, WaitingCopy } from '../../../admin/src/release-contracts.ts';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { canonical, NotSwitched, sha256, Unreadable, type Activation, type Bundle, type Manifest, type writeDelivery } from '../../../../internal/publishing/delivery.ts';
import { assemble, loadDesign, mismatches, picture, Unfit, type Built, type Content, type Pinned } from './design.ts';
import { structureOf, type Structure } from './structure.ts';

/** What the server knows about publishing. The same for everyone. */
export interface Publishing {
  destination: string;
  delivery: ReturnType<typeof writeDelivery>;
  /** Where compiled page designs are kept. */
  builds: string;
  /** The design the site’s code has now. A release keeps the one it was made with. */
  design: Built;
  /** The fields the site came with. What the database has for them now comes first, once it has any. */
  schema: RecordSchema;
  /** Where this server finds the destination, if not at the address people use. */
  reach?: string;
}

type Part = Candidate['included'][number];
/** The part of a candidate that is stored as it is shown, and that its digest covers together with the bundle. */
type Fixed = Pick<Candidate, 'base' | 'destination' | 'preparedBy' | 'preparedAt' | 'note' | 'included' | 'leftOut' | 'pages'> & Required<Pick<Candidate, 'removes' | 'design'>> & Pick<Candidate, 'restores'>
  /** The structure it was made under, by collection. It stays here: a number that jumps tells of a field someone can’t see. */
  & { schemas?: { [collection: string]: number } };
interface Row { id: string; digest: string; bundle: string; content: string; baseGeneration: number; fixed: Fixed; contributors: string[] }
interface Author { actor: string; sponsor: string | null; name: string | null; client: string | null; revision: number }
interface Drafts { [recordId: string]: { revision: number; body: Body } }
/** What a release or a copy has of one entry: a record with pages, or one that is only linked to. */
const bodyIn = (c: Content, recordId: string): Body | undefined => c.records[recordId] ?? c.linked?.[recordId];
const blank = (v: Json | undefined) => v === undefined || v === null || (typeof v === 'string' && !v.trim());

class Stop extends Error { answer: { status: 'changed'; message: string } | { status: 'denied' }; constructor(answer: Stop['answer']) { super(answer.status); this.answer = answer; } }
const changed = (message: string) => new Stop({ status: 'changed', message });
const denied = () => new Stop({ status: 'denied' });

/** Take `who` and `site` from the server’s own session, never from a request. */
export function releases(host: Host, who: { actor: string; name: string }, site: string, p: Publishing) {
  const { actor } = who, at = p.destination;

  /** `turn` takes the destination’s lock: nothing about it changes until this ends. It never waits longer than a client does. */
  const run = <T>(work: (value: Value, s: Structure) => Promise<T>, turn = true) => host.transact(async value => {
    await value("SELECT set_config('transaction_timeout', '7s', true), set_config('lock_timeout', '3s', true)", []);
    if (turn) await value('SELECT id FROM releases.destinations WHERE site = $1 AND id = $2 FOR UPDATE', [site, at]);
    await reconcile(value, turn);
    return work(value, await structureOf(value, site, p.schema));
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
  async function bundleOf(value: Value, digest: string): Promise<Bundle> {
    const manifest = await manifestOf(value, digest), bytes = bytesOf(value), files: Bundle['files'] = new Map();
    for (const hash of new Set([...manifest.pages, ...manifest.media].map(f => f.file).concat(manifest.missing))) files.set(hash, await bytes(hash));
    return { digest, manifest, files };
  }
  const place = async (value: Value) => (await json<Candidate['destination']>(value, "SELECT json_build_object('id', id, 'label', label, 'url', url) FROM releases.destinations WHERE site = $1 AND id = $2", [site, at]))!;

  // ---- Who may do and see what ----

  const may = async (value: Value, act: 'prepare' | 'approve' | 'publish', person = actor) => await value('SELECT releases.may($1, $2, $3, $4)', [site, at, person, act]) === 't';
  const involved = async (value: Value) => await may(value, 'prepare') || await may(value, 'approve') || await may(value, 'publish');
  const policy = async (value: Value) => (await json<{ version: number; independent: boolean }>(value, "SELECT json_build_object('version', version, 'independent', independent) FROM releases.policies WHERE site = $1 AND destination = $2 ORDER BY version DESC LIMIT 1", [site, at]))!;
  /** Whether this person may do all of it, also with work of their own. `mayApprove` still decides for each copy. */
  const alone = async (value: Value) => await may(value, 'prepare') && await may(value, 'approve') && await may(value, 'publish') && !(await policy(value)).independent && await value('SELECT releases.owns($1, $2)', [site, actor]) === 't';
  const linked = (kind: string, v: Json | undefined): string | null => {
    const id = kind === 'asset' ? (v && typeof v === 'object' && !Array.isArray(v) ? v.asset : null) : v;
    return typeof id === 'string' && id ? id : null;
  };
  const mayUse = async (value: Value, kind: string, id: string, person = actor) => await value('SELECT hold_link($1, $2, $3, $4)', [site, kind, id, person]) === 't';
  /** Asks the one field policy, once per draft. */
  const fieldsFor = (value: Value, act: 'read' | 'save', person = actor) => {
    const known = new Map<string, Promise<Set<string>>>();
    return (recordId: string) => {
      if (!known.has(recordId)) known.set(recordId, json<string[]>(value, 'SELECT to_json(granted_fields($1, $2, $3, $4))', [site, recordId, person, act]).then(f => new Set(f)));
      return known.get(recordId)!;
    };
  };
  /** What these values link to is called: as the first of these copies or releases has it, and otherwise now. For values this person may see. */
  async function namesOf(value: Value, s: Structure, parts: { fieldId: string; values: (Json | undefined)[] }[], ...from: Content[]): Promise<Names> {
    const names: Names = {};
    for (const { fieldId, values } of parts) for (const v of values) {
      const kind = s.links[fieldId], id = kind ? linked(kind, v) : null;
      if (!id || names[fieldId]?.[id] !== undefined) continue;
      const entry = s.kinds[kind!], had = from.map(c => entry ? bodyIn(c, id)?.[entry.schema.titleField] : c.links[fieldId]?.[id]?.label).find((n): n is string => typeof n === 'string');
      const name = had ?? await (entry ? value('SELECT entry_name($1, $2)', [site, id]) : value('SELECT label FROM link_targets WHERE site = $1 AND kind = $2 AND id = $3', [site, kind!, id]));
      if (name !== undefined) (names[fieldId] ??= {})[id] = name;
    }
    return names;
  }
  /** Whether one value is this person’s to see: the field, and what it links to. */
  function visible(value: Value, s: Structure): (recordId: string, fieldId: string, v: Json | undefined) => Promise<boolean> {
    const fields = fieldsFor(value, 'read');
    return async (recordId, fieldId, v) => {
      if (!(await fields(recordId)).has(fieldId)) return false;
      const kind = s.links[fieldId], id = kind ? linked(kind, v) : null;
      return !id || mayUse(value, kind!, id);
    };
  }
  /** Every value in the copy, on both sides, or nothing. A reviewer never approves something with a part left out. */
  async function sees(value: Value, s: Structure, included: Part[], person = actor): Promise<boolean> {
    const fields = fieldsFor(value, 'read', person);
    for (const i of included) {
      if (!(await fields(i.recordId)).has(i.fieldId)) return false;
      const kind = s.links[i.fieldId];
      if (kind) for (const v of [i.before, i.after]) { const id = linked(kind, v); if (id && !await mayUse(value, kind, id, person)) return false; }
    }
    return true;
  }
  /** Why this person can’t approve this copy, or true. */
  async function mayApprove(value: Value, c: Row, person = actor): Promise<true | string> {
    if (!await may(value, 'approve', person)) return 'A reviewer needs to approve this.';
    if (!c.contributors.includes(person)) return true;
    if ((await policy(value)).independent) return 'Someone who didn’t work on this change needs to approve it.';
    return await value('SELECT releases.owns($1, $2)', [site, person]) === 't' || 'Only an owner of the site may approve their own work.';
  }

  /** What each of these fields is now, for a screen that was opened before an owner added one. Only fields it is given values for. */
  const fieldsOf = (s: Structure, parts: { fieldId: string }[]): Field[] => [...new Set(parts.map(x => x.fieldId))].flatMap(id => s.field(id) ?? []);
  /** Whether a design has a place for this field, or for the name of an entry like this one. */
  const shows = (s: Structure, { design: { contract: { fields } } }: Built, recordId: string, fieldId: string) => { const k = s.linked(recordId); return k ? fieldId === k.schema.titleField && Object.keys(fields).some(f => s.links[f] === k.id) : Object.hasOwn(fields, fieldId); };
  const notShown = (s: Structure, recordId: string, fieldId: string) => { const k = s.linked(recordId); return `The page design doesn’t show ${k && fieldId === k.schema.titleField ? k.schema.plural ?? k.schema.label : s.label(fieldId)}, so this stays in the draft.`; };
  /** Says what an entry is when it has no pages of its own, in the site’s own words. */
  const told = <T extends { recordId: string }>(s: Structure, rows: T[]): (T & { kind?: string })[] => rows.map(x => { const k = s.linked(x.recordId); return k ? { ...x, kind: k.schema.label } : x; });

  // ---- Comparing drafts with what is live ----

  const readDrafts = async (value: Value, s: Structure): Promise<Drafts> => {
    const found = await json<{ [recordId: string]: Drafts[string] & { collection: string | null } }>(value, `SELECT coalesce(json_object_agg(m.name, json_build_object('revision', d.revision, 'body', d.body,
      'collection', (SELECT e.collection FROM entry_collections e JOIN collections c ON c.site = e.site AND c.id = e.collection WHERE e.site = $1 AND e.name = m.name AND c.owner = 'site'))), '{}')
    FROM (SELECT DISTINCT name FROM draft_grants WHERE site = $1 AND actor = $2 AND action = 'read' AND name ~ '^[A-Za-z0-9_-]{1,100}$') m, load_draft($1, m.name, $2) d`, [site, actor]) ?? {};
    // One made since the structure was read would pass for a record with pages.
    return Object.fromEntries(Object.entries(found).filter(([id, d]) => d.collection === (s.linked(id)?.id ?? null)));
  };
  /** Up to the revision that was read, because a later save may have landed since. */
  const authors = async (value: Value, recordId: string, fieldId: string, live: Json, upTo: number) => await json<Author[]>(value, `SELECT coalesce(json_agg(json_build_object('actor', a.actor, 'sponsor', a.sponsor, 'client', a.client, 'revision', a.revision,
    'name', identity.person_name(coalesce(a.sponsor, a.actor))) ORDER BY a.revision DESC), '[]') FROM releases.authors($1, $2, $3, $4::jsonb, $5::bigint) a`, [site, recordId, fieldId, JSON.stringify(live), String(upTo)]) ?? [];
  type Hand = Omit<Author, 'revision'>;
  /**
   * For each of these values, whoever had a part in exactly it at any time, because the draft can have gone back to what is live in between, or what is
   * live have moved to something it once held: so counted from what each earlier copy started from as well. If it was changed on the way out, only that
   * copy knows of it. All in one question, because it reads every copy there has been.
   */
  async function hadPart(value: Value, asked: { recordId: string; fieldId: string; live: Json; value: Json }[]): Promise<Hand[][]> {
    const found = asked.length ? await json<(Hand & { n: number })[]>(value, `WITH a AS (SELECT n, "recordId" AS label, "fieldId" AS field, coalesce(live, 'null') AS live, coalesce(value, 'null') AS val
        FROM jsonb_to_recordset($3::jsonb) AS r(n int, "recordId" text, "fieldId" text, live jsonb, value jsonb)),
      went AS MATERIALIZED (SELECT i ->> 'recordId' AS label, i ->> 'fieldId' AS field, i -> 'before' AS was, i -> 'after' AS val, (i -> 'differsFromDraft')::boolean AS apart, c.contributors
        FROM releases.candidates c, jsonb_array_elements(c.fixed -> 'included') i WHERE c.site = $1 AND c.destination = $2)
      SELECT coalesce(json_agg(json_build_object('n', w.n, 'actor', w.who, 'sponsor', d.sponsor, 'client', d.client, 'name', identity.person_name(coalesce(d.sponsor, w.who))) ORDER BY w.n, w.who), '[]') FROM (
        SELECT a.n, who FROM a, releases.writers($1, a.label, a.field, a.live, a.val) who
        UNION SELECT b.n, who FROM (SELECT DISTINCT a.*, went.was FROM a JOIN went USING (label, field, val)) b, releases.writers($1, b.label, b.field, b.was, b.val) who
        UNION SELECT a.n, who FROM a JOIN went USING (label, field, val), unnest(went.contributors) who WHERE went.apart) w
      LEFT JOIN drafts.delegations d ON d.actor = w.who`, [site, at, JSON.stringify(asked.map((x, n) => ({ n, ...x })))]) ?? [] : [];
    return asked.map((_, n) => found.filter(w => w.n === n));
  }
  const nameOf = (a: Hand | undefined) => a && (a.client ? `${a.client}, for ${a.name ?? 'someone'}` : a.name) || undefined;

  /** The entries of other collections that these bodies link to. */
  const linksOf = (s: Structure, bodies: (Body | undefined)[]) => new Set(bodies.flatMap(b => Object.entries(s.links).flatMap(([f, kind]) => (s.kinds[kind] && linked(kind, b?.[f])) || [])));
  /** An entry that is only linked to counts once a record links to it, in a draft this person can read or in what is served. */
  async function differences(value: Value, s: Structure, content: Content, drafts: Drafts): Promise<(Difference & { authors: Author[] })[]> {
    const found: (Difference & { authors: Author[] })[] = [], may = visible(value, s);
    const used = linksOf(s, [...Object.entries(drafts).filter(([id]) => !s.linked(id)).map(([, d]) => d.body), ...Object.values(content.records)]);
    for (const [recordId, { body, revision }] of Object.entries(drafts)) for (const f of s.linked(recordId) && !used.has(recordId) ? [] : s.counted(recordId)) {
      if (!Object.hasOwn(body, f.id)) continue; // Withheld. It leaves no trace here either.
      const live = bodyIn(content, recordId)?.[f.id] ?? null, draft = body[f.id]!;
      if (same(live, draft) || (live === null && draft === '') || !await may(recordId, f.id, live)) continue;
      const by = await authors(value, recordId, f.id, live, revision), last = nameOf(by[0]);
      // The newest release that changed this field, and how far the draft had got when that copy was made.
      const before = await json<{ releaseId: string; head: number | null }>(value, `SELECT json_build_object('releaseId', a.release, 'head', c.heads -> $3::text) FROM releases.activations a JOIN releases.candidates c ON c.id = a.candidate
        WHERE a.site = $1 AND a.destination = $2 AND c.fixed -> 'included' @> jsonb_build_array(jsonb_build_object('recordId', $3::text, 'fieldId', $4::text)) ORDER BY a.generation DESC LIMIT 1`, [site, at, recordId, f.id]);
      const corrected = before && before.head !== null && before.head >= (by[0]?.revision ?? 0);
      found.push({ recordId, recordTitle: s.title(recordId, bodyIn(content, recordId), body), fieldId: f.id, live, draft, authors: by, ...(last ? { changedBy: last } : {}), ...(corrected ? { corrected: { releaseId: before.releaseId } } : {}) });
    }
    return found;
  }
  /** Whose work each is. Someone may have brought back words that were somebody else’s before the draft last matched what is live, so that is asked too. */
  async function owned(value: Value, all: (Difference & { authors: Author[] })[]): Promise<typeof all> {
    const had = await hadPart(value, all.map(d => ({ recordId: d.recordId, fieldId: d.fieldId, live: d.live, value: d.draft })));
    return all.map((d, n) => {
      // An agent’s words are said to be for someone, so that person isn’t named again for the same part.
      const theirs: Hand[] = [...d.authors, ...had[n]!.filter((a, _, all) => !all.some(x => x.sponsor === a.actor))].filter(a => a.actor !== actor);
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
  /** The entries these records link to, each with its name out of `known`, and the links to one that isn’t there or has no name. A copy holds no others. */
  function hold(s: Structure, records: Content['records'], known: Content['linked'] = {}): { linked?: NonNullable<Content['linked']>; without: { recordId: string; fieldId: string; id: string }[] } {
    const held: NonNullable<Content['linked']> = {}, without: { recordId: string; fieldId: string; id: string }[] = [];
    for (const [recordId, body] of Object.entries(records)) for (const [fieldId, kind] of Object.entries(s.links)) {
      const entry = s.kinds[kind], id = entry ? linked(kind, body[fieldId]) : null;
      if (!id) continue;
      const name = (s.linked(id) ? known : records)[id]?.[entry!.schema.titleField];
      if (blank(name)) without.push({ recordId, fieldId, id }); else held[id] = { [entry!.schema.titleField]: name! };
    }
    return { ...(Object.keys(held).length ? { linked: held } : {}), without };
  }
  /** Pins what each link to something that came with the project means now, and keeps what an earlier release already pinned. */
  async function pin(value: Value, s: Structure, records: Content['records'], before: Content['links']): Promise<{ links: Content['links']; fresh: Map<string, Buffer> }> {
    const links: Content['links'] = {}, fresh = new Map<string, Buffer>();
    for (const body of Object.values(records)) for (const [fieldId, kind] of Object.entries(s.links)) {
      const id = s.kinds[kind] ? null : linked(kind, body[fieldId]); // An entry’s name is in the copy itself.
      if (!id || links[fieldId]?.[id]) continue;
      let pinned: Pinned | undefined = before[fieldId]?.[id];
      if (!pinned) {
        const t = await json<{ label: string; src: string | null }>(value, "SELECT json_build_object('label', label, 'src', src) FROM link_targets WHERE site = $1 AND kind = $2 AND id = $3", [site, kind, id]);
        if (!t) throw changed(`${s.label(fieldId)} names something that isn’t there.`);
        pinned = { label: t.label };
        if (t.src) { const { type, bytes } = picture(t.src), file = sha256(bytes); fresh.set(file, bytes); pinned = { ...pinned, file, type }; }
      }
      (links[fieldId] ??= {})[id] = pinned;
    }
    return { links, fresh };
  }

  interface Making { operationId: string; key: string; live: Activation; was: Manifest; bundle: Bundle; content: Content; included: Part[]; leftOut: Fixed['leftOut']; contributors: string[]; heads: { [recordId: string]: number }; note: string; restores?: NonNullable<Fixed['restores']>; removing?: string[] }
  async function keep(value: Value, s: Structure, m: Making): Promise<FreezeResult> {
    if (m.bundle.digest === m.live.bundle) throw changed('Nothing here differs from what is served now.');
    const { manifest } = m.bundle, destination = await place(value);
    const file = (pages: Manifest['pages'], path: string) => pages.find(x => x.path === path)?.file;
    const link = ({ path, label }: PageLink) => ({ path, label });
    const pages = manifest.pages.filter(x => x.file !== file(m.was.pages, x.path)).map(link), removes = m.was.pages.filter(x => !file(manifest.pages, x.path)).map(link);
    if (canonical(removes.map(r => r.path).sort()) !== canonical([...m.removing ?? []].sort())) throw changed(removes.length ? `This takes ${removes.map(r => r.path).join(' and ')} off ${destination.label}. Look again and agree to that first.` : 'No page would be taken away now. Look again.');
    for (const [hash, bytes] of m.bundle.files) await value("INSERT INTO releases.files VALUES ($1, decode($2, 'base64')) ON CONFLICT DO NOTHING", [hash, bytes.toString('base64')]);
    await value('INSERT INTO releases.contents VALUES ($1, $2) ON CONFLICT DO NOTHING', [manifest.content, canonical(m.content)]);
    await value('INSERT INTO releases.bundles VALUES ($1, $2) ON CONFLICT DO NOTHING', [m.bundle.digest, canonical(manifest)]);
    const fixed: Fixed = { base: { releaseId: m.live.releaseId, generation: m.live.generation }, destination, preparedBy: who.name, preparedAt: new Date().toISOString(), note: m.note,
      included: m.included, leftOut: m.leftOut, pages, removes, design: { before: m.was.design, after: manifest.design }, ...(Object.keys(s.kinds).length ? { schemas: s.revisions(Object.keys(m.content.linked ?? {})) } : {}), ...(m.restores ? { restores: m.restores } : {}) };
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
  async function begin(value: Value, r: { operationId: string; expectedGeneration: number }, key: string): Promise<{ again: string } | { live: Activation; was: Manifest; content: Content }> {
    if (!await may(value, 'prepare')) throw denied();
    const again = await repeated(value, r.operationId, key);
    if (again) return { again };
    const live = await serving(value), { label: where } = await place(value);
    if (!live) throw changed(`We can’t read what ${where} serves now, so nothing can be prepared.`);
    if (live.generation !== r.expectedGeneration) throw changed(`${where} now serves ${live.releaseId}. Compare again before making a copy.`);
    const was = await manifestOf(value, live.bundle);
    return { live, was, content: await contentOf(value, was.content) };
  }
  /** A design needs every field it was made for in every record, if only empty. One made under another design can lack some. */
  const whole = (s: Structure, { design: { contract: { fields } } }: Built, records: Content['records']): Content['records'] => Object.fromEntries(Object.entries(records).map(([id, body]) =>
    [id, { ...Object.fromEntries(Object.entries(fields).filter(([f, { ready }]) => !ready && !Object.hasOwn(body, f) && s.field(f)).map(([f]) => [f, null])), ...body }]));
  const usable = (s: Structure, built: Built) => { const wrong = mismatches(built.design, s.schema, s.retired); if (wrong.length) throw changed(wrong.join(' ')); return built; };
  const designed = (id: string) => id === p.design.id ? Promise.resolve(p.design) : loadDesign(id, p.builds);

  async function freeze(r: FreezeRequest): Promise<FreezeResult> {
    if (r.destinationId !== at) return { status: 'denied' };
    const key = `freeze ${sha256(canonical(r))}`;
    return answered(run(async (value, s) => {
      const start = await begin(value, r, key);
      if ('again' in start) return { status: 'frozen', candidateId: start.again };
      const { live, was, content } = start, { label: where } = await place(value);
      if (r.design !== undefined && r.design !== p.design.id) throw changed('The page design changed since you looked. Compare again.');
      const built = usable(s, await designed(r.design ?? was.design));

      const drafts = await readDrafts(value, s), all = await differences(value, s, content, drafts);
      const savable = fieldsFor(value, 'save'), records = built.id === was.design ? structuredClone(content.records) : whole(s, built, structuredClone(content.records)), names = { ...content.linked };
      const included: Part[] = [], contributors = [actor], seen = new Set<string>(), wrong: string[] = [];
      for (const c of r.changes) {
        const draft = drafts[c.recordId]?.body, id = `${c.recordId}.${c.fieldId}`;
        // One answer for a field out of sight and one that isn’t there.
        if (!draft || !Object.hasOwn(draft, c.fieldId) || !s.field(c.fieldId) || s.retired.some(f => f.id === c.fieldId)) throw denied();
        if (seen.has(id)) throw changed(`${s.label(c.fieldId)} is in this request twice.`);
        seen.add(id);
        if (!shows(s, built, c.recordId, c.fieldId)) throw changed(notShown(s, c.recordId, c.fieldId));
        const theirs = same(c.value, draft[c.fieldId]), kind = s.links[c.fieldId], before = bodyIn(content, c.recordId)?.[c.fieldId] ?? null, entry = s.linked(c.recordId), title = s.title(c.recordId, bodyIn(content, c.recordId), draft);
        // Sending a value the draft doesn’t have is writing one, so it takes the right to.
        if (!theirs && !(await savable(c.recordId)).has(c.fieldId)) throw denied();
        const target = kind ? linked(kind, c.value) : null;
        if (target && !await mayUse(value, kind!, target)) throw denied();
        const difference = all.find(d => d.recordId === c.recordId && d.fieldId === c.fieldId);
        if (difference?.corrected && c.replaces !== difference.corrected.releaseId) throw changed(`${where} was corrected in ${difference.corrected.releaseId}, after the draft’s ${s.label(c.fieldId)} was written. Choose which one goes out.`);
        const unready = unfit(s, c.fieldId, c.value) ?? (kind && await value('SELECT link_shaped($1, $2::jsonb)', [kind, JSON.stringify(c.value)]) !== 't' ? `${s.label(c.fieldId)} can’t be stored like this. Choose it again.` : null);
        if (unready) wrong.push(`${title}: ${unready}`);
        else if (entry && blank(c.value)) wrong.push(`${title} needs ${s.label(c.fieldId)} before it can go out.`);
        if (same(before, c.value)) continue;
        if (entry) names[c.recordId] = { [c.fieldId]: c.value };
        else (records[c.recordId] ??= Object.fromEntries(Object.keys(built.design.contract.fields).filter(f => [...s.schema.fields, ...s.retired].some(x => x.id === f)).map(f => [f, null])))[c.fieldId] = c.value;
        included.push({ recordId: c.recordId, recordTitle: title, fieldId: c.fieldId, before, after: c.value, differsFromDraft: !theirs });
        // Also when the draft has moved on since: the value may still be theirs, and nobody can tell.
        contributors.push(...(difference?.authors ?? []).flatMap(a => a.sponsor ? [a.actor, a.sponsor] : [a.actor]));
      }
      contributors.push(...(await hadPart(value, included.map(i => ({ recordId: i.recordId, fieldId: i.fieldId, live: i.before, value: i.after })))).flat().map(a => a.actor));
      if (!await sees(value, s, included)) throw denied(); // They would make a copy they can’t open.
      const { linked: held, without } = hold(s, records, names);
      for (const { recordId, fieldId, id } of without) {
        // Only something in this request can link to what isn’t served, so whoever sent it may see its name.
        const field = s.label(fieldId), title = s.title(recordId, records[recordId], drafts[recordId]?.body), its = s.titleField(id), name = drafts[id]?.body[its];
        if (!seen.has(`${id}.${its}`)) wrong.push(blank(name) ? `${title}: what ${field} links to has no ${s.label(its)} yet. Fill that in and include it, or leave ${field} out.` : `${title}: ${field} is ${name}, which is only in the draft. Include ${name} too, or leave ${field} out.`);
      }
      for (const i of included) if (s.linked(i.recordId) && !blank(i.after) && !held?.[i.recordId]) wrong.push(`Nothing in this copy links to ${i.recordTitle}. Leave it out, or include what links to it.`);
      // A new design can need more of every page, not only of those with a change.
      wrong.push(...gaps(s, built, records, built.id === was.design ? [...new Set(included.map(i => i.recordId))].filter(id => !s.linked(id)) : Object.keys(records), drafts, where));
      if (wrong.length) throw changed([...new Set(wrong)].join(' '));

      const { links, fresh } = await pin(value, s, records, content.links), next: Content = { records, links, ...(held ? { linked: held } : {}) }, stored = bytesOf(value);
      return keep(value, s, { operationId: r.operationId, key, live, was, content: next, bundle: await assemble(built, next, async h => fresh.get(h) ?? stored(h)), included, contributors, heads: headsOf(drafts), note: r.note, leftOut: left(all, included) });
    }));
  }
  const left = (all: Difference[], included: Part[]): Fixed['leftOut'] => all.filter(d => !included.some(i => i.recordId === d.recordId && i.fieldId === d.fieldId))
    .map(d => ({ recordId: d.recordId, recordTitle: d.recordTitle, fieldId: d.fieldId, ...(d.changedBy ? { changedBy: d.changedBy } : {}) }));

  /** Everyone who had a part in any copy that put a value in one of these fields, up to and including that release. */
  const wrote = async (value: Value, releaseId: string, included: Part[]) => await json<string[]>(value, `SELECT coalesce(json_agg(DISTINCT who), '[]') FROM releases.activations a JOIN releases.candidates c ON c.id = a.candidate, unnest(c.contributors) who
    WHERE a.site = $1 AND a.destination = $2 AND a.generation <= (SELECT generation FROM releases.activations WHERE site = $1 AND destination = $2 AND release = $3)
      AND EXISTS (SELECT FROM jsonb_array_elements(c.fixed -> 'included') i JOIN jsonb_array_elements($4::jsonb) w ON w ->> 0 = i ->> 'recordId' AND w ->> 1 = i ->> 'fieldId')`,
    [site, at, releaseId, JSON.stringify(included.map(i => [i.recordId, i.fieldId]))]) ?? [];

  /** An earlier release, or only its page design, as a new copy on top of what is live. No draft is read into it or changed. */
  async function restore(r: RestoreRequest): Promise<FreezeResult> {
    if (r.destinationId !== at) return { status: 'denied' };
    const key = `restore ${sha256(canonical(r))}`;
    return answered(run(async (value, s) => {
      const start = await begin(value, r, key);
      if ('again' in start) return { status: 'frozen', candidateId: start.again };
      const { live, was, content } = start;
      const old = await value('SELECT bundle FROM releases.activations WHERE site = $1 AND destination = $2 AND release = $3 AND generation > 0', [site, at, r.releaseId]);
      if (!old) throw changed('That release isn’t in the history of this destination.');
      const then = await manifestOf(value, old), built = usable(s, await designed(then.design));
      const next = r.part === 'all' ? await contentOf(value, then.content) : { ...content, records: whole(s, built, content.records) };
      if (r.part === 'design') { const wrong = gaps(s, built, content.records, Object.keys(content.records), {}, ''); if (wrong.length) throw changed(wrong.join(' ')); }
      const bundle = r.part === 'all' ? await bundleOf(value, old) : await assemble(built, next, bytesOf(value));
      const included: Part[] = [];
      for (const recordId of new Set([...Object.keys(content.records), ...Object.keys(next.records)])) for (const f of [...s.schema.fields, ...s.retired]) {
        const before = content.records[recordId]?.[f.id] ?? null, after = next.records[recordId]?.[f.id] ?? null;
        if (!same(before, after)) included.push({ recordId, recordTitle: s.title(recordId, content.records[recordId], next.records[recordId]), fieldId: f.id, before, after, differsFromDraft: false });
      }
      // Names it brings, or changes. One that goes is no longer linked to, and that is in the list already.
      for (const [recordId, body] of Object.entries(next.linked ?? {})) if (s.linked(recordId)) for (const [fieldId, after] of Object.entries(body)) {
        const before = content.linked?.[recordId]?.[fieldId] ?? null;
        if (!same(before, after)) included.push({ recordId, recordTitle: s.title(recordId, content.linked?.[recordId], body), fieldId, before, after, differsFromDraft: false });
      }
      if (!await sees(value, s, included)) throw denied();
      const drafts = await readDrafts(value, s);
      for (const i of included) i.differsFromDraft = !same(i.after, drafts[i.recordId]?.body[i.fieldId] ?? null);
      return keep(value, s, { operationId: r.operationId, key, live, was, content: next, bundle, included, contributors: [actor, ...await wrote(value, r.releaseId, included)], heads: headsOf(drafts), note: r.note, restores: { releaseId: r.releaseId, part: r.part }, removing: r.removes, leftOut: left(await differences(value, s, next, drafts), included) });
    }));
  }

  // ---- Reading, approving and publishing a copy ----

  const row = (value: Value, id: string) => json<Row>(value, `SELECT json_build_object('id', id, 'digest', digest, 'bundle', bundle, 'content', content, 'baseGeneration', base_generation, 'fixed', fixed, 'contributors', contributors)
    FROM releases.candidates WHERE id = $1 AND site = $2 AND destination = $3`, [id, site, at]);
  /** The approval that counts now, or why the last one doesn’t. */
  async function approval(value: Value, s: Structure, c: Row): Promise<{ given: { id: string; by: string; at: string; actor: string } | null; ended?: string }> {
    const last = await json<{ id: string; by: string; at: string; actor: string; policy: number; digest: string }>(value, `SELECT json_build_object('id', id::text, 'by', name, 'at', at, 'actor', actor, 'policy', policy, 'digest', digest)
      FROM releases.approvals WHERE candidate = $1 ORDER BY id DESC LIMIT 1`, [c.id]);
    if (!last || last.digest !== c.digest) return { given: null };
    if (last.policy !== (await policy(value)).version) return { given: null, ended: 'The review rules changed after this was approved.' };
    // A right given back doesn’t bring back what ended with it.
    const over = await value('SELECT EXISTS (SELECT FROM releases.ended WHERE site = $1 AND destination = $2 AND actor = $3 AND at > (SELECT at FROM releases.approvals WHERE id = $4::bigint))', [site, at, last.actor, last.id]) === 't';
    if (over || await mayApprove(value, c, last.actor) !== true || !await sees(value, s, c.fixed.included, last.actor)) return { given: null, ended: 'The person who approved this may no longer approve it.' };
    return { given: last };
  }
  async function activated(value: Value, c: Row): Promise<Shown | null> {
    return await json<Shown>(value, `SELECT json_build_object('operationId', operation, 'releaseId', release, 'generation', generation, 'by', name, 'at', at,
      'check', json_strip_nulls(json_build_object('state', check_state, 'at', check_at, 'pages', check_pages))) FROM releases.activations WHERE candidate = $1 AND site = $2 AND destination = $3`, [c.id, site, at]) ?? null;
  }
  /** What would stop this copy although nothing about it changed: the site’s fields no longer fit its page design. */
  async function blockers(s: Structure, c: Row): Promise<Blocker[]> {
    return mismatches((await designed(c.fixed.design.after)).design, s.schema, s.retired).map((message, i) => ({ id: `design-${i}`, recordId: '', fieldId: '', message }));
  }

  async function candidate(id: string): Promise<{ status: 'ok'; candidate: Candidate } | { status: 'missing' } | { status: 'denied' }> {
    return run(async (value, s) => {
      const c = await involved(value) ? await row(value, id) : undefined;
      // One answer for a copy out of sight and one that isn’t there. The numbers would otherwise tell how many there are.
      if (!c || !await sees(value, s, c.fixed.included)) return { status: 'denied' };
      const fields = fieldsFor(value, 'read'), leftOut: Candidate['leftOut'] = [], going = await contentOf(value, c.content);
      // The title was the preparer’s to see. For anyone who can’t read it in the draft, only what the copy shows.
      for (const l of c.fixed.leftOut) { const mine = await fields(l.recordId); if (mine.has(l.fieldId)) leftOut.push(mine.has(s.titleField(l.recordId)) ? l : { ...l, recordTitle: s.title(l.recordId, bodyIn(going, l.recordId)) }); }
      const { given, ended } = await approval(value, s, c), live = await serving(value), { schemas: _, ...fixed } = c.fixed;
      // What a link named before is as the release beneath it has it, not as the draft does now.
      const base = await contentOf(value, (await manifestOf(value, (await value('SELECT bundle FROM releases.activations WHERE site = $1 AND destination = $2 AND generation = $3::bigint', [site, at, String(c.baseGeneration)]))!)).content);
      return { status: 'ok', candidate: { ...fixed, fields: fieldsOf(s, [...fixed.included, ...leftOut]), names: await namesOf(value, s, c.fixed.included.map(i => ({ fieldId: i.fieldId, values: [i.after, i.before] })), going, base), id: c.id, digest: c.digest, included: told(s, fixed.included), leftOut: told(s, leftOut), policyVersion: `p${(await policy(value)).version}`,
        approval: given && { by: given.by, at: given.at }, ...(ended ? { approvalEnded: ended } : {}), blockers: await blockers(s, c), activation: await activated(value, c),
        serving: live && { releaseId: live.releaseId, generation: live.generation }, may: { approve: await mayApprove(value, c), publish: await may(value, 'publish') || 'A publisher needs to do this.' } } };
    }, false);
  }

  async function act(what: 'approve' | 'publish', i: Intent): Promise<ActResult> {
    if (i.destinationId !== at) return { status: 'denied' };
    const key = intentKey(what, i);
    return answered(run(async (value, s) => {
      const c = await row(value, i.candidateId);
      if (!c || !await may(value, what) || !await sees(value, s, c.fixed.included)) throw denied();
      if (await repeated(value, i.operationId, key)) return { status: 'applied' };
      const live = await serving(value), rules = await policy(value), { label: where } = c.fixed.destination;
      if (!live) throw changed(`We can’t read what ${where} serves now, so nothing was done.`);
      if (i.digest !== c.digest || i.expectedGeneration !== c.baseGeneration) throw changed('This isn’t the copy you reviewed.');
      if (i.policyVersion !== `p${rules.version}`) throw changed('The review rules changed. Look again before going on.');
      if (live.generation !== c.baseGeneration) throw changed(`${where} has moved on to ${live.releaseId}.`);
      const blocked = await blockers(s, c);
      if (blocked.length) throw changed(blocked.map(b => b.message).join(' '));
      const { given } = await approval(value, s, c);
      if (what === 'approve') {
        if (given) throw changed('This is already approved.');
        if (await mayApprove(value, c) !== true) throw denied();
        await value('INSERT INTO releases.approvals (candidate, digest, policy, actor, name) VALUES ($1, $2, $3::bigint, $4, $5)', [c.id, c.digest, String(rules.version), actor, who.name]);
        await settle(value, actor, i.operationId, key, c.id);
        return { status: 'applied' };
      }
      if (!given) throw changed('This needs approval first.');
      const bundle = await bundleOf(value, c.bundle);
      const switched = await p.delivery.activate(bundle, { expected: c.baseGeneration, bundle: c.bundle, operationId: i.operationId, actor, by: who.name, at: new Date().toISOString(),
        approved: { candidateId: c.id, digest: c.digest, approval: given.id, policy: i.policyVersion } }, async () => {
        // Only a rename comes after this. It also proves that this transaction, and with it our turn, is still ours.
        if (!await may(value, 'publish') || !await sees(value, s, c.fixed.included) || !(await approval(value, s, c)).given) throw denied();
      });
      await record(value, switched);
      return { status: 'applied' };
    }), i.operationId);
  }

  return {
    freeze, restore, candidate,
    approve: (i: Intent) => act('approve', i),
    activate: (i: Intent) => act('publish', i),

    async compare({ destinationId }: { recordId?: string; destinationId: string }): Promise<Comparison | null> {
      if (destinationId !== at) return null;
      return run(async (value, s) => {
        if (!await involved(value)) return null;
        const live = await serving(value);
        if (!live) throw new Unreadable('what is served now is not known');
        const was = await manifestOf(value, live.bundle), content = await contentOf(value, was.content), drafts = await readDrafts(value, s);
        const found = (await owned(value, await differences(value, s, content, drafts))).map(({ authors: _, ...d }) => d);
        const may = visible(value, s), records: Comparison['records'] = {};
        for (const id of new Set(found.map(d => d.recordId))) { records[id] = {}; for (const f of s.counted(id)) { const v = bodyIn(content, id)?.[f.id] ?? null; if (await may(id, f.id, v)) records[id][f.id] = v; } }
        // Neither the design served now nor the site’s newest one has a place for these.
        const designs = [await designed(was.design), p.design], unused = found.filter(d => !designs.some(b => shows(s, b, d.recordId, d.fieldId)));
        return { destination: await place(value), serving: { releaseId: live.releaseId, generation: live.generation }, differences: told(s, found), records, fields: fieldsOf(s, found),
          blockers: unused.map(({ recordId, fieldId }) => ({ id: `unused-${recordId}.${fieldId}`, recordId, fieldId, message: notShown(s, recordId, fieldId) })), names: await namesOf(value, s, found.map(d => ({ fieldId: d.fieldId, values: [d.live, d.draft] })), content),
          ...(was.design === p.design.id ? {} : { design: { live: was.design, next: p.design.id } }), ...(await alone(value) ? { alone: true as const } : {}) };
      }, false);
    },

    /** After `not-applied` that ID is spent, so a request still on its way can’t land later. */
    async operation(operationId: string): ReturnType<ReleaseGateway['operation']> {
      return run(async (value, s) => {
        const held = await busy();
        await reconcile(value, true);
        // Their own, so they may know it even after losing every right here.
        const live = await value('SELECT candidate FROM releases.activations WHERE site = $1 AND actor = $2 AND operation = $3', [site, actor, operationId]);
        if (live) return { status: 'applied' as const, candidateId: live };
        const seen = await prior(value, operationId);
        if (seen?.outcome === 'applied') return { status: 'applied' as const, candidateId: seen.candidate! };
        if (!await involved(value)) return { status: 'unknown' as const }; // Nothing is written for someone with no part in this.
        // If the folder can’t be read, a switch may be in it that isn’t recorded yet.
        if (!seen && (held || !await serving(value))) return { status: 'unknown' as const };
        if (!seen) await value("INSERT INTO releases.operations (site, actor, id, request, outcome) VALUES ($1, $2, $3, '', 'refused')", [site, actor, operationId]);
        return { status: 'not-applied' as const };
      }).catch(error => { if (error?.code === '55P03') return { status: 'unknown' as const }; throw error; }); // Someone still has the turn, perhaps that very request.
    },

    /** Asks the destination itself for every page, as a visitor would. It never switches anything. */
    async check({ candidateId, generation }: { candidateId: string; generation: number }): Promise<void> {
      const now = async (value: Value) => { const live = await serving(value); return live?.generation === generation && live.approved?.candidateId === candidateId ? live : null; };
      const asked = await run(async (value, s) => {
        const c = await row(value, candidateId);
        if (!c || !await involved(value) || !await sees(value, s, c.fixed.included) || !await now(value)) return null;
        return { ...await bundleOf(value, c.bundle), removes: c.fixed.removes, url: (await place(value)).url };
      }, false);
      if (!asked) return;
      const wants = [...asked.manifest.pages.map(x => ({ path: x.path, status: 200, file: x.file })), ...asked.removes.map(x => ({ path: x.path, status: 404, file: asked.manifest.missing })), ...asked.manifest.media.map(x => ({ path: x.path, status: 200, file: x.file }))];
      const pages = await Promise.all(wants.map(async ({ path, status, file }): Promise<PageCheck> => {
        const got = await visit(asked.url, path, p.reach).catch(() => null);
        return { path, result: !got || got.status >= 500 ? 'unreachable' : got.status === status && sha256(got.body) === file ? 'matched' : 'different' };
      }));
      await run(async value => {
        // If it moved on meanwhile, this says nothing about either release.
        if (await now(value)) await value('UPDATE releases.activations SET check_state = $4, check_at = clock_timestamp(), check_pages = $5::jsonb WHERE site = $1 AND destination = $2 AND generation = $3::bigint',
          [site, at, String(generation), pages.every(x => x.result === 'matched') ? 'matched' : 'failed', JSON.stringify(pages)]);
      });
    },

    /** Where this person can take part in publishing, and how. */
    async destinations(): Promise<(Candidate['destination'] & { may: ('prepare' | 'approve' | 'publish')[]; alone?: true })[]> {
      return run(async (value, s) => {
        const mine: ('prepare' | 'approve' | 'publish')[] = [];
        for (const a of ['prepare', 'approve', 'publish'] as const) if (await may(value, a)) mine.push(a);
        return mine.length ? [{ ...await place(value), may: mine, ...(await alone(value) ? { alone: true as const } : {}) }] : [];
      }, false);
    },
    /** One page of a copy or of the release it was built on: the stored public bytes, with pictures put inside, because the preview may not fetch. */
    async page(candidateId: string, side: 'before' | 'after', path: string): Promise<string | null> {
      return run(async (value, s) => {
        const c = await row(value, candidateId);
        if (!c || !await involved(value) || !await sees(value, s, c.fixed.included)) return null;
        const bundle = side === 'after' ? c.bundle : await value('SELECT bundle FROM releases.activations WHERE site = $1 AND destination = $2 AND generation = $3::bigint', [site, at, String(c.baseGeneration)]);
        return bundle ? shown(await bundleOf(value, bundle), path) : null;
      }, false);
    },
    /** What visitors get at one address now. */
    async servedPage(path: string): Promise<string | null> {
      return run(async (value, s) => { const live = await serving(value); return live && shown(await bundleOf(value, live.bundle), path); }, false);
    },
    /** What each destination has for one entry, for the fields this person may read. */
    async served(recordId: string): Promise<Served[]> {
      return run(async (value, s) => {
        const live = await serving(value);
        if (!live) throw new Unreadable('what is served now is not known');
        const record = bodyIn(await contentOf(value, (await manifestOf(value, live.bundle)).content), recordId), may = visible(value, s), body: Body = {};
        // A field added since that release is empty in it. Without it here, the draft would seem to differ. One the project no longer has is left out: nobody can see or send it.
        if (record) for (const f of new Set([...s.counted(recordId).map(x => x.id), ...Object.keys(record)])) if (!s.retired.some(x => x.id === f) && await may(recordId, f, record[f] ?? null)) body[f] = record[f] ?? null;
        if (!Object.keys(body).length) return [];
        const state = await value('SELECT check_state FROM releases.activations WHERE site = $1 AND destination = $2 AND generation = $3::bigint', [site, at, String(live.generation)]);
        return [{ destination: await place(value), releaseId: live.releaseId, activatedAt: live.at, check: state === 'matched' || state === 'failed' ? state : 'unknown', body }];
      }, false);
    },
    async waiting(destinationId: string): Promise<WaitingCopy[] | null> {
      if (destinationId !== at) return null;
      return run(async (value, s) => {
        if (!await involved(value)) return null;
        const live = await serving(value), list: WaitingCopy[] = [];
        const ids = live && await json<string[]>(value, `SELECT coalesce(json_agg(id ORDER BY n DESC), '[]') FROM (SELECT id, n FROM releases.candidates c WHERE site = $1 AND destination = $2 AND base_generation = $3::bigint
          AND NOT EXISTS (SELECT FROM releases.activations a WHERE a.candidate = c.id) ORDER BY n DESC LIMIT 50) c`, [site, at, String(live.generation)]);
        for (const id of ids ?? []) {
          const c = (await row(value, id))!;
          if (await sees(value, s, c.fixed.included)) list.push({ candidateId: id, preparedBy: c.fixed.preparedBy, preparedAt: c.fixed.preparedAt, note: c.fixed.note, changes: c.fixed.included.length, approved: !!(await approval(value, s, c)).given });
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
        const was = await manifestOf(value, live.bundle);
        const past = await json<{ generation: number; releaseId: string; bundle: string; candidate: string | null; by: string; at: string }[]>(value, `SELECT coalesce(json_agg(json_build_object('generation', generation, 'releaseId', release, 'bundle', bundle, 'candidate', candidate, 'by', name, 'at', at) ORDER BY generation DESC), '[]')
          FROM releases.activations WHERE site = $1 AND destination = $2 AND generation > 0`, [site, at]) ?? [];
        const list: PastRelease[] = [];
        for (const { bundle, candidate: id, ...r } of past) {
          const m = await manifestOf(value, bundle), c = id ? await row(value, id) : undefined;
          list.push({ ...r, current: r.generation === live.generation, otherDesign: m.design !== was.design, note: c && await sees(value, s, c.fixed.included) ? c.fixed.note : '',
            removes: was.pages.filter(x => !m.pages.some(y => y.path === x.path)).map(({ path, label }) => ({ path, label })) });
        }
        return list;
      }, false);
    },
  } satisfies ReleaseGateway & ReleaseHistory & { [more: string]: unknown };
}

/** How far each draft had got. A value written after this is newer than the copy. */
const headsOf = (drafts: Drafts) => Object.fromEntries(Object.entries(drafts).map(([id, d]) => [id, d.revision]));
const intentKey = (what: 'approve' | 'publish', i: Pick<Intent, 'candidateId' | 'digest' | 'expectedGeneration' | 'policyVersion'>) => canonical([what, i.candidateId, i.digest, i.expectedGeneration, i.policyVersion]);
const unreadable = (error: unknown) => { if (error instanceof Unreadable) return null; throw error; };

function shown({ manifest, files }: Bundle, path: string): string {
  let html = files.get(manifest.pages.find(x => x.path === path)?.file ?? manifest.missing)!.toString();
  for (const m of manifest.media) html = html.replaceAll(m.path, `data:${m.type};base64,${files.get(m.file)!.toString('base64')}`);
  return html;
}

const visit = (origin: string, path: string, reach = origin) => new Promise<{ status: number; body: Buffer }>((ok, no) => {
  const url = new URL(path, origin);
  if (url.origin !== new URL(origin).origin) return no(new Error('another address'));
  const req = httpRequest(new URL(url.pathname + url.search, reach), { agent: false, headers: { 'cache-control': 'no-cache', host: url.host }, signal: AbortSignal.timeout(3000) }, res => {
    const got: Buffer[] = [];
    res.on('data', c => got.push(c)).on('end', () => ok({ status: res.statusCode!, body: Buffer.concat(got) })).on('error', no);
  }).on('error', no);
  req.end();
});
