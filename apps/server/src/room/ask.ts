import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import type { Duplex, Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { framed, unframed, whole, type Message } from './frame.ts';

// Asks for something that takes a site’s own code. That code never runs in the program that asks, which has the passwords and the right to publish.

/** How long one question may take if whoever asks doesn’t say less, how much memory it may use, and how large its answer may be. */
export const LIMITS = { seconds: 30, memory: 384, answer: 400_000_000 };
/** In seconds, for whoever typed a command. */
export const LONGEST = 600;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** All that it can read. A checkout’s private files are in none of these, and neither is an installation’s. */
export const READS = ['../', '../../package.json', '../../../admin/src/', '../../../admin/connected/words.ts', '../../../admin/package.json', '../../../../internal/publishing/', '../../../../internal/files/', '../../../../internal/bridge/'].map(at);

/** The site’s code stopped. `stack` has the place in it, and the words can quote what someone wrote. */
export class Stopped extends Error {
  loading: boolean;
  /** What the error itself brought: how to put it right, and as its cause another line that it is about. */
  fix?: string;
  constructor({ message, stack, fix, cause }: Told, loading: boolean) { super(String(message)); this.stack = String(stack); this.loading = loading; if (typeof fix === 'string') this.fix = fix; if (typeof cause === 'string') this.cause = Object.assign(new Error(), { stack: cause }); }
}
/** An error as it can be written down. */
export interface Told { message: string; stack: string; fix?: string; cause?: string }
/** It took too long or too much memory, or nothing sensible came back. */
export class NoAnswer extends Error {}
/** It took too long, or too much memory. */
export class Ended extends NoAnswer {}

/** The program itself. `draw.ts` starts the same one, in a container that has no network. */
export function room(seconds = LIMITS.seconds) {
  const child = spawn(process.execPath, ['--permission', ...READS.map(path => `--allow-fs-read=${path}`), `--max-old-space-size=${LIMITS.memory}`, '--disable-warning=ExperimentalWarning', at('./inside.ts')], { stdio: ['pipe', 'pipe', 'ignore'], env: {}, cwd: '/' });
  const timer = setTimeout(() => child.kill('SIGKILL'), seconds * 1000);
  child.on('exit', () => clearTimeout(timer)).on('error', () => clearTimeout(timer));
  child.stdin?.on('error', () => {}); // It ended first. What it said, or didn’t, is what counts.
  return child;
}
/** `codes` are the site’s modules, whole. They run there and nowhere else. With Docker, WIBLET_DRAW is where the container that draws answers. */
export async function ask<T>(work: string, codes: string[], given: unknown, seconds = LIMITS.seconds): Promise<{ value: T; bytes: Buffer[] }> {
  const question: Message = { said: { work, given }, bytes: codes.map(code => Buffer.from(code)) }, socket = process.env.WIBLET_DRAW;
  let all: Buffer | null;
  if (socket) {
    const until = Date.now() + seconds * 1000, line = await reach(socket), left = Math.max(1, until - Date.now()), ended = () => line.destroy(), timer = setTimeout(ended, left);
    const wait = Buffer.alloc(4); wait.writeUInt32BE(left); line.write(wait);
    try { all = await exchange(line, line, question).catch(() => null); } finally { clearTimeout(timer); ended(); }
  } else {
    const child = room(seconds);
    try { all = child.stdin && child.stdout ? await exchange(child.stdin, child.stdout, question) : null; } finally { child.kill('SIGKILL'); }
  }
  const answer = all && unframed(all), said = answer?.said as { value?: T; stopped?: Told; loading?: boolean } | undefined;
  if (said?.stopped) throw new Stopped(said.stopped, said.loading === true);
  if (!said || !('value' in said)) throw new Ended(`it took more than ${seconds} seconds or too much memory, or it ended by itself`);
  return { value: said.value as T, bytes: answer!.bytes };
}
/** It starts with the rest, so for a moment it may not be there yet. */
async function reach(socket: string): Promise<Duplex> {
  for (let left = 10; ; left--) {
    const line = connect({ path: socket, allowHalfOpen: true });
    if (await new Promise<boolean>(ok => { line.once('connect', () => ok(true)).once('error', () => ok(false)); })) return line.on('error', () => {});
    if (!left) throw new NoAnswer('the program that draws pages doesn’t answer');
    await new Promise(ok => setTimeout(ok, 200));
  }
}
function exchange(to: Writable, from: Readable, question: Message): Promise<Buffer | null> {
  for (const part of framed(question)) to.write(part);
  to.end();
  return whole(from, LIMITS.answer);
}
