import { fileURLToPath } from 'node:url';
import { MessageChannel, Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import type { Line, Open } from '../connected/site-code/site-code.ts';

const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('../connected/site-code/inside.ts', import.meta.url))], bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'warning' });
/** What a browser has and a thread of Node’s doesn’t: a script made of text, and a first message that comes to `onmessage`. */
const BROWSER = `const { parentPort } = require('node:worker_threads'); globalThis.Blob = class { constructor(parts) { this.all = parts.join(''); } };
URL.createObjectURL = b => 'data:text/javascript;base64,' + Buffer.from(b.all).toString('base64'); parentPort.once('message', port => globalThis.onmessage({ data: port }));`;

/** STAND-IN FOR THE FRAME. The very program that runs in the browser’s worker, in a thread. It can be ended at any moment like a worker, and there is no policy around it: that is for a real browser. */
export function threads(): { open: Open; made: { ended: boolean; sent: unknown[] }[]; end(): Promise<unknown> } {
  const made: { ended: boolean; sent: unknown[] }[] = [], all: Worker[] = [];
  return { made, end: () => Promise.all(all.map(w => w.terminate())), open: on => {
    const worker = new Worker(`${BROWSER}\n${outputFiles[0]!.text}`, { eval: true }), { port1, port2 } = new MessageChannel(), one = { ended: false, sent: [] as unknown[] };
    made.push(one); all.push(worker);
    worker.on('error', () => on.failed());
    worker.postMessage(port1, [port1]);
    const line = port2 as unknown as Line, send = line.postMessage.bind(line);
    line.postMessage = m => { one.sent.push(m); send(m); };
    worker.once('online', () => on.here(line));
    return () => { one.ended = true; void worker.terminate(); };
  } };
}
