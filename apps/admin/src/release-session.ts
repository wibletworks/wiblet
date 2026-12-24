import type { RecoveryStore } from './contracts.ts';
import { readBack } from './release-status.ts';
import type { ActResult, ApproveRequest, Candidate, Intent, ReleaseGateway, Together } from './release-contracts.ts';

type What = 'approve' | 'publish';
/** The other copy an approval was for, and where that one goes. */
export interface Also { id: string; label: string }
export interface ReleaseState {
  phase: 'loading' | 'unavailable' | 'missing' | 'denied' | 'ready';
  candidate: Candidate | null;
  /** False when the last read failed, so what is shown may be out of date and nothing is offered. */
  fresh: boolean;
  doing: What | 'check' | 'settle' | null;
  /** An action was sent and its outcome isn’t known. Nothing else is offered until it is. */
  uncertain: { what: What; operationId: string; also?: Also } | null;
  /** Approved in the same act as this one, from this screen. Afterwards the server no longer says which it was. */
  also: Also | null;
  /** Why the last action didn’t happen. */
  refusal: string | null;
}
export interface ReleaseCan { approve: boolean; publish: boolean; check: boolean; rebuild: boolean }

export interface ReleaseSessionOptions {
  candidateId: string;
  gateway: ReleaseGateway;
  /** Remembers an action whose reply never came, so a reload can ask about it. */
  recovery?: RecoveryStore;
  newId?: () => string;
}

/** Follows one fixed copy. It sends an action once; if the reply is lost it asks what happened instead of repeating it. */
export class ReleaseSession {
  readonly #o: ReleaseSessionOptions;
  readonly #listeners = new Set<() => void>();
  #state: ReleaseState = { phase: 'loading', candidate: null, fresh: false, doing: null, uncertain: null, also: null, refusal: null };
  #closed = false;
  #asked = 0;
  #answered = 0;
  /** The latest read already out when access was last refused. */
  #refusedAt = 0;

