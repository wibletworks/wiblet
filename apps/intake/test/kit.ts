// The real program in a process of its own, and one way to send it something. Used by the server’s test too.
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Stage } from '../src/serve.ts';

export interface Answer { status: number; body: { status?: string; receipt?: string; at?: string; error?: string; says?: string } }
interface Sent { method?: string; path?: string; headers?: Record<string, string>; raw?: string | Buffer }
/** Rejects if the connection ends without an answer. */
export const send = (origin: string, value: unknown, { method = 'POST', path = '/submissions', headers = {}, raw = JSON.stringify(value) }: Sent = {}) => new Promise<Answer>((ok, no) => {
  request(origin + path, { method, agent: false, headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(raw)), ...headers } }, res => {
    let text = ''; res.on('data', c => { text += c; }).on('end', () => ok({ status: res.statusCode!, body: text ? JSON.parse(text) : {} })).on('error', no);
  }).on('error', no).end(raw);
});
export const enquiry = (key: string, form = 'synthetic-enquiry', message = 'Synthetic 001') => ({ form, key, fields: { name: 'Synthetic Person', message } });

/** `node apps/intake/src/serve.ts`, as someone would start it, on free ports. */
export async function program(root: string, uid?: number) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/serve.ts', import.meta.url)), root], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, INTAKE_PORT: '0' }, ...(uid === undefined ? {} : { uid }) });
  let out = '', err = '';
  child.stderr.on('data', c => { err += c; });
  const gone = new Promise<void>(ok => child.once('exit', () => ok()));
  await Promise.race([new Promise<void>(ok => child.stdout.on('data', c => { out += c; if (out.includes('Ctrl+C')) ok(); })), gone]);
  const [dev, test, production] = [...out.matchAll(/(http:\/\/127\.0\.0\.1:\d+)\/submissions/g)].map(m => m[1]!);
  if (!production) throw new Error(err);
  return { at: { dev, test, production } as { [stage in Stage]: string }, said: () => err, async stop(signal: NodeJS.Signals = 'SIGTERM') { child.kill(signal); await gone; } };
}
