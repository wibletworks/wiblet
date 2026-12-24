import { createHash } from 'node:crypto';
import type { Body, Json } from '../src/contracts.ts';
import { same } from '../src/json.ts';
import type { ActResult, Activation, Blocker, Candidate, Comparison, Difference, FreezeRequest, FreezeResult, Intent, PageCheck, ReleaseGateway } from '../src/release-contracts.ts';
import type { MemoryDrafts } from './memory-drafts.ts';
import { pages, renderSite, type Records } from './site.ts';

type Pages = { [path: string]: string };
interface Release { id: string; records: Records; pages: Pages }
type Fixed = Omit<Candidate, 'approval' | 'approvalEnded' | 'blockers' | 'activation' | 'serving' | 'may'> & { release: Release; approval: Candidate['approval']; approvedUnder?: string; activation: Activation | null; contributors: string[] };
type Fault = 'offline' | 'lose-reply' | 'stop-before-switch';

const render = (records: Records): Pages => Object.fromEntries(pages.map(p => [p.path, renderSite(p.path, records, 'public').html]));

/** Synthetic releases to one isolated local site. Memory only, one process, not a server. */
export class MemoryReleases {
  readonly destination = { id: 'test', label: 'Test site', url: '' };
  /** Who may do what. Real roles come from the server’s own grants. */
  readonly reviewers = new Set(['Kit']);
  independent = true;
  policyVersion = 'p1';
  /** Unresolved review threads. */
  threads: Blocker[] = [];
  /** A path that keeps answering with the previous page, as a stale cache would. */
  stuck: string | null = null;
  readonly #drafts: MemoryDrafts;
  readonly #ids: string[];
  readonly #operations = new Map<string, { key: string; candidateId: string } | 'refused'>();
  readonly #candidates = new Map<string, Fixed>();
  readonly #corrected = new Map<string, { value: Json; draft: Json; releaseId: string }>();
  readonly #faults: Fault[] = [];
  #generation = 1;
  #releases = 1;
  #previous: Pages = {};
  /** The one pointer that decides what visitors get. */
  #live: Release;
  access = true;

