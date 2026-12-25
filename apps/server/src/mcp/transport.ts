import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import type { ReadSchema, SchemaField, SchemaResult, SetField, SetFieldRequest, SetFieldResult } from './handler.ts';
import type { Ask } from './site-tools.ts';

const LIMIT = 64_000;
/** A list of choices can be long. */
const SCHEMA_LIMIT = 1_000_000;
/** `publicPort` is the one people use, where the server’s own has another number. The server answers only to that name. */
interface To { port: number; token: string; publicPort?: number; timeout?: number }

/**
 * Sends each edit once to the Wiblet server on this computer. The address is fixed but for its port. `node:http`
 * follows no redirect, keeps no cookies and, with `agent: false`, ignores proxy settings, which could carry the token away.
 * `timeout` covers the whole call. The server gives up on a save well before the 20 seconds, unless this agent has a lot waiting.
 */
export function httpSetField(to: To): SetField {
  return async ({ draftId, operationId, baseRevision, field, value }) => {
    try {
      const { status, text } = await post(to, '/api/agent/draft/set-field', JSON.stringify({ draftId, operationId, baseRevision, field, value } satisfies SetFieldRequest), LIMIT);
      if (status === 401) return { status: 'invalid-proof' };
      const said = status === 200 ? answered(JSON.parse(text)) : undefined;
      if (said && !JSON.stringify(said).includes(to.token)) return said;
    } catch { /* No usable answer. The reason could quote the draft or the token. */ }
    return { status: 'unknown' };
  };
}
/** Asks once what a draft holds, in the same way. */
export function httpReadSchema(to: To): ReadSchema {
  return async ({ draftId }) => {
    try {
      const { status, text } = await post(to, '/api/agent/schema', JSON.stringify({ draftId }), SCHEMA_LIMIT);
      if (status === 401) return { status: 'invalid-proof' };
      const said = status === 200 ? described(JSON.parse(text)) : undefined;
      if (said && !text.includes(to.token)) return said;
    } catch { /* As above. */ }
    return { status: 'unavailable' };
  };
}
/** Asks for anything else once, in the same way. What came back goes on as the server said it, unless the token is in it. */
export const httpAsk = (to: To): Ask => async (path, body) => {
  const { status, text } = await post(to, path, JSON.stringify(body), SCHEMA_LIMIT);
  if (text.includes(to.token)) throw new Error('the token came back');
  return { status, ...(status === 200 ? { said: JSON.parse(text) } : {}) };
};
function post({ port, token, publicPort = port, timeout = 20_000 }: To, path: string, body: string, limit: number): Promise<{ status: number | undefined; text: string }> {
  return new Promise((ok, no) => {
    const headers = { host: `127.0.0.1:${publicPort}`, authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) };
    const req = request({ host: '127.0.0.1', port, method: 'POST', path, headers, agent: false, signal: AbortSignal.timeout(timeout) }, async res => {
      try {
        let text = '';
        if (res.statusCode === 200) for await (const chunk of res.setEncoding('utf8')) if ((text += chunk).length > limit) throw new Error('too long');
        ok({ status: res.statusCode, text });
      } catch (error) { no(error); } finally { req.destroy(); }
    });
    // Without this, a 101 ends the connection with neither an answer nor an error, and the call would never end.
    req.on('upgrade', (_res, socket) => { socket.destroy(); no(new Error('upgrade')); });
    req.on('error', no).end(body);
  });
}

/** What the server said a draft holds, with nothing else in it, or undefined. */
function described(said: unknown): SchemaResult | undefined {
  const { status, collection, fields } = Object(said) as { [name: string]: unknown };
  if (status === 'denied' || status === 'invalid') return { status };
  const { id, label } = Object(collection) as { [name: string]: unknown };
  if (status !== 'ok' || typeof id !== 'string' || typeof label !== 'string' || !Array.isArray(fields)) return undefined;
  const text = (v: unknown) => typeof v === 'string', kept: SchemaField[] = [];
  for (const f of fields as SchemaField[]) {
    if (![f?.id, f?.label, f?.type].every(text) || (f.help !== undefined && !text(f.help))) return undefined;
    if ([f.choices, f.of].some(list => list !== undefined && !(Array.isArray(list) && list.every(c => text(c?.value) && text(c.label))))) return undefined;
    if (f.notBefore !== undefined && !text(f.notBefore)) return undefined;
    if (f.choices?.some(c => [c.about, c.alt].some(more => more !== undefined && !text(more)))) return undefined;
    const some = (list: { value: string; label: string }[]) => list.map(({ value, label }) => ({ value, label }));
    kept.push({ id: f.id, label: f.label, type: f.type, ...(f.help === undefined ? {} : { help: f.help }), ...(f.notBefore === undefined ? {} : { notBefore: f.notBefore }), ...(f.of ? { of: some(f.of) } : {}), ...(f.choices ? { choices: f.choices.map(({ value, label, about, alt }) => ({ value, label, ...(about === undefined ? {} : { about }), ...(alt === undefined ? {} : { alt }) })) } : {}) });
  }
  return { status, collection: { id, label }, fields: kept };
}

/** One of the server's answers with nothing else in it, or undefined. */
function answered(said: unknown): SetFieldResult | undefined {
  const { status, revision, issues } = Object(said) as { [name: string]: unknown };
  switch (status) {
    case 'saved': return Number.isSafeInteger(revision) && (revision as number) > 0 ? { status, revision: revision as number } : undefined;
    case 'denied': case 'stale': case 'mismatch': case 'missing': return { status };
    case 'invalid': {
      if (issues === undefined) return { status };
      if (typeof issues !== 'object' || issues === null || Array.isArray(issues) || !Object.values(issues).every(issue => typeof issue === 'string')) return undefined;
      return { status, issues: issues as { [fieldId: string]: string } };
    }
  }
  return undefined;
}

/** One token on one line. The error never quotes it. */
export function tokenIn(text: string): string {
  const token = /^([\x21-\x7e]{1,4096})\n?$/.exec(text)?.[1];
  if (!token) throw new Error('the token must be one line');
  return token;
}
/** The token in a file that only this account can read. The errors never quote the file or its path. */
export function readToken(path: string): string {
  let file: number | undefined;
  try {
    // Not through a link, and without waiting if it is a pipe.
    file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const found = fstatSync(file);
    if (!found.isFile() || found.uid !== process.getuid!() || found.mode & 0o077 || found.size > 4096) throw new Error();
    return tokenIn(readFileSync(file, 'utf8'));
  } catch {
    throw new Error('the token file must hold one token on one line, be a plain file of this account, and be private to it (chmod 600)');
  } finally { if (file !== undefined) closeSync(file); }
}
