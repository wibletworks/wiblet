import { useEffect, useRef, useState } from 'react';
import { Card, Empty, PageHead, Said, SettingRow, Waiting } from './parts.tsx';

type Action = 'inbox' | 'read' | 'claim' | 'reconcile' | 'status' | 'pause' | 'resume';
type Item = { ref: string; read: boolean; state: string };
type Rule = { paused: boolean; revision: number };
type Result = { status: string; output?: { status: string } & Partial<Rule & { items: Item[] }> };
export interface ContactQueue {
  list(): Promise<readonly string[]>;
  call(action: Action, args: object): Promise<Result>;
}

// Mount a fresh component for each principal, stage, grant or source change.
export function ContactInbox({ queue }: { queue: ContactQueue }) {
  const [items, show] = useState<Item[]>();
  const [rule, update] = useState<Rule>();
  const [message, say] = useState('');
  const [busy, wait] = useState(true);
  const requests = useRef(new Map<string,string>());
  const [operations, discover] = useState<readonly string[]>([]);
  const may = (action: Action) => operations.includes('core_contact_review_' + action + '_v1');
  async function run(action?: Action, item?: Item) {
    wait(true); show(undefined); update(undefined); say('');
    try {
      const ask = async (name: Action, args: object) => {
        const result = await queue.call(name,args);
        if (result.status !== 'ok' || result.output?.status !== 'ok') throw Error();
        return result.output;
      };
      let note = '';
      if (action && item) {
        const input: { ref: string; request?: string } = { ref: item.ref };
        if (action === 'claim') {
          input.request = requests.current.get(item.ref) ?? crypto.randomUUID();
          requests.current.set(item.ref,input.request);
        }
        const outcome = (await ask(action,input)).items?.[0];
        if (outcome?.ref !== item.ref) throw Error();
        if (action === 'claim') requests.current.delete(item.ref);
        if (action === 'reconcile') note = outcome.state === 'linked' ? 'Link confirmed.' :
          outcome.state === 'dismissed' ? 'Review dismissed.' : 'No confirmed decision yet.';
      } else if (action && rule) await ask(action,{ expected: rule.revision });
      const names = await queue.list();
      discover(names);
      if (names.includes('core_contact_review_status_v1')) {
        const status = await ask('status',{});
        if (typeof status.paused !== 'boolean' || !status.revision) throw Error();
        update({ paused: status.paused, revision: status.revision });
        if (status.paused) return;
      }
      if (!names.includes('core_contact_review_inbox_v1')) throw Error();
      const rows = (await ask('inbox',{})).items;
      if (!rows) throw Error();
      show(rows); say(note);
    } catch {
      say('Review unavailable. Refresh to check current access and any pending change.');
    } finally { wait(false); }
  }
  useEffect(() => { void run(); }, []);
  function button(label: string, action?: Action, item?: Item) {
    if (action && !may(action)) return null;
    return <button type="button" disabled={busy} onClick={() => void run(action,item)}>{label}</button>;
  }
  return <>
    <PageHead title="Contact reviews" actions={button('Refresh reviews')} />
    <div className="wb-body"><div className="wb-column">
      <Said>{message}</Said>
      {busy && <Waiting label="Checking reviews…" />}
      {rule && <Card title={rule.paused ? 'Reviews paused' : 'Reviews active'}>
        <SettingRow title={rule.paused ? 'Resume held work only. Skipped events stay excluded.' :
          'Pause new requests and hold unfinished work.'}>
          {rule.paused ? button('Resume held reviews','resume') : button('Pause reviews','pause')}
        </SettingRow>
      </Card>}
      {items?.length === 0 && <Empty title="No pending reviews">Refresh to check for new requests.</Empty>}
      {items?.map(item => <Card key={item.ref} title={item.state === 'pending' ? 'Review requested' : 'Awaiting confirmation'}>
        <SettingRow title="Review reference"><code style={{ overflowWrap: 'anywhere' }}>{item.ref}</code></SettingRow>
        {!item.read && <SettingRow title="Unread">{button('Mark read','read',item)}</SettingRow>}
        {item.state === 'pending' ?
          <SettingRow title="Reserve this request. A separate reviewer must confirm the link.">{button('Claim review','claim',item)}</SettingRow> :
          <SettingRow title="Check the decision before repeating a change.">{button('Check decision','reconcile',item)}</SettingRow>}
      </Card>)}
    </div></div>
  </>;
}
