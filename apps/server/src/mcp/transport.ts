import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import type { SetField, SetFieldRequest, SetFieldResult } from './handler.ts';

const LIMIT = 64_000;

/**
 * Sends each edit once to the Wiblet server on this computer. The address is fixed but for its port. `node:http`
 * follows no redirect, keeps no cookies and, with `agent: false`, ignores proxy settings, which could carry the token away.
 * `timeout` covers the whole call. The server gives up on a save well before the 20 seconds.
 */
export function httpSetField({ port, token, timeout = 20_000 }: { port: number; token: string; timeout?: number }): SetField {
  return async ({ draftId, operationId, baseRevision, field, value }) => {
    try {
      const { status, text } = await post(JSON.stringify({ draftId, operationId, baseRevision, field, value } satisfies SetFieldRequest));
      if (status === 401) return { status: 'invalid-proof' };
      const said = status === 200 ? answered(JSON.parse(text)) : undefined;
      if (said && !JSON.stringify(said).includes(token)) return said;
    } catch { /* No usable answer. The reason could quote the draft or the token. */ }
    return { status: 'unknown' };
  };
  function post(body: string): Promise<{ status: number | undefined; text: string }> {
    return new Promise((ok, no) => {
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) };
      const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/api/agent/draft/set-field', headers, agent: false, signal: AbortSignal.timeout(timeout) }, async res => {
        try {
          let text = '';
          if (res.statusCode === 200) for await (const chunk of res.setEncoding('utf8')) if ((text += chunk).length > LIMIT) throw new Error('too long');
          ok({ status: res.statusCode, text });
        } catch (error) { no(error); } finally { req.destroy(); }
      });
      // Without this, a 101 ends the connection with neither an answer nor an error, and the call would never end.
      req.on('upgrade', (_res, socket) => { socket.destroy(); no(new Error('upgrade')); });
      req.on('error', no).end(body);
    });
  }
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

/** The token in a file that only this account can read. The errors never quote the file or its path. */
export function readToken(path: string): string {
  let file: number | undefined;
  try {
    // Not through a link, and without waiting if it is a pipe.
    file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const found = fstatSync(file);
    if (!found.isFile() || found.uid !== process.getuid!() || found.mode & 0o077 || found.size > 4096) throw new Error();
    const token = /^([\x21-\x7e]+)\n?$/.exec(readFileSync(file, 'utf8'))?.[1];
    if (!token) throw new Error();
    return token;
  } catch {
    throw new Error('the token file must hold one token on one line, be a plain file of this account, and be private to it (chmod 600)');
  } finally { if (file !== undefined) closeSync(file); }
}
