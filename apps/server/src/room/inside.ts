// The program that a site’s own code runs in, started anew for each question and ended after it. It has no environment, reads no file but the
// ones it is made of, starts no program, and once the code is there nothing more can be imported. `ask.ts` starts it. What it answers is
// checked by whoever asked, because the site’s code could have written it.
import { readFileSync, writeSync } from 'node:fs';
import { registerHooks } from 'node:module';
import type { Told } from './ask.ts';
import { framed, unframed, type Message } from './frame.ts';
import { works, type Site } from './works.ts';

const node = process as unknown as { reallyExit(code: number): never }, end = node.reallyExit.bind(process) as (code: number) => never;
/** Straight to the pipes. Node’s own `stdin` and `stdout` are sockets, and whoever gets hold of one can make another. */
const say = (message: Message): never => { for (const part of framed(message)) for (let at = 0; at < part.length;) at += writeSync(1, part, at); return end(0); };

const { said, bytes = [] } = unframed(readFileSync(0)) ?? {}, { work, given } = said as { work: string; given: unknown };
// Two can be the same. Each has a name of its own that can be asked for once, looked up with nothing that a page could have replaced.
const codes = bytes.map(String), addresses = codes.map(code => `site:${codes.indexOf(code)}`), wanted: { [address: string]: string | undefined } = Object.create(null);
addresses.forEach((address, i) => { wanted[address] = codes[i]; });
registerHooks({
  resolve(name) {
    if (wanted[name] === undefined) throw new Error('A page can’t import anything'); // Also something that is put together while it runs.
    return { url: name, format: 'module', shortCircuit: true };
  },
  load(address) { const source = wanted[address]!; wanted[address] = undefined; return { format: 'module', source, shortCircuit: true }; },
});
// Node’s own functions still hold `process`, and could hand it to a page that listens in. So nothing stays on it that does anything outside, and a
// page can’t put a listener where everything would find it.
for (const name of ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen', 'mainModule', 'stdin', 'stdout', 'stderr', 'openStdin', '_getActiveHandles', '_getActiveRequests', '_rawDebug',
  'execve', 'kill', '_kill', '_debugProcess', '_debugEnd', 'reallyExit', 'exit', 'abort', 'chdir', 'umask', 'loadEnvFile', 'report', 'send', 'channel', 'disconnect']) Reflect.defineProperty(process, name, { value: undefined });
Object.preventExtensions(Object.prototype);
// Drawing needs none of these, and each is a way to something outside. What `console` says would be nobody’s to read, and it leads to a socket too.
for (const name of ['process', 'fetch', 'Request', 'Response', 'Headers', 'FormData', 'WebSocket', 'EventSource', 'CloseEvent', 'BroadcastChannel', 'MessageChannel', 'MessagePort', 'navigator', 'localStorage', 'sessionStorage', 'Storage']) delete (globalThis as Record<string, unknown>)[name];
const quiet = () => {};
Object.defineProperty(globalThis, 'console', { value: Object.freeze(Object.fromEntries(['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table', 'assert', 'group', 'groupEnd', 'time', 'timeEnd', 'count'].map(n => [n, quiet]))), configurable: false, writable: false });

const loaded = new Map<string, Site>();
try { for (const address of new Set(addresses)) loaded.set(address, await import(address)); } catch (error) { say({ said: { stopped: told(error), loading: true }, bytes: [] }); }
try { const { value, bytes: out = [] } = await works[work]!(addresses.map(a => loaded.get(a)!), given, codes); say({ said: { value }, bytes: out }); } catch (error) { say({ said: { stopped: told(error) }, bytes: [] }); }

/** Enough to find the line. Whoever asked decides whether anyone is told the words, which can quote what someone wrote. */
function told(error: unknown): Told {
  const { message, stack, fix, cause } = Object(error) as Error & { fix?: unknown }, short = (text: unknown, most: number) => String(text ?? '').slice(0, most);
  return { message: short(message ?? error, 2000), stack: short(stack, 20_000), ...(typeof fix === 'string' ? { fix: short(fix, 2000) } : {}), ...(cause instanceof Error ? { cause: short(cause.stack, 20_000) } : {}) };
}
