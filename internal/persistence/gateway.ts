// Read and save for one signed-in actor on one site. The shapes match DraftGateway in
// apps/admin/src/contracts.ts, where `readOnly` is optional. They are separate copies, so change both together.
import { aboutFile } from '../files/kinds.ts';

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type Body = { [fieldId: string]: Json };
export interface SaveRequest { draftId: string; operationId: string; baseRevision: number; body: Body }
/** One field and one plain value. Every other field stays as it is. */
export interface SetFieldRequest { draftId: string; operationId: string; baseRevision: number; field: string; value: string | number | boolean | null }
/** Some fields with their whole new values. Every other field stays as it is. */
export interface SetFieldsRequest { draftId: string; operationId: string; baseRevision: number; fields: Body }
export interface Draft {
  draftId: string;
  revision: number;
  /** Only fields this actor may read. A missing key is withheld, or never declared or saved; these look alike. */
  body: Body;
  /** Keys of `body` this actor may not save now. Advice for the screen: every save checks again. */
  readOnly: string[];
}
export type ReadResult =
  | { status: 'ok'; draft: Draft }
  | { status: 'missing' } | { status: 'denied' };
/** One thing a link field can hold, as in the admin's contracts.ts. `value` goes in the draft, as `asset` for an image. Its bytes are `picture`’s to give. */
export interface Choice { value: string; label: string; /** What a document is and how large. */ about?: string }
/** `src` is a `data:` URL. It never changes under one ID. */
export interface Picture { id: string; label: string; src: string }
export type ChoicesResult =
  /** `[]` means there is nothing this actor may use. */
  | { status: 'ok'; choices: Choice[] }
  | { status: 'denied' }
  /** This field is not a link on this site, as far as this actor may know. */
  | { status: 'unlisted' };
export type SaveResult =
  | { status: 'saved'; revision: number }
  | { status: 'stale' } | { status: 'mismatch' } | { status: 'invalid'; issues?: { [fieldId: string]: string } } | { status: 'missing' } | { status: 'denied' };

/** Runs one statement with bound values. Gives the first column of the first row as text, if any. */
export type Value = (statement: string, values: string[]) => Promise<string | undefined>;

export interface Host {
  /**
   * Runs `run` in one READ COMMITTED transaction whose search_path is the draft schema.
   * Resolves only once COMMIT is confirmed. Rolls back and rejects if `run` rejects.
   */
  transact<T>(run: (value: Value) => Promise<T>): Promise<T>;
}

/** Take `actor` and `site` from the server's own session, never from a request. */
export function draftGateway(host: Host, actor: string, site: string) {
  if (!isId(actor) || !isId(site)) throw new Error('draftGateway needs an actor and site from the session');
  const limited = <T>(run: (value: Value) => Promise<T>) => host.transact(async value => {
    // PostgreSQL ends a stuck transaction. This stays below the 8 seconds a revocation will wait.
    await value("SELECT set_config('transaction_timeout', '5s', true)", []);
    return run(value);
  });
  return {
    async read(draftId: string): Promise<ReadResult> {
      if (!isId(draftId)) return { status: 'missing' }; // no draft can have this ID
      return limited(async value => {
        // One statement, so a committed grant change is in both answers or neither. PostgreSQL asks
        // about saving after it has the body, so a grant expiring in between shows as read-only.
        const found = await value(`
          SELECT json_build_object('revision', d.revision, 'body', d.body, 'readOnly',
            ARRAY(SELECT k FROM jsonb_object_keys(d.body) k
              WHERE k <> ALL ((SELECT granted_fields($1, $2, $3, 'save'))::text[]) ORDER BY k COLLATE "C"))
          FROM load_draft($1, $2, $3) d`, [site, draftId, actor]);
        return found === undefined ? { status: 'denied' } : { status: 'ok', draft: { draftId, ...JSON.parse(found) } };
      });
    },
    /** What this actor may choose for one field now. Advice for the screen: every save checks again. */
    async choices(draftId: string, fieldId: string): Promise<ChoicesResult> {
      if (!isId(draftId) || !isId(fieldId)) return { status: 'denied' };
      return limited(async value => {
        const found = await value(`SELECT json_build_object('list', choices -> $4, 'link', EXISTS (SELECT FROM link_fields WHERE site = $1 AND field = $4)
            AND NOT EXISTS (SELECT FROM collection_fields WHERE site = $1 AND id = $4 AND owner = 'site')) -- one an owner added is as unknown as any other where it is out of sight
          FROM link_choices($1, $2, $3)`, [site, draftId, actor, fieldId]);
        const { list, link } = found === undefined ? { list: null, link: true } : JSON.parse(found);
        return list ? { status: 'ok', choices: (list as { value: string; label: string; type?: string; bytes?: number }[]).map(({ type, bytes, ...c }) => type && bytes ? { ...c, about: aboutFile(type, bytes) } : c) } : { status: link ? 'denied' : 'unlisted' };
      });
    },
    /** One picture that this actor may use, or null. One answer for a picture that is not theirs and for none. */
    async picture(id: string): Promise<Picture | null> {
      if (!isId(id)) return null;
      return limited(async value => JSON.parse(await value(`SELECT json_build_object('id', t.id, 'label', target_label(t.site, t.kind, t.id), 'src', t.src) FROM link_targets t
        WHERE t.site = $1 AND t.kind = 'asset' AND t.id = $2 AND may_link($1, 'asset', $2, $3)
        AND NOT EXISTS (SELECT FROM delegations d WHERE d.actor = $3 AND d.expires_at <= clock_timestamp())`, [site, id, actor]) ?? 'null'));
    },
    async save(request: SaveRequest): Promise<SaveResult> {
      // Settle what storage cannot hold before asking it. A database error reaches the client as an
      // unknown outcome, which it must repeat, and this input would fail every time.
      const { draftId, operationId, baseRevision, body }: Partial<SaveRequest> = request ?? {};
      if (!isId(draftId)) return { status: 'missing' };
      if (!isId(operationId) || !isRevision(baseRevision) || !isBody(body)) return { status: 'invalid' };
      const values = [site, draftId, actor, operationId, String(baseRevision), JSON.stringify(body)];
      return limited(async value => {
        return settled(await value('SELECT save_draft($1, $2, $3, $4, $5::bigint, $6::jsonb)', values));
      });
    },
    /** The same save for a caller that knows one field. Repeat an unanswered request exactly, even after later edits. */
    async setField(request: SetFieldRequest): Promise<SaveResult> {
      const { draftId, operationId, baseRevision, field, value: given }: Partial<SetFieldRequest> = request ?? {};
      if (!isId(draftId)) return { status: 'missing' };
      if (!isId(operationId) || !isRevision(baseRevision) || !isId(field) || given === undefined || (given !== null && typeof given === 'object') || !isJson(given)) return { status: 'invalid' };
      const values = [site, draftId, actor, operationId, String(baseRevision), field, JSON.stringify(given)];
      return limited(async value => settled(await value('SELECT save_field($1, $2, $3, $4, $5::bigint, $6, $7::jsonb)', values)));
    },
    /** The same for several at once, of any type. All of them are stored, or none. */
    async setFields(request: SetFieldsRequest): Promise<SaveResult> {
      const { draftId, operationId, baseRevision, fields }: Partial<SetFieldsRequest> = request ?? {};
      if (!isId(draftId)) return { status: 'missing' };
      if (!isId(operationId) || !isRevision(baseRevision) || !isBody(fields) || !Object.keys(fields).length) return { status: 'invalid' };
      const values = [site, draftId, actor, operationId, String(baseRevision), JSON.stringify(fields)];
      return limited(async value => settled(await value('SELECT save_fields($1, $2, $3, $4, $5::bigint, $6::jsonb)', values)));
    },
  };
}

