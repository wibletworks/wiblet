/** How long to wait before asking the same again after no answer. */
export const AGAIN = 15_000;

/**
 * Asks one question at a time, for answers that take the server a moment. Whatever is wanted meanwhile waits its turn, once.
 * `ask` says whether there was an answer. Without one that question is asked again after a while, each by itself.
 */
export function inTurn(ask: (id: string) => Promise<boolean>): { want(ids: string[]): void; end(): void } {
  const due = new Set<string>(), later = new Map<string, ReturnType<typeof setTimeout>>();
  let asking = false, ended = false;
  const want = (ids: string[]) => { for (const id of ids) due.add(id); void go(); };
  const go = async () => {
    if (asking) return;
    asking = true;
    for (let id; !ended && (id = [...due][0]) !== undefined;) {
      due.delete(id); clearTimeout(later.get(id)); later.delete(id);
      const answered = await ask(id), again = id;
      if (!answered && !ended) later.set(again, setTimeout(() => { later.delete(again); want([again]); }, AGAIN));
    }
    asking = false;
  };
  return { want, end() { ended = true; later.forEach(clearTimeout); } };
}

/** Asks about several things at once, now and then. One whose last answer is still awaited is left out, so that slow answers never pile up. */
export function unlessOut(ask: (id: string) => Promise<void>): (ids: string[]) => void {
  const out = new Set<string>();
  return ids => { for (const id of ids) if (!out.has(id)) { out.add(id); void ask(id).finally(() => out.delete(id)); } };
}