  constructor(options: ReleaseSessionOptions) { this.#o = options; }

  get = () => this.#state;
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  close(): void { this.#closed = true; }

  async open(): Promise<void> {
    // Before anything can fail: a person must never be told nothing happened while this is open.
    const kept = this.#kept();
    // The same question keeps its place, so an answer already on its way still settles it.
    if (kept && kept.operationId !== this.#state.uncertain?.operationId) this.#set({ uncertain: kept });
    await this.refresh();
    if (this.#state.phase === 'ready') await this.settle();
  }

  async refresh(): Promise<void> {
    const turn = ++this.#asked;
    const r = await this.#o.gateway.candidate(this.#o.candidateId).catch(() => null);
    if (turn < this.#answered) return; // A later read has answered. An older one could bring back what has since been taken away.
    // Asked before access was refused, so it says what was true for them then. Ask afresh.
    if (r && r.status !== 'denied' && turn <= this.#refusedAt) return this.refresh();
    if (r?.status === 'denied') this.#refusedAt = this.#asked;
    if (r) this.#answered = turn; // No answer settles nothing, so an earlier denial must still count.
    // Getting no answer doesn’t give access back, so a denial stands.
    if (!r) this.#set({ fresh: false, phase: this.#state.candidate ? 'ready' : this.#state.phase === 'denied' ? 'denied' : 'unavailable' });
    else if (r.status === 'ok') this.#set({ phase: 'ready', candidate: r.candidate, fresh: true });
    else this.#set({ phase: r.status, candidate: null, fresh: false, refusal: null });
  }

  /** What may be offered now. The server decides again when the action arrives. */
  can(): ReleaseCan {
    const { candidate: c, fresh, doing, uncertain } = this.#state;
    if (!c || !fresh || doing || uncertain || !c.serving) return { approve: false, publish: false, check: false, rebuild: false };
    const onBase = c.serving.generation === c.base.generation;
    const open = onBase && !c.activation && !c.blockers.length;
    return {
      approve: open && !c.approval && c.may.approve === true,
      publish: open && !!c.approval && c.may.publish === true,
      // Once a check has finished with no page to read, another can’t find out more.
      check: !!c.activation && c.serving.generation === c.activation.generation && !readBack(c.activation.check, c.pages).nothing,
      // What a restore brings back isn’t a list of changes to pick from, so it starts again from the history. What came from another stage starts again there.
      rebuild: !onBase && !c.activation && !c.restores && !c.brings && c.included.length > 0,
    };
  }

  /** `also`: another copy with the same pages, exactly as this person saw it. Both are approved, or neither. */
  async approve(also?: Together): Promise<void> { if (this.can().approve) await this.#act('approve', also); }

  async publish(): Promise<void> { if (this.can().publish) await this.#act('publish'); }

  /**
   * Approves and publishes in one act, for one person who may do both. Each is an ordinary action of its own, so each is checked and recorded,
   * and the second is sent only once this copy’s approval has been read back. Anything unexpected leaves the copy where it got to.
   */
  async publishNow(): Promise<void> {
    if (this.#state.candidate?.may.publish === true) await this.approve();
    if (!this.#state.refusal) await this.publish();
  }

  async #firstCheck(): Promise<void> { if (this.#state.candidate?.activation?.check.state === 'not-checked') await this.check(); }

  /** Reads the published pages back. Changes nothing visitors get. */
  async check(): Promise<void> {
    if (!this.can().check) return;
    const { id, activation } = this.#state.candidate!;
    this.#set({ doing: 'check', refusal: null });
    const done = await this.#o.gateway.check({ candidateId: id, generation: activation!.generation }).then(() => true, () => false);
    await this.refresh();
    this.#set({ doing: null, refusal: done ? null : 'The check didn’t finish. The copy is still published; only the check needs doing again.' });
  }

  /** Reads the copy again now and then, and asks about a lost reply, without anything on screen moving until there is news. */
  async look(): Promise<void> {
    if (this.#state.doing) return;
    await this.refresh();
    if (this.#state.phase === 'ready') await this.settle(true);
  }

  /** Finds out what happened to an action whose reply was lost. */
  async settle(quietly = false): Promise<void> {
    const { uncertain, doing } = this.#state;
    if (!uncertain || doing) return;
    if (!quietly) this.#set({ doing: 'settle' }); // Someone waits for this answer, so say that it is being asked.
    const r = await this.#o.gateway.operation(uncertain.operationId).catch(() => null);
    if (this.#state.uncertain !== uncertain) return; // Another question about it was answered first.
    if (!r || r.status === 'unknown') return quietly ? undefined : this.#set({ doing: null });
    this.#forget();
    await this.refresh();
    if (this.#state.uncertain !== uncertain) return; // And again: something new may have been sent since.
    this.#set({ doing: null, uncertain: null, ...(r.status === 'applied' && uncertain.also ? { also: uncertain.also } : {}), refusal: r.status === 'applied' ? null : this.#undone(uncertain.what, uncertain.also) });
    await this.#firstCheck();
  }

  async #act(what: What, also?: Together): Promise<void> {
    const c = this.#state.candidate!;
    const intentFor = (c: Pick<Candidate, 'id' | 'digest' | 'destination' | 'base' | 'policyVersion'>): Intent => ({
      operationId: (this.#o.newId ?? (() => crypto.randomUUID()))(), candidateId: c.id, digest: c.digest,
      destinationId: c.destination.id, expectedGeneration: c.base.generation, policyVersion: c.policyVersion,
    });
    const intent: ApproveRequest = { ...intentFor(c), ...(also ? { also: intentFor(also) } : {}) };
    // One act, so asking about either of the two tells about both.
    const uncertain = { what, operationId: intent.operationId, ...(also ? { also: { id: also.id, label: also.destination.label } } : {}) };
    try { this.#o.recovery?.store(this.#o.candidateId, JSON.stringify(uncertain)); } catch { /* The server still has the operation. */ }
    this.#set({ doing: what, refusal: null });
    const { gateway } = this.#o;
    const r: ActResult | null = await (what === 'approve' ? gateway.approve(intent) : gateway.activate(intent)).catch(() => null);
    if (!r) {
      this.#set({ doing: null, uncertain });
      return this.settle();
    }
    this.#forget();
    await this.refresh();
    this.#set({ doing: null, ...(r.status === 'applied' && uncertain.also ? { also: uncertain.also } : {}), refusal: r.status === 'applied' ? null : r.status === 'changed' ? (this.#state.candidate ? r.message : this.#undone(what, uncertain.also)) : 'You don’t have permission to do that now.' });
    if (r.status === 'applied') await this.#firstCheck();
  }

  /** Says it didn’t happen without the server’s reason, which can quote a copy this person may no longer see. */
  #undone(what: What, also?: Also): string {
    return what === 'publish' ? `The copy wasn’t published. ${this.#state.candidate?.destination.label ?? 'The destination'} was left as it was.` : also ? 'Neither approval was recorded.' : 'The approval wasn’t recorded.';
  }
  #forget(): void { try { this.#o.recovery?.clear(this.#o.candidateId); } catch { /* Asking about it again is harmless. */ } }
  #kept(): ReleaseState['uncertain'] {
    try {
      const k = JSON.parse(this.#o.recovery?.load(this.#o.candidateId) || 'null') as ReleaseState['uncertain'];
      return k && typeof k.operationId === 'string' && (k.what === 'approve' || k.what === 'publish') && (k.also === undefined || typeof k.also?.id === 'string' && typeof k.also.label === 'string') ? k : null;
    } catch { return null; }
  }
  #set(next: Partial<ReleaseState>): void {
    if (this.#closed) return;
    this.#state = { ...this.#state, ...next };
    for (const l of [...this.#listeners]) l();
  }
}