export const TAKEN = 'Another page has this address. Choose another.';
/** One answer for what is out of reach, on another site or not there. */
export const NOT_THEIRS = 'This isn’t available to you. Choose another.';
/** What a value of each type has to be, for someone whose value wasn't. */
const SHAPES: { [type: string]: string } = {
  date: 'This has to be a real date, such as 2027-03-06.', address: 'This has to be an address on this site, such as /about.', option: 'This isn’t one of the choices. Choose another.',
  colour: 'This has to be a colour, such as #1d2526.', menu: 'Each item needs a name, and a page or an address that starts with https://, http://, mailto:, tel: or /.',
};
/** What save_draft said, as clients hear it. */
function settled(reply: string | undefined): SaveResult {
  if (reply === 'denied' || reply === 'stale' || reply === 'mismatch' || reply === 'invalid') return { status: reply };
  // The field is one the actor sent. Say nothing of whether its target exists.
  if (reply?.startsWith('link ')) return { status: 'invalid', issues: Object.fromEntries([[reply.slice(5), NOT_THEIRS]]) };
  const [, type, field] = /^type (\S+) (.+)$/s.exec(reply ?? '') ?? [];
  if (field) return { status: 'invalid', issues: Object.fromEntries([[field, SHAPES[type!] ?? 'This has to be text.']]) };
  // It says nothing of which page, because this actor may not see it.
  if (reply?.startsWith('taken ')) return { status: 'invalid', issues: Object.fromEntries([[reply.slice(6), TAKEN]]) };
  if (!reply || !/^[1-9]\d*$/.test(reply)) throw new Error('save_draft gave an unexpected reply');
  return { status: 'saved', revision: Number(reply) };
}

// PostgreSQL text and jsonb hold neither NUL nor half a surrogate pair.
const isText = (value: unknown): value is string => typeof value === 'string' && !/[\0\p{Surrogate}]/u.test(value);
/** Long enough for any UUID or slug, and far below the size PostgreSQL can index. */
const isId = (value: unknown): value is string => isText(value) && value !== '' && value.length <= 200;
const isRevision = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isBody = (value: unknown): value is Body => isJson(value) && typeof value === 'object' && value !== null && !Array.isArray(value);

/** True only for values JSON.stringify keeps exactly. It drops undefined and turns NaN into null. */
function isJson(value: unknown, depth = 0): value is Json {
  if (value === null || typeof value === 'boolean' || Number.isFinite(value) || isText(value)) return true;
  if (typeof value !== 'object' || depth === 100) return false;
  if (Array.isArray(value)) return Array.from(value).every(v => isJson(v, depth + 1));
  const proto = Object.getPrototypeOf(value);
  return (proto === Object.prototype || proto === null)
    && Object.entries(value).every(([key, v]) => isText(key) && isJson(v, depth + 1));
}
