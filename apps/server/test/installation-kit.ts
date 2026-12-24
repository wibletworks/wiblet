import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { adminPool, forServing } from '../src/database.ts';
import { freshInstallation, establish, nameOf, type Installation } from '../src/installation.ts';
import { compose, localState, startDatabase } from '../src/local.ts';
import { serve } from '../src/serve.ts';

/** The Compose project server.test.ts uses, with a new database for each installation. */
const state = await localState(fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url)));
export const stopDatabase = () => { compose(state, 'stop', 'db'); };

let made = 0;
/** A database nobody has touched, and the private file that will belong to it. */
export async function bare(): Promise<Installation> {
  startDatabase(state);
  const name = `bare_${Date.now()}_${++made}`, root = adminPool(state.database);
  try { await root.query(`CREATE DATABASE ${name}`); } finally { await root.end(); }
  // Logins belong to the whole service, so every database here shares their passwords.
  return { ...freshInstallation(state.database), database: { ...state.database, database: name } };
}
export interface Reply { status: number; headers: Record<string, any>; text: string; json: any }
export interface Running { origin: string; admin: Pool; http(method: string, path: string, more?: More): Promise<Reply>; stop(): Promise<void>; signIn(who: { email: string; password: string }): Promise<string> }
type More = { body?: unknown; cookie?: string | undefined; [header: string]: any };
let visitor = 1;

/** Starts it as `wiblet start` does. */
export async function run(installation: Installation, entry: string, more: object = {}): Promise<Running> {
  await establish(installation);
  const running = await serve({ port: 0, secret: installation.secret, database: forServing(installation.database), installation: nameOf(installation), entry, ...more });
  const admin = adminPool(installation.database);
  const send = (method: string, path: string, o?: More) => http(running.origin, method, path, o);
  return {
    origin: running.origin, admin, http: send,
    stop: async () => { await running.stop(); await admin.end(); },
    async signIn(who) {
      const r = await http(running.origin, 'POST', '/api/auth/sign-in/email', { body: { email: who.email, password: who.password }, from: `127.0.1.${++visitor}` });
      if (r.status !== 200) throw new Error(`sign-in answered ${r.status}`);
      return String(r.headers['set-cookie'][0]).split(';')[0]!;
    },
  };
}
export function http(origin: string, method: string, path: string, { body, cookie, from = '127.0.0.1', port = new URL(origin).port, ...headers }: More = {}): Promise<Reply> {
  const { host } = new URL(origin);
  const text = body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const all: Record<string, any> = { host, ...(method === 'POST' ? { origin, 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers };
  for (const [k, v] of Object.entries(all)) if (v === null) delete all[k];
  return new Promise((ok, no) => {
    const req = request({ host: '127.0.0.1', port, localAddress: from, method, path, headers: all, agent: false }, res => {
      let got = ''; res.setEncoding('utf8').on('data', c => { got += c; }).on('end', () => {
        let json; try { json = JSON.parse(got); } catch {}
        ok({ status: res.statusCode!, headers: res.headers, text: got, json });
      });
    }).on('error', no);
    req.end(text);
  });
}
