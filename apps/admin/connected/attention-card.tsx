import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { when } from './when.ts';
import type { Action, Command, View } from '../../../internal/operations/attention.ts';

export const title = {
  open:'External job needs review', requested:'Review requested', acknowledged:'Review acknowledged',
  handled:'Handled elsewhere', confirmed:'Job confirmation received',
};
const labels = { request:'Request review', acknowledge:'Acknowledge review', handled:'Record as handled elsewhere' };
/** By this browser's clock, like every other time in the Workbench. */
export const At = ({ ms }: { ms: number }) => <time dateTime={new Date(ms).toISOString()}>{when(new Date(ms).toISOString())}</time>;
type Change = Exclude<Action,'status'>;
type Props = {
  view: View | null; busy: boolean;
  refresh(): void;
  change(action: Change, command: Command): void;
};

// Parent discards the prior view when the session, ticket or grant changes.
// A missing response offers only a read. Never repeat a write on a timeout.
export function AttentionCard({ view, busy, refresh, change }: Props) {
  if (!view) return <section aria-label="Test review">
    <p role="status">Review unavailable. Check the current record before taking any action.</p>
    <button className="wb-button" disabled={busy} type="button" onClick={refresh}>Check again</button>
  </section>;
  const control = (action: Change) => <button className="wb-button" type="button" disabled={busy}
    onClick={() => change(action,{ resource:view.resource, version:view.version, request:crypto.randomUUID() })}>
    {labels[action]}
  </button>;
  return <section aria-label="Test review" aria-busy={busy}>
    <h3>{title[view.phase]}</h3>
    <p role="status">{view.evidence === 'unknown' ? 'The job outcome is unknown.' : 'The job was confirmed.'}
      {' '}Delivery is unverified. Do not send again.</p>
    <dl>
      <dt>Test review</dt><dd>{view.resource}</dd>
      <dt>Last evidence</dt><dd><At ms={view.observed} />{view.freshness === 'stale' && ' · Stale'}</dd>
      <dt>Responsible role</dt><dd>{view.review === 'closed' ? 'Review closed' :
        view.review === 'duty-owner' ? 'Duty owner · Overdue' : 'Operations'}</dd>
      {view.review !== 'closed' && <><dt>Review by</dt><dd><At ms={view.deadline} /></dd></>}
    </dl>
    <button className="wb-button" type="button" onClick={refresh} disabled={busy}>Check again</button>
    {view.next.includes('request') && control('request')}
    {view.next.includes('acknowledge') && control('acknowledge')}
    {view.next.includes('handled') && <details>
      <summary>Close this review</summary>
      <p>Confirm someone handled this outside Wiblet. Closing the review leaves the original job unchanged.</p>
      {control('handled')}
    </details>}
  </section>;
}

type ReadOrChange = (action: Action, input: Command | Record<string,never>) => Promise<View | null>;
type Snapshot = Pick<Props,'view' | 'busy'>;

// One controller per authorised resource and session. Never automatically
// retry a command, even if the response was lost after commit.
export function reviewSession(resource: string, run: ReadOrChange) {
  let latest: Snapshot = { view:null,busy:false };
  let turn = 0;
  const listeners = new Set<() => void>();
  function set(next: Snapshot) {
    latest = next;
    for (const listener of listeners) listener();
  }
  async function send(action: Action, command?: Command) {
    if (latest.busy) return;
    if (action !== 'status' && (!command || command.resource !== resource ||
      command.version !== latest.view?.version || !latest.view.next.includes(action))) return;
    const mine = ++turn;
    set({ view:null,busy:true });
    try {
      const view = await run(action, command ?? {});
      if (mine !== turn) return;
      set({ view:view?.resource === resource && view.stage === 'test' ? view : null, busy:false });
    } catch {
      if (mine === turn) set({ view:null,busy:false });
    }
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    snapshot: () => latest, refresh: () => send('status'),
    change: (action: Change, command: Command) => send(action,command),
    invalidate() { turn++; set({ view:null,busy:false }); },
  };
}

export function AttentionPanel({ resource, run, session }: { resource:string; run:ReadOrChange; session:string }) {
  const controller = useMemo(() => reviewSession(resource,run), [resource,run,session]);
  const state = useSyncExternalStore(controller.subscribe,controller.snapshot,controller.snapshot);
  const box = useRef<HTMLDivElement>(null), pressed = useRef(false);
  useEffect(() => {
    void controller.refresh();
    return () => controller.invalidate();
  },[controller]);
  // The button that was pressed is gone when the answer comes. Keep the keyboard and a screen reader here.
  useEffect(() => {
    if (pressed.current) box.current?.focus();
    if (!state.busy) pressed.current = false;
  },[state.busy]);
  const press = (act: () => Promise<void>) => { pressed.current = true; void act(); };
  return <div ref={box} tabIndex={-1}>{state.busy ? <p role="status">Checking the Test review…</p> :
    <AttentionCard {...state} refresh={() => press(controller.refresh)}
      change={(action,command) => press(() => controller.change(action,command))} />}</div>;
}
