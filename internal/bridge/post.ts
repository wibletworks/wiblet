import { request } from 'node:http';

export const SIGNATURE = 'x-wiblet-signature', MOST = 1_000_000;
/** For a server: how long a whole request may take. Without the other two Node looks only every half a minute, and lets a slow one go on for longer. */
export const HURRY = { requestTimeout: 10_000, headersTimeout: 10_000, connectionsCheckingInterval: 2000 };
/** Nobody answered, or what answered isn't this Bridge. What was asked may have happened all the same. */
export class NoAnswer extends Error {}

/** One request to a socket in a folder. No port, so nothing but those who share the folder can get there. */
export function post(socket: string, path: string, text: string, headers: Record<string, string> = {}, wait = 5000): Promise<{ status: number; text: string; signature: string | undefined }> {
  return new Promise((ok, no) => {
    const failed = (why: string) => no(new NoAnswer(why));
    const asked = request({ socketPath: socket, path, method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, answer => {
      const parts: Buffer[] = []; let size = 0;
      answer.on('data', (part: Buffer) => { if ((size += part.length) > 32 * MOST) asked.destroy(new Error('too long')); else parts.push(part); });
      answer.on('end', () => ok({ status: answer.statusCode!, text: Buffer.concat(parts).toString(), signature: answer.headers[SIGNATURE] as string | undefined }));
      answer.on('error', error => failed(error.message));
    });
    const timer = setTimeout(() => asked.destroy(new Error('no answer in time')), wait);
    asked.on('close', () => clearTimeout(timer)).on('error', (error: NodeJS.ErrnoException) => failed(error.code ?? error.message)).end(text);
  });
}
