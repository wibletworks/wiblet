import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { draftGateway, NOT_THEIRS, type Host, type Value, type Json, type SaveResult, type SetFieldRequest, type SetFieldsRequest } from '../../../internal/persistence/gateway.ts';
import { aboutFile } from '../../../internal/files/kinds.ts';
import { credentialHost } from './agent-credentials.ts';
import { agentDraftHost } from './agent-draft-host.ts';
import { draftsHost } from './database.ts';
import { entriesOf } from './entries.ts';
import { isDate } from '../../admin/src/dates.ts';

const hashed = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Which agent sent this `Authorization` header, or null for anything but one token issued here. It reads
 * nothing else, so a cookie never counts. One that has ended is still named, so its refusal can be recorded.
 */
export async function proveAgent(pool: Pool, header: string | undefined, site: string): Promise<{ agent: string; live: boolean; database: Host } | null> {
  const token = /^Bearer (wiblet_agent_[\w-]{43})$/i.exec(header ?? '')?.[1];
  const found = token && (await pool.query({ text: 'SELECT prove_agent($1, $2)', values: [site, hashed(token)], rowMode: 'array' })).rows[0]?.[0] as string | null;
  if (token && found) {
    const [agent, state] = found.split(' ');
    const database = credentialHost(draftsHost(pool, async () => {}), agent!, token);
    return { agent: agent!, live: state === 'live', database };
  }
  await pool.query('SELECT count_unproven($1)', [site]);
  return null;
}

/** Letting agents in and ending them, for a signed-in person. Whether they may is decided in the database. */
export function agentAccess(host: Host, person: string, site: string) {
  return {
    list: () => host.transact(async value => JSON.parse((await value('SELECT lent_agents($1, $2)', [site, person]))!) as { owner: boolean; agents: unknown[] }),
    /** The token is in this answer and nowhere else. */
    async issue(asked: unknown): Promise<{ id: string; token: string; expiresAt: string } | 'denied' | 'invalid' | 'repeated'> {
      const { client, draftId, fields, links = {}, reach, hours = 24, operationId, ...more } = Object(asked) as { [name: string]: unknown };
      // One line that can be seen, and nothing hidden in it.
      if (Object.keys(more).length || typeof client !== 'string' || !/^[^\p{C}\p{Zl}\p{Zp}]{1,100}$/u.test(client) || !/[\p{L}\p{N}]/u.test(client)) return 'invalid';
      if (operationId !== undefined && !usable(operationId)) return 'invalid';
      if (!isTerm(hours)) return 'invalid';
      const far = reach === undefined ? null : reachOf(reach);
      if (far ? draftId !== undefined || fields !== undefined || Object.keys(Object(links)).length : reach !== undefined || !usable(draftId) || !names(fields)) return 'invalid';
      if (typeof links !== 'object' || links === null || Array.isArray(links) || !Object.entries(links).every(([field, ids]) => usable(field) && names(ids))) return 'invalid';
      const token = `wiblet_agent_${randomBytes(32).toString('base64url')}`;
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '5s', true)", []);
        const id = far ? await value('SELECT let_in($1, $2, $3, $4::jsonb, $5::int, $6)', [site, person, client, JSON.stringify(far), String(hours), hashed(token)])
          : await value('SELECT issue_agent($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::int, $8)', [site, person, client, draftId as string, JSON.stringify(fields), JSON.stringify(links), String(hours), hashed(token)]);
        if (id === 'denied' || id === 'invalid') return id;
        // Throwing undoes the second one.
        if (operationId !== undefined && await value('SELECT claim_issue($1, $2, $3, $4)', [site, person, operationId as string, id!]) !== 't') throw new Repeated();
        const expiresAt = await value(`SELECT to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM delegations WHERE actor = $1`, [id!]);
        return { id: id!, token, expiresAt: expiresAt! };
      }).catch(error => { if (error instanceof Repeated) return 'repeated'; throw error; });
    },
    /** Waits for a save of that agent already under way. Safe to repeat. */
    end: (agent: string) => host.transact(async value => (await value('SELECT end_agent($1, $2, $3)', [site, person, agent])) === 'ended'),
    /** Lets one that still runs go on for this long from now, with the token it has. */
    async renew(agent: string, asked: unknown): Promise<{ expiresAt: string } | 'denied' | 'invalid' | 'ended'> {
      const { hours, ...more } = Object(asked) as { [name: string]: unknown };
      if (Object.keys(more).length || !isTerm(hours)) return 'invalid';
      return host.transact(async value => {
        const said = await value('SELECT renew_agent($1, $2, $3, $4::int)', [site, person, agent, String(hours)]);
        return said === 'renewed' ? { expiresAt: (await value(`SELECT to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM delegations WHERE actor = $1`, [agent]))! } : said as 'denied' | 'invalid' | 'ended';
      });
    },
    /** What was done on the whole site, newest first: by everyone, by `agents`, or by one of them. Null for anyone who doesn’t own it. */
    activity: async (by: string, before: string | null): Promise<object | null> => {
      const said = await host.transact(value => value("SELECT read_site_activity($1, $2, $3, nullif($4, ''))", [site, person, by, before ?? '']));
      return said ? { status: 'ok', ...JSON.parse(said) } : null;
    },
  };
}
class Repeated extends Error {}
const names = (value: unknown) => Array.isArray(value) && value.length > 0 && value.length <= 100 && value.every(usable);
/** Hours. Nobody lets one in for longer than 30 days at a time. */
const isTerm = (hours: unknown) => Number.isInteger(hours) && (hours as number) >= 1 && (hours as number) <= 720;
/** How far an owner lets one go, whole and with nothing else in it, or null. The database asks whether it makes sense and is theirs to give. */
function reachOf(given: unknown): object | null {
  const { whole, collections = [], entries = [], saves, adds, private: kept, ...more } = Object(given) as { [name: string]: unknown };
  const some = (list: unknown) => Array.isArray(list) && list.length <= 500 && list.every(usable);
  return !Object.keys(more).length && [whole, saves, adds, kept].every(v => typeof v === 'boolean') && some(collections) && some(entries) ? { whole, collections, entries, saves, adds, private: kept } : null;
}

