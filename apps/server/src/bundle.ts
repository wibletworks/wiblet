import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Message } from 'esbuild';
import type { forReact } from './react/bundle.ts';
import { NoAnswer, READS } from './room/ask.ts';
import { framed, unframed, whole } from './room/frame.ts';

/** What of a project is needed to bundle it. */
export interface Asked { at: string; entry: string; collection: Parameters<typeof forReact>[1] }
export interface Bundled { code: string; map: object; /** The project’s own files that are in it, but for pictures and fonts. */ sources: { [file: string]: string }; /** Which of the project’s own files each of them takes in directly. `unknown` are those that work out a path while they run, so nobody can say what they take. */ imports: { [file: string]: string[] }; unknown: string[] }

const SECONDS = 60, LARGEST = 200_000_000;
/**
 * Puts a project’s code together in a program of its own, because the project may be a stranger’s. That program may read this one folder and what it is made
 * of itself, starts nothing, has no environment, and ends after one answer. The bundler in it is the WebAssembly one, which has no way to a file at all:
 * the other looks for many that nobody asks it for, anywhere on the computer, and quotes from them. `bundle-inside.ts` hands it each file.
 */
export async function bundled(dir: string, asked: Asked, seconds = SECONDS): Promise<Bundled> {
  const folder = realpathSync(dir), reads = [...READS, ...['../../../internal/persistence/', '../node_modules/', '../../../node_modules/'].map(path => fileURLToPath(new URL(path, import.meta.url))), `${folder}/`];
  const child = spawn(process.execPath, ['--permission', ...reads.map(path => `--allow-fs-read=${path}`), '--max-old-space-size=512', '--liftoff-only', '--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./bundle-inside.ts', import.meta.url))], { stdio: ['pipe', 'pipe', 'ignore'], env: {}, cwd: '/' });
  const timer = setTimeout(() => child.kill('SIGKILL'), seconds * 1000);
  child.stdin.on('error', () => {}); child.on('error', () => {});
  try {
    for (const part of framed({ said: { dir: folder, ...asked }, bytes: [] })) child.stdin.write(part);
    child.stdin.end();
    const all = await whole(child.stdout, LARGEST).catch(() => null), said = all && unframed(all)?.said as Bundled | { errors: Message[] } | undefined;
    if (!said) throw new NoAnswer(`it took more than ${seconds} seconds or too much memory, or what puts it together stopped`);
    if ('errors' in said) throw said;
    return said;
  } finally { clearTimeout(timer); child.kill('SIGKILL'); }
}
