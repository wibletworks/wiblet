import type { Collection, SiteContent } from '../connected/connection.ts';
import { aroundIn, siteIn } from '../connected/site-code/answers.ts';
import { LIMITS, WalledCode, type Line } from '../connected/site-code/site-code.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import { answering, type Entry, type Question } from '../connected/site-code/works.ts';

/**
 * A template without the wall, for tests of what is asked and what becomes of the answers. Everything goes through the same questions and the same checks, as
 * copies, but in this very program. What the screens read of the site is there at once, because markup is drawn only once here. `site-code.test.ts` has the wall.
 */
export class Directly extends WalledCode {
  readonly #template: Template;
  constructor(template: Template) {
    super('', on => {
      const answer = answering(template), line: Line = { onmessage: null, close: () => {}, postMessage(m) {
        const { n, ...question } = structuredClone(m) as Question; let said: object;
        try { said = { n, value: n === 0 ? true : structuredClone(answer({ n, ...question } as Question)) }; } catch (error) { said = { n, stopped: { message: String(error), stack: '' } }; }
        queueMicrotask(() => line.onmessage?.({ data: said }));
      } };
      queueMicrotask(() => on.here(line));
      return () => {};
    }, {}, template.draws);
    this.#template = template;
  }
  override whole(collections: Collection[], content: SiteContent) {
    try { const all = everything(this.#template, collections, content), { records, entries, facts } = all; return { draws: all.draws, ...siteIn(all, { entries, collections }), records, entries, collections, facts }; } catch { return null; }
  }
  override around(collections: Collection[], content: SiteContent, entry: Entry) {
    const answer = answering(this.#template), ask = { n: 1, work: 'around' as const, given: { site: 1, entry }, things: [[1, { draws: this.draws, collections, entries: content.entries, names: content.names }]] as [number, unknown][] };
    for (;;) { let r; try { r = aroundIn(answer(ask), { entries: content.entries, collections }); } catch { return null; } if (r.links) return { ...r, links: r.links }; ask.things = []; }
  }
}
export const directly = (template: unknown) => new Directly(template as Template);

/**
 * The same, and nothing comes before it is let go, as in a browser, where a frame has to be made first and each answer takes a while. Whatever a screen says too soon, or moves when more
 * is known, shows only with this. `there` is whether there is a place for the code to run in: while it is false, every try fails at once.
 */
export function later(template: unknown, { there = true, ...limits }: Partial<typeof LIMITS> & { there?: boolean } = {}): Later {
  const waiting: (() => void)[] = [], answer = answering(template as Template), place = { there }, go = () => { const all = waiting.splice(0); for (const f of all) f(); return all.length; };
  const code = new WalledCode('', on => {
    if (!place.there) { queueMicrotask(() => on.failed()); return () => {}; }
    let ended = false; const line: Line = { onmessage: null, close: () => {}, postMessage(m) {
      const question = structuredClone(m) as Question; let data: object;
      try { data = { n: question.n, value: question.n === 0 ? true : structuredClone(answer(question)) }; } catch (error) { data = { n: question.n, stopped: { message: String(error), stack: '' } }; }
      waiting.push(() => { if (!ended) line.onmessage?.({ data }); });
    } };
    waiting.push(() => { if (!ended) on.here(line); });
    return () => { ended = true; };
  }, { answer: 60_000, start: 60_000, again: 40, ...limits });
  return Object.assign(place, { code, go, async settle() { for (let quiet = 0; quiet < 3;) { await new Promise(ok => setTimeout(ok, 15)); quiet = go() ? 0 : quiet + 1; } } });
}
export interface Later { code: WalledCode; there: boolean; /** Lets go what is waiting, the place itself first, and says how much that was. */ go(): number; /** Until nothing more is asked. */ settle(): Promise<void> }
