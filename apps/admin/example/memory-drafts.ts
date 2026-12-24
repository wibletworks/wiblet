import type { Body, Draft, DraftGateway, ReadResult, SaveRequest, SaveResult } from '../src/contracts.ts';
import { same } from '../src/json.ts';

type Fault = 'offline' | 'lose-reply';

/** Synthetic stand-in for the storage contract in internal/persistence. Memory only, one process, not a server. */
export class MemoryDrafts {
  /** One entry per edit; each edit is its own receipt. */
  readonly edits = new Map<string, { actor: string; operationId: string; base: number; body: Body; /** What the sender named. `body` also holds what they couldn’t see. */ asked: Body }[]>();
  readonly #first = new Map<string, Body>();
  readonly #faults: Fault[] = [];
  offline = false;
  access: 'write' | 'read' | 'none' = 'write';
  /** Fields one person can’t see, or can see but not change. */
  readonly limits = new Map<string, { hidden?: string[]; locked?: string[] }>();
  latency = 0;
  validate: (body: Body) => { [fieldId: string]: string } | null = () => null;

  constructor(records: { [draftId: string]: Body }) {
    for (const [id, body] of Object.entries(records)) {
      this.#first.set(id, body);
      this.edits.set(id, []);
    }
  }
  /** Make the next call fail once, before or after it takes effect. */
  failNext(...faults: Fault[]) { this.#faults.push(...faults); }

  /** The whole draft, whoever may see it. */
  current(draftId: string): Draft {
    const edits = this.edits.get(draftId)!;
    const changedBy: NonNullable<Draft['changedBy']> = {};
    let body = this.#first.get(draftId)!;
    for (const edit of edits) {
      for (const f of Object.keys(edit.body)) if (!same(edit.body[f], body[f])) changedBy[f] = { name: edit.actor };
      body = edit.body;
    }
    return structuredClone({ draftId, revision: edits.length, body, changedBy });
  }

  as(actor: string): DraftGateway {
    return {
      read: draftId => this.#call(() => this.#read(actor, draftId)),
      save: request => this.#call(() => this.#save(actor, structuredClone(request))),
    };
  }

  async #call<T>(run: () => T): Promise<T> {
    if (this.latency) await new Promise(r => setTimeout(r, this.latency));
    const fault = this.offline ? 'offline' : this.#faults.shift();
    if (fault === 'offline') throw new Error('No connection');
    const result = run();
    if (fault === 'lose-reply') throw new Error('Reply lost');
    return result;
  }
  #may(actor: string) {
    const { hidden = [], locked = [] } = this.limits.get(actor) ?? {};
    return { see: (f: string) => !hidden.includes(f), change: (f: string) => this.access === 'write' && !hidden.includes(f) && !locked.includes(f) };
  }
  #read(actor: string, draftId: string): ReadResult {
    if (this.access === 'none') return { status: 'denied' };
    if (!this.edits.has(draftId)) return { status: 'missing' };
    const { see, change } = this.#may(actor), { revision, body, changedBy } = this.current(draftId);
    const seen = pick(body, see);
    return { status: 'ok', draft: { draftId, revision, body: seen, readOnly: Object.keys(seen).filter(f => !change(f)), changedBy: pick(changedBy!, see) } };
  }
  #save(actor: string, r: SaveRequest): SaveResult {
    if (this.access !== 'write') return { status: 'denied' };
    const edits = this.edits.get(r.draftId);
    if (!edits) return { status: 'missing' };
    // The same order as save_draft in internal/persistence, so the same request gets the same answer.
    const { see, change } = this.#may(actor), now = this.current(r.draftId).body;
    if (!Object.keys(r.body).every(see) || !Object.keys(now).some(change)) return { status: 'denied' };
    const receipt = edits.findIndex(e => e.actor === actor && e.operationId === r.operationId);
    if (receipt >= 0) {
      const e = edits[receipt]!;
      if (e.base !== r.baseRevision || !same(e.asked, r.body)) return { status: 'mismatch' };
      const before = edits[receipt - 1]?.body ?? this.#first.get(r.draftId)!;
      return changes(r.body, before).every(change) ? { status: 'saved', revision: receipt + 1 } : { status: 'denied' };
    }
    if (r.baseRevision !== edits.length || Object.keys(now).some(f => see(f) && !Object.hasOwn(r.body, f))) return { status: 'stale' };
    if (!changes(r.body, now).every(change)) return { status: 'denied' };
    const issues = this.validate(r.body);
    if (issues) return { status: 'invalid', issues };
    edits.push({ actor, operationId: r.operationId, base: r.baseRevision, body: { ...now, ...r.body }, asked: r.body });
    return { status: 'saved', revision: edits.length };
  }
}

const pick = <T>(from: { [f: string]: T }, keep: (f: string) => boolean) => Object.fromEntries(Object.entries(from).filter(([f]) => keep(f)));
const changes = (body: Body, before: Body) => Object.keys(body).filter(f => !same(body[f], before[f]));