/** This ID is not an agent on this site. The caller's proof of who is calling is wrong, so nothing was done. */
export { NotAnAgent } from './agent-draft-host.ts';

/** How many entries one agent may make in a day. Nothing here can be removed, so a program that goes wrong must not fill the site. */
export const MOST = 100;
/** A refusal, with what to do next in plain words. The words are the same for every way in, and tell nothing of what is out of reach. */
type Told<T> = T | { status: 'denied' | 'invalid' | 'fields-only'; next: string };
type Saved = SaveResult & { next?: string; mayChange?: string[]; issues?: { [part: string]: string }; look?: Look };
/** What keeps a draft from being published as it is now, by field. It was saved all the same. */
type Look = { [fieldId: string]: string };
const OUTSIDE = 'This is outside what you were let in for, or it isn’t there. Read the site to see what you may reach. If you need more, stop and tell the person who let you in: an owner can let you in again, for more.';
const FIELDS = 'You were let in for some fields of one draft, and no more. Read its schema and set its fields one at a time, with the draft’s ID and revision from the person who let you in. To read or do more, an owner has to let you in again.';
const READING = 'You were let in to read, not to change anything. Stop, and tell the person who let you in what you would change.';
const PICTURE = 'A picture is {"asset": its ID, "alt": text}, and may have "crop": {"x", "y", "zoom"} with whole numbers.';
/** The same for one that isn’t there and one that is out of reach. */
export const STRANGE = 'There is no such field here that you can set.';
/** Said for a name too, which is what an agent sends most. It never says whether there is such a thing. */
const CHOOSE = 'Nothing that you can choose here has this ID. Send an ID from `choices` in the draft’s schema, never a name.';
const inItsWords = (issues: { [part: string]: string }) => Object.fromEntries(Object.entries(issues).map(([part, says]) => [part, says === NOT_THEIRS ? CHOOSE : says]));
const AHEAD = 'Not saved. This draft never had that revision, so it isn’t one that you read. Read it now, look at what is there, and decide again. Then save with the revision that it gives and a new operationId.';
const SHAPE = 'Nothing was done. Send exactly the parts this takes, each of its own kind.';

