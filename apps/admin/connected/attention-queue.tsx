import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Empty, PageHead, Row, Rows, Waiting } from '../src/ui/parts.tsx';
import { AttentionPanel, At, title } from './attention-card.tsx';
import './attention.css';
import type { Action, Command, View } from '../../../internal/operations/attention.ts';

export type Desk = {
  list(): Promise<View[] | null>;
  run(resource: string, action: Action, input: Command | Record<string,never>): Promise<View | null>;
};

/** The route in apps/server/src/attention-host/route.ts. A lost answer and a refusal are both `null`: look again. */
export function reviewDesk(ask: typeof fetch = fetch): Desk {
  async function post(path: string, body: object): Promise<{ reviews?: View[]; review?: View } | null> {
    try {
      const answer = await ask('/api/reviews/' + path, { method:'POST', headers:{ 'content-type':'application/json' },
        body:JSON.stringify(body), cache:'no-store' });
      const found = answer.ok ? await answer.json() as { status?: string; reviews?: View[]; review?: View } : null;
      return found?.status === 'ok' ? found : null;
    } catch { return null; }
  }
  return {
    async list() { const found = await post('list',{}); return found && Array.isArray(found.reviews) ? found.reviews : null; },
    async run(resource,action,input) { return (await post(action,{ ...input,resource }))?.review ?? null; },
  };
}

/** What waits for someone, the most urgent first, and one of them open. `session` changes with the person or their rights. */
export function AttentionQueue({ desk, session }: { desk: Desk; session: string }) {
  const [found, setFound] = useState<View[] | null | 'asking'>('asking');
  const [open, setOpen] = useState<string>();
  const turn = useRef(0), back = useRef(false), box = useRef<HTMLDivElement>(null);
  const look = useCallback(async () => {
    const mine = ++turn.current;
    setFound('asking');
    const list = await desk.list().catch(() => null);
    if (mine === turn.current) setFound(list);
  },[desk]);
  useEffect(() => {
    setOpen(undefined);
    void look();
    return () => { turn.current++; };
  },[look,session]);
  const run = useCallback(async (action: Action, input: Command | Record<string,never>) => open ? desk.run(open,action,input) : null,[desk,open]);
  useEffect(() => { if (back.current) box.current?.focus(); back.current = open !== undefined; },[open]);
  const again = <button className="wb-button" type="button" disabled={found === 'asking'} onClick={() => { box.current?.focus(); void look(); }}>Check again</button>;
  return <div ref={box} tabIndex={-1}>
    <PageHead title="Needs review" actions={open
      ? <button className="wb-button" type="button" onClick={() => { setOpen(undefined); void look(); }}>All reviews</button> : again} />
    <div className={open ? 'wb-column wb-review' : 'wb-column'}>{open ? <AttentionPanel key={open} resource={open} session={session} run={run} />
      : found === 'asking' ? <Waiting label="Checking what needs review…" />
      : !found ? <Empty title="Reviews unavailable">You may be signed out or no longer have access. Nothing was changed.</Empty>
      : !found.length ? <Empty title="Nothing needs review">Jobs on Test whose outcome is unknown appear here.</Empty>
      : <Rows label="Open" count={found.length}>{found.map(view => <Row key={view.resource} title={title[view.phase]}
        detail={<>{view.review === 'duty-owner' ? 'Duty owner · Overdue since ' : 'Operations · Review by '}<At ms={view.deadline} /></>}
        actions={<button className="wb-button" type="button" aria-label={`Open review ${view.resource.slice(0,8)}`}
          onClick={() => setOpen(view.resource)}>Open</button>} />)}</Rows>}</div>
  </div>;
}

/** One empty slot in a signed-in Workbench. Take it down before the person, their session or their rights change. */
export function mountAttentionQueue(slot: HTMLElement, session: string, desk: Desk = reviewDesk()) {
  if (!session || slot.childNodes.length) throw Error('Expected an empty review slot');
  const root = createRoot(slot);
  let active = true;
  const held: Desk = {
    async list() { const list = active ? await desk.list() : null; return active ? list : null; },
    async run(resource,action,input) {
      const view = active ? await desk.run(resource,action,input) : null;
      return active && view?.stage === 'test' && view.resource === resource ? view : null;
    },
  };
  root.render(<AttentionQueue desk={held} session={session} />);
  return () => { if (active) { active = false; root.unmount(); } };
}
