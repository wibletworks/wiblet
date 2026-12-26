import { flushSync } from 'react-dom';
import { installedFormsReader, installedFormsRoute } from './installed-forms-reader.ts';
import { installedFormsTransport } from './installed-forms-transport.ts';

export const formsRoot = '#/plugins/forms?stage=test';
export const formsAt = (id?: string) => !!id && installedFormsRoute(id) !== null;

// One already authenticated management session, site and Test revision. The
// host must abort on invalidation, expiry, sign-out or loss of the event feed.
type Access = {
  actor: string;
  revision: string;
  withdrawn: AbortSignal;
  current(): boolean;
  lost(): void;
};
export function installedFormsSlot(access: Access, send?: Parameters<typeof installedFormsTransport>[3]) {
  const { actor, revision, withdrawn } = access;
  const stop = new AbortController();
  const subscribers = new Set<() => void>();
  const current = () => !!actor && /^[a-f0-9]{64}$/.test(revision) && !stop.signal.aborted && !withdrawn.aborted && access.current();
  const transport = installedFormsTransport(revision, current, () => access.lost(), send);
  const host = Object.freeze({
    revision, withdrawn: stop.signal, current,
    async read(wire: string, signal: AbortSignal) {
      try {
        return await transport.read(wire, AbortSignal.any([stop.signal, signal]));
      } catch (error) {
        // Navigating away cancels just the old view's request.
        if (!signal.aborted) close();
        throw error;
      }
    },
  });
  let advertised = false;
  const notify = () => { for (const subscriber of subscribers) subscriber(); };
  function close() {
    if (stop.signal.aborted) return;
    withdrawn.removeEventListener('abort', close);
    flushSync(() => {
      advertised = false;
      stop.abort();
      notify();
    });
  }
  withdrawn.addEventListener('abort', close, { once: true });
  async function discover() {
    if (!current()) return close();
    const reader = installedFormsReader(formsRoot, host)!;
    try {
      const result = await reader.ask({ v: 1, stage: 'test', action: 'menu' });
      if (!current() || (result as { status?: unknown })?.status !== 'ok') return close();
      advertised = true;
      notify();
    } finally { reader.close(); }
  }
  const ready = discover();
  return Object.freeze({
    actor, ready, close,
    get: () => advertised && current() ? host : null,
    subscribe: (fn: () => void) => { subscribers.add(fn); return () => { subscribers.delete(fn); }; },
  });
}
export type FormsSlot = ReturnType<typeof installedFormsSlot>;