// The operation gate and the draft service record the same bounded identifiers, never draft values.
export function recordDraftRefusal(value: Value, agent: string, site: string, draftId: unknown, operationId: unknown, outcome: string) {
  return value(`INSERT INTO delegated_saves (actor, site, name, operation, outcome)
    SELECT $1, $2, named ->> 0, named ->> 1, $4 FROM (SELECT $3::jsonb AS named) n`, [agent, site, JSON.stringify([usable(draftId), usable(operationId)]), outcome]);
}

/**
 * What one external agent may do on one site. `agent` is the `actor` of a row in `delegations`. The server
 * must have proved which agent is calling: never take either value from a tool argument, a request body or
 * a person's session. Every call asks again what the agent and its sponsor may do now.
 */
export function agentDrafts(pool: Pool, agent: string, site: string, database = draftsHost(pool, async () => {}), onDecision?: () => void) {
  const host = agentDraftHost(database, agent, site);
  const { read, choices } = draftGateway(host, agent, site);
  /** Which kind it is: 'fields' for one that was lent single fields, or whether it may 'change' things, 'add' them too, or only 'read'. */
  const kind = () => host.transact(value => value("SELECT coalesce((SELECT CASE WHEN r.adds THEN 'add' WHEN r.saves THEN 'change' ELSE 'read' END FROM agent_reaches r WHERE r.actor = $1), 'fields')", [agent]));
  /** Runs one save and puts a refusal on record, which save_draft does for what it answers itself. */
  async function recorded(given: { [name: string]: unknown }, exact: boolean, run: (drafts: ReturnType<typeof draftGateway>) => Promise<SaveResult>): Promise<SaveResult> {
    let asked = false;
    const said: SaveResult = exact ? await run(draftGateway({ transact: go => { asked = true; return host.transact(go); } }, agent, site)) : { status: 'invalid' };
    if (!asked) await refused(given.draftId, given.operationId, said.status);
    return said;
  }
  const refused = (draftId: unknown, operationId: unknown, outcome: string) =>
    host.transact(value => recordDraftRefusal(value, agent, site, draftId, operationId, outcome));
  const isExactly = (sent: unknown, ...parts: string[]) => isPlain(sent) && Object.keys(sent).sort().join() === parts.sort().join();
  /** One question that changes nothing, for an agent with a reach. Null from the database is out of reach. */
  async function ask<T>(ok: boolean, statement: string, values: string[]): Promise<Told<{ status: 'ok' } & T>> {
    if (!ok) return { status: 'invalid', next: SHAPE };
    const found = await host.transact(value => value(statement, values));
    return found ? { status: 'ok', ...JSON.parse(found) } : await kind() === 'fields' ? { status: 'fields-only', next: FIELDS } : { status: 'denied', next: OUTSIDE };
  }
  /** For pictures that have the same name as another: what else is known of each, because an agent can’t look at them. */
  async function alike(all: { value: string; label: string }[]): Promise<Map<string, { about?: string; alt?: string }>> {
    const known = new Map(all.map(c => [c.value, c.label])), names = [...known.values()], twice = new Set([...known].flatMap(([id, label]) => names.indexOf(label) !== names.lastIndexOf(label) ? [id] : []));
    if (!twice.size) return new Map();
    const { pictures } = JSON.parse((await host.transact(value => value('SELECT list_pictures($1, $2)', [site, agent])))!) as { pictures: { id: string; alt: string; width?: number; height?: number; at?: string }[] };
    return new Map(pictures.filter(p => twice.has(p.id)).map(p => [p.id, { ...(p.width && p.height && p.at ? { about: `${p.width} by ${p.height} pixels, added ${p.at.slice(0, 16).replace('T', ' ')} UTC` } : {}), ...(p.alt ? { alt: p.alt } : {}) }]));
  }
  /** What someone has to put right in this draft before it can be published, in what this agent can read. It never makes a save that went well sound like one that didn’t. */
  async function look(draftId: string): Promise<{ look?: Look }> {
    const found = await host.transact(value => value(`SELECT jsonb_build_object('body', agent_entry($1, $2, $3) -> 'fields', 'fields', (SELECT n.definition -> 'fields' FROM entry_collections e CROSS JOIN LATERAL newest($1, e.collection) n WHERE e.site = $1 AND e.name = $2))`, [site, draftId, agent])).catch(() => undefined);
    const { body, fields } = JSON.parse(found ?? '{}') as { body?: { [fieldId: string]: Json } | null; fields?: { id: string; type: string; notBefore?: string }[] | null };
    const odd = body && fields ? fields.flatMap(f => { const says = Object.hasOwn(body, f.id) ? unready(f, body) : null; return says ? [[f.id, says]] : []; }) : [];
    return odd.length ? { look: Object.fromEntries(odd) } : {};
  }
  return {
    read, choices,
    /** Where it is: how far it goes, until when, and the collections there with their fields. */
    readSite: (sent: unknown) => ask<object>(isExactly(sent), 'SELECT agent_site($1, $2)', [site, agent]),
    /** The entries in its reach, by title, or those with some words in them. */
    async find(sent: unknown): Promise<Told<{ status: 'ok'; entries: object[]; more: boolean; after?: string; partial?: true }>> {
      const { collection = '', words = '', after, ...more } = Object(sent) as { [name: string]: unknown };
      const from = after === undefined || after === '' ? '' : markIn(after), ok = isPlain(sent) && !Object.keys(more).length && [collection, words].every(v => v === '' || usable(v)) && from !== null;
      // One it asks for by name has to be one that readSite tells it of. Any other is refused, and it can't hear whether there is one: an empty list would say so.
      // Of a collection, `site` says whether all of it is in reach. Of everything, that this agent wasn’t let in to the whole site.
      const said = await ask<{ entries: object[]; more: boolean; mark: string[] | null; partial: boolean }>(ok, "WITH here AS MATERIALIZED (SELECT agent_site($1, $2) AS it) SELECT CASE WHEN EXISTS (SELECT FROM agent_reaches WHERE actor = $2) AND ($3 = '' OR EXISTS (SELECT FROM jsonb_array_elements(it -> 'collections') c WHERE c.value ->> 'id' = $3)) THEN agent_entries($1, $2, $3, $4, nullif($5, '')::jsonb) || jsonb_build_object('partial', CASE $3 WHEN '' THEN it -> 'whole' IS DISTINCT FROM 'true' ELSE EXISTS (SELECT FROM jsonb_array_elements(it -> 'collections') c WHERE c.value ->> 'id' = $3 AND c.value ->> 'entries' = 'some') END) END FROM here", [site, agent, collection, words, from].map(String));
      return said.status === 'ok' ? { status: 'ok', entries: said.entries, more: said.more, ...(said.more ? { after: Buffer.from(JSON.stringify(said.mark)).toString('base64url') } : {}), ...(said.partial ? { partial: true as const } : {}) } : said;
    },
    /** What one draft holds now, with the revision to save against. */
    readEntry(sent: unknown) {
      const id = usable(Object(sent).draftId);
      return ask<{ revision: number; fields: object }>(isExactly(sent, 'draftId') && !!id, 'SELECT CASE WHEN EXISTS (SELECT FROM agent_reaches WHERE actor = $3) THEN agent_entry($1, $2, $3) END', [site, id ?? '', agent]);
    },
    /** What one draft it was lent holds and may link to, in the site's own words. Nothing else of the site's structure. Anything but {draftId} is refused. */
    async readSchema(sent: unknown): Promise<{ status: 'denied' | 'invalid' } | { status: 'ok'; collection: object; fields: object[] }> {
      const given = Object(sent) as { [name: string]: unknown }, draftId = usable(given.draftId);
      if (!draftId || Object.keys(given).join() !== 'draftId') return { status: 'invalid' };
      // Not of an entry it may only choose by name. One with a reach never has such a grant, so whatever it may read will do.
      const found = await host.transact(value => value("SELECT CASE WHEN EXISTS (SELECT FROM agent_reaches WHERE actor = $3) THEN agent_schema($1, $2, $3) WHEN cardinality(granted_fields($1, $2, $3, 'save')) > 0 THEN read_entry_schema($1, $2, $3) END", [site, draftId, agent]));
      if (!found) return { status: 'denied' };
      const { collection, fields } = JSON.parse(found) as { collection: object; fields: { type: string; choices?: { value: string; label: string; type?: string; bytes?: number }[] }[] };
      const pictures = await alike(fields.flatMap(f => f.type === 'image' ? f.choices ?? [] : []));
      // A picture's bytes help nobody choose by name, and can be large.
      return { status: 'ok', collection, fields: fields.map(f => f.choices ? { ...f, choices: f.choices.map(({ value, label, type, bytes }) => ({ value, label, ...(f.type === 'image' ? pictures.get(value) : type && bytes ? { about: aboutFile(type, bytes) } : {}) })) } : f) };
    },
    /** Takes what the agent sent as it came. Anything but the five fields of a SetFieldRequest is refused. */
    setField: (sent: unknown): Promise<SaveResult> => recorded(Object(sent), isExactly(sent, 'baseRevision', 'draftId', 'field', 'operationId', 'value'), d => d.setField(sent as SetFieldRequest)),
    /** The same for several fields of any type at once, for an agent with a reach. All of them are stored, or none. */
    async saveFields(sent: unknown): Promise<Saved> {
      const given = Object(sent) as { [name: string]: unknown }, may = await kind();
      const said = await recorded(given, isExactly(sent, 'baseRevision', 'draftId', 'fields', 'operationId'), async d => may === 'fields' ? { status: 'denied' } : d.setFields(sent as SetFieldsRequest)); // One lent single fields sets them one at a time, as before.
      onDecision?.(); // Any remaining reads are advice about an already recorded result.
      if (said.status === 'denied' && (may === 'change' || may === 'add')) {
        // Mostly a mistyped field. It names only what is missing from the ones that reading the draft gives this agent.
        const seen = await ask<{ mayChange: string[] }>(true, 'SELECT agent_entry($1, $2, $3)', [site, String(given.draftId), agent]).catch(() => null);
        const odd = seen?.status === 'ok' ? Object.keys(Object(given.fields)).filter(f => !seen.mayChange.includes(f)) : [];
        if (seen?.status === 'ok' && odd.length) return { ...said, issues: Object.fromEntries(odd.map(f => [f, STRANGE])), mayChange: seen.mayChange, next: 'Not saved. Correct what `issues` names. `mayChange` lists the fields that you can set in this draft.' };
      }
      if (said.status === 'saved') return { ...said, ...await look(String(given.draftId)) };
      if (said.status === 'stale') {
        // It says that someone else changed it only if that can be so.
        const seen = await ask<{ revision: number }>(true, 'SELECT agent_entry($1, $2, $3)', [site, String(given.draftId), agent]).catch(() => null); // Nothing was stored, whatever became of this question.
        if (seen?.status === 'ok' && (given.baseRevision as number) > seen.revision) return { ...said, next: AHEAD };
      }
      return { ...said, ...(said.status === 'invalid' && said.issues ? { issues: inItsWords(said.issues) } : {}), ...advice(said, may!) };
    },
    /** Makes an entry of a collection as a draft, with its title and perhaps more. The same request again gives the same one. */
    async create(sent: unknown): Promise<Told<{ status: 'created'; draftId: string; revision: number; look?: Look } | { status: 'mismatch' | 'limit' | 'invalid'; issues?: { [part: string]: string }; next: string }>> {
      const { collection, operationId, title, fields = {}, ...more } = Object(sent) as { [name: string]: unknown }, may = await kind();
      const no = async <S extends string>(status: S, next: string, issues?: { [part: string]: string }) => { await refused(null, operationId, status); return { status, ...(issues ? { issues } : {}), next }; };
      if (!isPlain(sent) || Object.keys(more).length || !usable(collection)) return no('invalid', SHAPE);
      if (may === 'fields') return no('denied', FIELDS);
      if (may !== 'add') return no('denied', may === 'read' ? READING : 'You were let in to change what is here, not to add to it. Stop, and tell the person who let you in what you would add.');
      let full = false, kept = false, wrong: { [fieldId: string]: string } | undefined;
      const made = await entriesOf({ transact: run => host.transact(async value => {
        // In the transaction that makes it. Another of this agent's waits here.
        if (Number(await value('SELECT agent_made($1, $2, $3)', [site, agent, usable(operationId) ?? ''])) >= MOST) { full = true; throw new Full(); }
        kept = false;
        return run((statement, values) => { if (statement.startsWith('SELECT save_draft')) kept = true; return value(statement, values); });
      }) }, agent, site).create(title, operationId, collection as string, fields, issues => { wrong = inItsWords(issues); }).catch(error => { if (error instanceof Full) return 'denied' as const; throw error; });
      if (typeof made !== 'string') {
        onDecision?.();
        return { status: 'created', draftId: made.id, revision: 1, ...await look(made.id) };
      }
      if (full) return no('limit', `Not made. You have added ${MOST} entries in the last 24 hours, which is the most. Stop, and tell the person who let you in.`);
      switch (made) {
        case 'mismatch': if (!kept) await refused(null, operationId, made); return { status: made, next: 'Not made. You used this operationId before, for something else. Choose a new one for a new entry.' };
        case 'denied': return no('denied', 'Not made. You can’t add to that collection. Read the site: `mayAdd` says where you can.');
        case 'title': return no('invalid', 'Not made. Give it a title that can be read, on one line of at most 200 characters.', { title: 'This isn’t a title.' });
        case 'operation': return no('invalid', SHAPE);
        case 'address': return no('invalid', 'Not made. Choose another address, or leave it out: the page is then a draft without one.', { page_path: 'Another page has this address.' });
        case 'values': return no('invalid', `Not made. ${wrong ? 'Correct what `issues` names.' : `One of \`fields\` holds something it can’t. ${PICTURE}`} Read the site for the fields, or make the entry with its title alone and save the rest after.`, wrong);
      }
    },
  };
}
class Full extends Error {}
/** What to do next after a save that wasn't made. */
function advice({ status }: SaveResult, may: string): { next?: string } {
  switch (status) {
    case 'saved': return {};
    case 'denied': return { next: may === 'fields' ? FIELDS : may === 'read' ? READING : `Not saved. ${OUTSIDE}` };
    case 'stale': return { next: 'Not saved. Someone changed the draft after the revision you read. Read it again, look at what is there now, and decide again. Then save with its new revision and a new operationId.' };
    case 'mismatch': return { next: 'Not saved. You used this operationId before, for something else. Choose a new one for a new change.' };
    case 'invalid': return { next: 'Not saved. Correct what `issues` names. If it names nothing, look at the parts of the request. ' + PICTURE + ' The draft’s schema says what each field may hold, with the pictures and entries there are to choose from.' };
    case 'missing': return { next: 'Not saved. No draft can have that ID.' };
  }
}
const blank = (v: unknown) => typeof v !== 'string' || !v.trim();
/** Why a value can’t be published as it is, or null. In Wiblet’s own words: people choose the names of fields. The release asks the same again, in releases/gateway.ts. */
function unready(f: { id: string; type: string; notBefore?: string }, body: { [fieldId: string]: Json }): string | null {
  const v = body[f.id];
  const { asset, alt, file, title } = Object(v) as { [part: string]: Json };
  if (v === null || v === undefined) return null;
  if (f.type === 'date') { const first = f.notBefore === undefined ? undefined : body[f.notBefore]; return !isDate(v) ? 'This isn’t a date. Send one such as 2027-03-06, or null to clear it.' : isDate(first) && v < first ? 'This date is before the one that its `notBefore` names.' : null; }
  if (f.type === 'image') return blank(asset) ? 'No picture is chosen.' : blank(alt) ? 'The picture has no `alt`, which describes it for people who can’t see it.' : null;
  if (f.type === 'document') return blank(file) ? 'No document is chosen. Send its ID as `file`, or null to clear it.' : null;
  if (f.type === 'video') return blank(title) ? 'The film has no `title`, for people who can’t see it.' : null;
  if (f.type === 'menu') return Array.isArray(v) && v.every(i => { const { label, entry, href } = Object(i) as { [part: string]: Json }; return !blank(label) && (!blank(entry) || !blank(href)); }) ? null : 'Every item needs a `label`, and an `entry` or an `href`.';
  return null;
}
const isPlain = (sent: unknown): sent is object => typeof sent === 'object' && sent !== null && !Array.isArray(sent);
/** Where a list goes on: the mark that `find` gave with the page before, or null for anything else. It holds nothing but that place in the order. */
function markIn(after: unknown): string | null {
  if (typeof after !== 'string' || after.length > 2000) return null;
  try {
    const mark = JSON.parse(Buffer.from(after, 'base64url').toString());
    return Array.isArray(mark) && mark.length === 2 && mark.every(part => part === '' || usable(part)) ? JSON.stringify(mark) : null;
  } catch { return null; }
}
/** For a record: a usable ID as it was, or null for anything else someone put there. */
export const usable = (value: unknown) => typeof value === 'string' && value.length <= 200 && !/[\0\p{Surrogate}]/u.test(value) ? value : null;
