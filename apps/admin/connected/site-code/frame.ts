// All that the frame does which the site’s code runs behind. It starts the worker and hands the admin a line to it. No code of a site is ever in here, and
// nothing that the worker says to it is heard.
import { FAILED, HERE } from './names.ts';

/** The whole of inside.ts, as text. */
declare const WORKER: string;

const { port1, port2 } = new MessageChannel(), failed = () => parent.postMessage(FAILED, '*');
try {
  const worker = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })));
  worker.onerror = failed;
  worker.postMessage(port1, [port1]);
  parent.postMessage(HERE, '*', [port2]);
} catch { failed(); }