  constructor(drafts: MemoryDrafts, served: Records) {
    this.#drafts = drafts;
    this.#ids = Object.keys(served);
    this.#live = { id: 't-1', records: structuredClone(served), pages: render(served) };
  }
  failNext(...faults: Fault[]) { this.#faults.push(...faults); }

  /** What a visitor gets. Knows nothing about drafts or candidates. */
  visit(path: string): string | null { return (path === this.stuck ? this.#previous[path] : undefined) ?? this.#live.pages[path] ?? null; }
  served(recordId: string) {
    const last = [...this.#candidates.values()].find(c => c.activation?.generation === this.#generation)?.activation;
    return { destination: this.destination, releaseId: this.#live.id, activatedAt: last?.at ?? '2026-12-21T09:00:00Z', body: this.#live.records[recordId]!,
      check: (last ? ({ matched: 'matched', failed: 'failed', 'not-checked': 'unknown' } as const)[last.check.state] : 'matched') };
  }
  records(candidateId: string, side: 'before' | 'after'): Records | null {
    const c = this.#candidates.get(candidateId);
    if (!c) return null;
    if (side === 'after') return c.release.records;
    const records = structuredClone(c.release.records);
    for (const i of c.included) records[i.recordId]![i.fieldId] = i.before;
    return records;
  }

  as(actor: string): ReleaseGateway {
    const lossy = async <T>(run: () => T): Promise<T> => {
      const fault = this.#faults.shift();
      if (fault === 'offline') throw new Error('No connection');
      if (fault === 'stop-before-switch') throw new Error('Stopped before the switch');
      const result = run();
      if (fault === 'lose-reply') throw new Error('Reply lost');
      return result;
    };
    return {
      compare: async () => this.#compare(actor),
      freeze: r => lossy(() => this.#freeze(actor, structuredClone(r))),
      candidate: async id => {
        if (!this.access) return { status: 'denied' };
        const c = this.#candidates.get(id);
        return c ? { status: 'ok', candidate: this.#read(actor, c) } : { status: 'missing' };
      },
      approve: i => lossy(() => this.#act(actor, i, 'approve')),
      activate: i => lossy(() => this.#act(actor, i, 'publish')),
      check: async ({ candidateId, generation }) => {
        const c = this.#candidates.get(candidateId);
        if (!c?.activation || c.activation.generation !== generation || generation !== this.#generation) return;
        const found: PageCheck[] = Object.keys(c.release.pages).map(path => ({ path, result: this.visit(path) === c.release.pages[path] ? 'matched' : 'different' }));
        c.activation.check = { state: found.every(p => p.result === 'matched') ? 'matched' : 'failed', at: new Date().toISOString(), pages: found };
      },
      operation: async id => {
        const op = this.#operations.get(id);
        if (!op) this.#operations.set(id, 'refused'); // Fence it: a late arrival must not surprise anyone.
        return op && op !== 'refused' ? { status: 'applied', candidateId: op.candidateId } : { status: 'not-applied' };
      },
    };
  }

  #title = (id: string, body: Body) => String(body.title ?? id);
  #compare(actor: string): Comparison {
    const differences: Difference[] = [];
    for (const id of this.#ids) {
      const { body, changedBy } = this.#drafts.current(id), live = this.#live.records[id]!;
      for (const f of Object.keys(body)) {
        if (same(body[f], live[f])) continue;
        const c = this.#corrected.get(`${id}.${f}`), by = changedBy?.[f]?.name;
        differences.push({ recordId: id, recordTitle: this.#title(id, live), fieldId: f, live: live[f]!, draft: body[f]!, ...(by ? { changedBy: by } : {}), ...(by === actor ? { mine: true as const } : by ? { others: [by] } : {}),
          ...(c && same(c.value, live[f]) && same(c.draft, body[f]) ? { corrected: { releaseId: c.releaseId } } : {}) });
      }
    }
    return structuredClone({ destination: this.destination, serving: { releaseId: this.#live.id, generation: this.#generation }, differences, blockers: this.threads,
      ...(this.reviewers.has(actor) && !this.independent ? { alone: true as const } : {}),
      records: Object.fromEntries(differences.map(d => [d.recordId, this.#live.records[d.recordId]!])) });
  }

  #blockers = (changes: { recordId: string; fieldId: string }[]) => this.threads.filter(t => changes.some(c => c.recordId === t.recordId && c.fieldId === t.fieldId));

  #freeze(actor: string, r: FreezeRequest): FreezeResult {
    const key = JSON.stringify(r), seen = this.#operations.get(r.operationId);
    if (seen) return seen !== 'refused' && seen.key === key ? { status: 'frozen', candidateId: seen.candidateId } : { status: 'changed', message: 'That request was already settled.' };
    if (r.expectedGeneration !== this.#generation) return { status: 'changed', message: `${this.destination.label} now serves ${this.#live.id}. Compare again before making a copy.` };
    const blocked = this.#blockers(r.changes);
    if (blocked.length) return { status: 'changed', message: blocked[0]!.message };
    const { differences } = this.#compare(actor);
    const records = structuredClone(this.#live.records);
    const included = r.changes.map(c => {
      const before = records[c.recordId]![c.fieldId]!;
      const title = this.#title(c.recordId, records[c.recordId]!);
      return { recordId: c.recordId, recordTitle: title, fieldId: c.fieldId, before, after: c.value, differsFromDraft: !same(c.value, this.#drafts.current(c.recordId).body[c.fieldId]) };
    }).filter(i => !same(i.before, i.after));
    if (!included.length) return { status: 'changed', message: 'Nothing here differs from what is served now.' };
    for (const i of included) records[i.recordId]![i.fieldId] = i.after;
    const built = render(records), id = `c-${this.#candidates.size + 1}`;
    const base = { releaseId: this.#live.id, generation: this.#generation };
    this.#candidates.set(id, {
      id, base, destination: this.destination, preparedBy: actor, preparedAt: new Date().toISOString(), note: r.note, included, policyVersion: this.policyVersion,
      digest: `sha256:${createHash('sha256').update(JSON.stringify({ base, destination: this.destination.id, records, pages: built })).digest('hex')}`,
      leftOut: differences.filter(d => !included.some(i => i.recordId === d.recordId && i.fieldId === d.fieldId))
        .map(d => ({ recordId: d.recordId, recordTitle: d.recordTitle, fieldId: d.fieldId, ...(d.changedBy ? { changedBy: d.changedBy } : {}) })),
      pages: pages.filter(p => built[p.path] !== this.#live.pages[p.path]),
      approval: null, activation: null, release: { id: '', records, pages: built },
      contributors: [actor, ...differences.filter(d => included.some(i => i.recordId === d.recordId && i.fieldId === d.fieldId)).flatMap(d => d.changedBy ?? [])],
    });
    this.#operations.set(r.operationId, { key, candidateId: id });
    return { status: 'frozen', candidateId: id };
  }

  #may(actor: string, c: Fixed): Candidate['may'] {
    const reviewer = this.reviewers.has(actor);
    return {
      approve: !reviewer ? 'A reviewer needs to approve this.' : this.independent && c.contributors.includes(actor) ? 'Someone who didn’t work on this change needs to approve it.' : true,
      publish: reviewer ? true : 'A publisher needs to do this.',
    };
  }
  #approval(c: Fixed): Pick<Candidate, 'approval' | 'approvalEnded'> {
    return c.approval && c.approvedUnder !== this.policyVersion ? { approval: null, approvalEnded: 'The review rules changed after this was approved.' } : { approval: c.approval };
  }
  #read(actor: string, c: Fixed): Candidate {
    const { release: _r, contributors: _c, approvedUnder: _u, ...fixed } = c;
    return structuredClone({ ...fixed, ...this.#approval(c), policyVersion: this.policyVersion, blockers: this.#blockers(c.included), serving: { releaseId: this.#live.id, generation: this.#generation }, may: this.#may(actor, c) });
  }

  #act(actor: string, i: Intent, what: 'approve' | 'publish'): ActResult {
    const key = JSON.stringify([what, i]), seen = this.#operations.get(i.operationId);
    if (seen) return seen !== 'refused' && seen.key === key ? { status: 'applied' } : { status: 'changed', message: 'That request was already settled.' };
    const c = this.#candidates.get(i.candidateId);
    if (!c || this.#may(actor, c)[what] !== true) return { status: 'denied' };
    const changed = (message: string): ActResult => ({ status: 'changed', message });
    if (i.digest !== c.digest || i.destinationId !== c.destination.id || i.expectedGeneration !== c.base.generation) return changed('This isn’t the copy you reviewed.');
    if (i.policyVersion !== this.policyVersion) return changed('The review rules changed. Look again before going on.');
    if (c.base.generation !== this.#generation) return changed(`${c.destination.label} has moved on to ${this.#live.id}.`);
    const blocked = this.#blockers(c.included);
    if (blocked.length) return changed(blocked[0]!.message);
    if (what === 'approve') {
      if (c.approval && c.approvedUnder === this.policyVersion) return changed('This is already approved.');
      c.approval = { by: actor, at: new Date().toISOString() }; c.approvedUnder = this.policyVersion;
    } else {
      if (!this.#approval(c).approval) return changed('This needs approval first.');
      this.#previous = this.#live.pages;
      this.#live = { ...c.release, id: `t-${++this.#releases}` };
      this.#generation++;
      c.activation = { operationId: i.operationId, releaseId: this.#live.id, generation: this.#generation, by: actor, at: new Date().toISOString(), check: { state: 'not-checked', pages: [] } };
      for (const x of c.included) {
        const draft = this.#drafts.current(x.recordId).body[x.fieldId]!;
        if (same(draft, x.after)) this.#corrected.delete(`${x.recordId}.${x.fieldId}`);
        else this.#corrected.set(`${x.recordId}.${x.fieldId}`, { value: x.after, draft, releaseId: this.#live.id });
      }
    }
    this.#operations.set(i.operationId, { key, candidateId: c.id });
    return { status: 'applied' };
  }
}
