// Read and save for one signed-in actor on one site. The shapes match DraftGateway in
// apps/admin/src/contracts.ts at 0b8c42c. Replace these copies once a shared contract is on this branch.
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type Body = { [fieldId: string]: Json };
export interface SaveRequest { draftId: string; operationId: string; baseRevision: number; body: Body }
export type ReadResult =
  | { status: 'ok'; draft: { draftId: string; revision: number; body: Body } }
  | { status: 'missing' } | { status: 'denied' };
export type SaveResult =
  | { status: 'saved'; revision: number }
  | { status: 'stale' } | { status: 'mismatch' } | { status: 'invalid' } | { status: 'missing' } | { status: 'denied' };

/** Runs one statement with bound values. Gives the first column of the first row as text, if any. */
export type Value = (statement: string, values: string[]) => Promise<string | undefined>;

export interface Host {
  /**
   * Runs `run` in one READ COMMITTED transaction whose search_path is the draft schema.
   * Resolves only once COMMIT is confirmed. Rolls back and rejects if `run` rejects.
   */
  transact<T>(run: (value: Value) => Promise<T>): Promise<T>;
  /**
   * The stored draft this actor may act on now, or null. Return null for a hidden and an absent
   * draft alike. The answer must stay true until the transaction ends, so lock what it relied on.
   */
  access(value: Value, request: { actor: string; site: string; draftId: string; action: 'read' | 'save' }): Promise<string | null>;
}

/** Take `actor` and `site` from the server's own session, never from a request. */
export function draftGateway(host: Host, actor: string, site: string) {
  if (!isId(actor) || !isId(site)) throw new Error('draftGateway needs an actor and site from the session');
  return {
    async read(draftId: string): Promise<ReadResult> {
      if (!isId(draftId)) return { status: 'missing' }; // no draft can have this ID
      return host.transact(async value => {
        const stored = await host.access(value, { actor, site, draftId, action: 'read' });
        if (typeof stored !== 'string') return { status: 'denied' };
        const found = await value(
          "SELECT json_build_object('revision', revision, 'body', coalesce(body, '{}')) FROM read_draft($1)", [stored]);
        return found === undefined ? { status: 'missing' } : { status: 'ok', draft: { draftId, ...JSON.parse(found) } };
      });
    },
    async save(request: SaveRequest): Promise<SaveResult> {
      // Settle what storage cannot hold before asking it. A database error reaches the client as an
      // unknown outcome, which it must repeat, and this input would fail every time.
      const { draftId, operationId, baseRevision, body }: Partial<SaveRequest> = request ?? {};
      if (!isId(draftId)) return { status: 'missing' };
      if (!isId(operationId) || !isRevision(baseRevision) || !isBody(body)) return { status: 'invalid' };
      const intent = [operationId, String(baseRevision), JSON.stringify(body)];
      return host.transact(async value => {
        // Before the receipt lookup, so a retry needs the same current access as a new save.
        const stored = await host.access(value, { actor, site, draftId, action: 'save' });
        if (typeof stored !== 'string') return { status: 'denied' };
        const reply = await value('SELECT save_edit($1, $2, $3, $4::bigint, $5::jsonb)', [stored, actor, ...intent]);
        if (reply === 'stale' || reply === 'mismatch' || reply === 'invalid' || reply === 'missing') return { status: reply };
        if (!reply || !/^[1-9]\d*$/.test(reply)) throw new Error('save_edit gave an unexpected reply');
        return { status: 'saved', revision: Number(reply) };
      });
    },
  };
}

// PostgreSQL text and jsonb hold neither NUL nor half a surrogate pair.
const isText = (value: unknown): value is string => typeof value === 'string' && !value.includes('\0') && value.isWellFormed();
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
