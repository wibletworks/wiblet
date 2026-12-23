import type { Body, Draft, DraftGateway, ReadResult, SaveRequest, SaveResult } from '../src/contracts.ts';
import { same } from '../src/json.ts';

type Fault = 'offline' | 'lose-reply';

/** Synthetic stand-in for the storage contract in internal/persistence. Memory only, one process, not a server. */
export class MemoryDrafts {
  /** One entry per edit; each edit is its own receipt. */
  readonly edits = new Map<string, { actor: string; operationId: string; base: number; body: Body }[]>();
  readonly #first = new Map<string, Body>();
  readonly #faults: Fault[] = [];
  offline = false;
  access: 'write' | 'read' | 'none' = 'write';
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
      read: draftId => this.#call(() => this.#read(draftId)),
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
  #read(draftId: string): ReadResult {
    if (this.access === 'none') return { status: 'denied' };
    return this.edits.has(draftId) ? { status: 'ok', draft: this.current(draftId) } : { status: 'missing' };
  }
  #save(actor: string, r: SaveRequest): SaveResult {
    if (this.access !== 'write') return { status: 'denied' };
    const edits = this.edits.get(r.draftId);
    if (!edits) return { status: 'missing' };
    const receipt = edits.findIndex(e => e.actor === actor && e.operationId === r.operationId);
    if (receipt >= 0) {
      const e = edits[receipt]!;
      return e.base === r.baseRevision && same(e.body, r.body) ? { status: 'saved', revision: receipt + 1 } : { status: 'mismatch' };
    }
    if (r.baseRevision !== edits.length) return { status: 'stale' };
    const issues = this.validate(r.body);
    if (issues) return { status: 'invalid', issues };
    edits.push({ actor, operationId: r.operationId, base: r.baseRevision, body: r.body });
    return { status: 'saved', revision: edits.length };
  }
}
