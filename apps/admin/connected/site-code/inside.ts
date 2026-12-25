// The program that the site’s own code runs in: a worker of its own, made by a frame that has nothing of the admin’s (frame.ts, page.ts). What it can’t
// reach is closed by that frame’s policy. It draws text and needs no document, so it has none, and whoever started it can end it at any moment.
import { answering, type Now, type Question } from './works.ts';
import type { Template } from './template.ts';

/** What comes back to a question, by its number. The first question, 0, is the code itself. `now` is no answer yet: it says what is being done. */
export type Answer = { n: number; now: Now } | { n: number; value: unknown } | { n: number; stopped: { message: string; stack: string } };

const scope = globalThis as unknown as { onmessage: ((e: { data: MessagePort }) => void) | null } & Record<string, unknown>;
const told = (error: unknown) => { const { message, stack } = Object(error) as Partial<Error>; return { message: String(message ?? error).slice(0, 2000), stack: String(stack ?? '').slice(0, 20_000) }; };

scope.onmessage = ({ data: port }) => {
  scope.onmessage = null;
  // Something that stops by itself later on, as on a timer, is the site’s own affair. It must not look as if the worker weren’t there.
  (scope.addEventListener as typeof addEventListener | undefined)?.('error', e => e.preventDefault());
  let answer: ReturnType<typeof answering>, asked = 0;
  const say = (n: number, work: () => unknown) => {
    let said: Answer;
    try { said = { n, value: work() }; } catch (error) { said = { n, stopped: told(error) }; }
    try { port.postMessage(said); } catch (error) { port.postMessage({ n, stopped: told(error) }); } // It gave something that can’t be sent, such as a function.
  };
  port.onmessage = async ({ data }: MessageEvent<Question | { n: 0; code: string }>) => {
    if (!('code' in data)) { asked = data.n; return say(asked, () => answer(data)); }
    // The policy closes all of these. Without them a page that wants one stops, as it does when it is published.
    const at = URL.createObjectURL(new Blob([data.code], { type: 'text/javascript' }));
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'BroadcastChannel', 'Worker', 'SharedWorker', 'importScripts', 'indexedDB', 'caches', 'navigator', 'postMessage', 'close']) {
      for (let of: object | null = globalThis; of; of = Object.getPrototypeOf(of) as object | null) Reflect.deleteProperty(of, name);
    }
    try { const site = await import(at) as Template; answer = answering(site, now => port.postMessage({ n: asked, now } satisfies Answer)); say(0, () => true); } catch (error) { say(0, () => { throw error; }); }
  };
};
