import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { dirname } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { framed, unframed, type Message } from '../room/frame.ts';

// How the admin asks `fetch`, `keys` and `make`. With Docker each is a container that answers at a socket. With Node each is a program that is started for
// the one question. One question and one answer a line, and the line stays open for as long as whoever asked wants what came of it: a key is lent until then.

export type Program = 'fetch' | 'keys' | 'make';
export interface Asked { said: unknown; bytes: Buffer[]; /** Whoever asked is gone, or has what they wanted. */ over: AbortSignal }
export type Answer = (asked: Asked) => Promise<Message>;

/** One whole message, without waiting for the end. Null if there is none, or it is larger than `most`. */
export function message(from: Readable, most: number): Promise<Message | null> {
  return new Promise(done => {
    const parts: Buffer[] = []; let size = 0, need = 4, head = false;
    const end = (value: Message | null) => { from.off('data', take); from.off('end', none); from.off('close', none); from.off('error', none); done(value); };
    const none = () => end(null);
    const take = (part: Buffer) => {
      parts.push(part); if ((size += part.length) > most) return none();
      while (size >= need) {
        const all = parts.length === 1 ? parts[0]! : Buffer.concat(parts); parts.splice(0, parts.length, all);
        const text = 4 + all.readUInt32BE(0); if (text > most) return none();
        if (!head) { need = text; head = true; if (size < need) return; }
        if (need === text) {
          let sizes: unknown; try { sizes = (JSON.parse(all.toString('utf8', 4, text)) as { sizes?: unknown }).sizes; } catch { return none(); }
          if (!Array.isArray(sizes) || !sizes.every(n => Number.isSafeInteger(n) && n >= 0)) return none();
          need = text + (sizes as number[]).reduce((a, b) => a + b, 0); if (need > most) return none();
          if (size < need) return;
        }
        return end(size === need ? unframed(all) : null);
      }
    };
    from.on('data', take).once('end', none).once('close', none).once('error', none);
  });
}
const write = (to: Writable, said: Message) => { for (const part of framed(said)) to.write(part); };

/** Answers at a socket, `atOnce` at a time. The next one is told so instead of waiting. */
export async function answerAt(socket: string, answer: Answer, most: number, atOnce: number) {
  let busy = 0; const lines = new Set<Socket>();
  const server = createServer(line => {
    lines.add(line);
    const over = new AbortController(); line.on('error', () => line.destroy()).once('close', () => { lines.delete(line); over.abort(); });
    const slow = setTimeout(() => line.destroy(), 10_000);
    void message(line, most).then(async asked => {
      clearTimeout(slow);
      if (!asked) return line.destroy();
      line.resume(); // So that its end is noticed.
      if (busy >= atOnce) { write(line, { said: { problem: 'busy' }, bytes: [] }); return line.end(); }
      busy++;
      try { const said = await answer({ ...asked, over: over.signal }); if (!line.destroyed) { write(line, said); if (!over.signal.aborted) await new Promise(ok => over.signal.addEventListener('abort', ok, { once: true })); } }
      catch { line.destroy(); } finally { busy--; }
    });
  });
  mkdirSync(dirname(socket), { recursive: true, mode: 0o700 }); rmSync(socket, { force: true });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(socket, ok); });
  // Only `make` starts as root, and the admin isn’t. The folder says who gets to it.
  if (process.getuid?.() === 0) chmodSync(socket, 0o666);
  return { stop: () => new Promise<void>(done => { for (const line of lines) line.destroy(); server.close(() => done()); }) };
}
/** For Node: the one question comes in, the answer goes out, and it ends when whoever asked closes. */
export async function answerOnce(answer: Answer, most: number): Promise<void> {
  const over = new AbortController(), ended = new Promise<void>(ok => { const end = () => { over.abort(); ok(); }; process.stdin.once('end', end).once('close', end); for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => { end(); process.stdin.destroy(); }); });
  const asked = await message(process.stdin, most);
  if (asked) { process.stdin.resume(); write(process.stdout, await answer({ ...asked, over: over.signal })); await ended; }
  await new Promise(ok => process.stdout.write('', ok));
}

export class NobodyThere extends Error {}
/** The line to one of them. Null if it took too long or nothing sensible came. How long and how large is different for each, so programs.ts says it, and asks. */
export async function askProgram(program: Program, said: unknown, bytes: Buffer[], { seconds, most, env, signal }: { seconds: number; most: number; env: { [name: string]: string }; signal?: AbortSignal | undefined }): Promise<{ answer: Message | null; close(): void }> {
  const socket = process.env[`WIBLET_${program.toUpperCase()}`];
  let to: Writable, from: Readable, close: () => void;
  if (socket) {
    const line = connect(socket);
    await new Promise<void>((ok, no) => { line.once('connect', () => ok()).once('error', () => no(new NobodyThere(program))); });
    line.on('error', () => {}); to = from = line; close = () => line.destroy();
  } else {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL(`./${program}.ts`, import.meta.url))], { stdio: ['pipe', 'pipe', 'ignore'], cwd: '/', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env } });
    child.on('error', () => {}); child.stdin.on('error', () => {});
    // It puts away what it holds, and is ended if it doesn’t.
    to = child.stdin; from = child.stdout; close = () => { child.stdin.end(); child.stdout.resume(); setTimeout(() => child.kill('SIGKILL'), 3000).unref(); };
  }
  const timer = setTimeout(close, seconds * 1000); signal?.addEventListener('abort', close, { once: true }); if (signal?.aborted) close();
  const done = () => { signal?.removeEventListener('abort', close); close(); };
  try { write(to, { said, bytes }); return { answer: await message(from, most), close: done }; } finally { clearTimeout(timer); }
}
/** Starts whichever way it was started: with a socket to answer at, or for one question. */
export async function run(answer: Answer, { most, atOnce }: { most: number; atOnce: number }): Promise<void> {
  if (!process.argv[2]) return answerOnce(answer, most).then(() => process.exit(0), () => process.exit(1));
  const { stop } = await answerAt(process.argv[2], answer, most, atOnce);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => { void stop(); setTimeout(() => process.exit(0), 500).unref(); });
}
