import { useEffect, useRef, useState } from 'react';
import { contactTool as operation, type Action, type Result } from '../../../../internal/plugin/contact-contract.mts';
import { Card, Empty, PageHead, Said, SettingRow, Status, Waiting } from './parts.tsx';
import { Either } from './plugin-parts.tsx';

export interface Directory {
  stage: 'dev' | 'test';
  operations: string[];
  call(operation: string, args: object): Promise<Result>;
}


// The shell must remount on actor, scope or permission change. A page never receives the underlying host.
export function Contacts({ directory }: { directory: Directory }) {
  const pending = useRef<{ request: string; action: Action; args: object } | null>(null);
  const [query, search] = useState('');
  const [state, filter] = useState('active');
  const [offset, page] = useState(0);
  const [ref, open] = useState('');
  const [result, show] = useState<Result>();
  const [reload, refresh] = useState(0);
  const [busy, saving] = useState(false);
  const [message, say] = useState('');
  const may = (action: Action) => directory.operations.includes(operation(action));
  useEffect(() => {
    let current = true;
    show(undefined);
    directory.call(operation(ref ? 'read' : 'list'), ref ? { ref } : { query, state, offset })
      .then(value => { if (current) show(value); }, () => { if (current) show({ status: 'unavailable' }); });
    return () => { current = false; };
  }, [directory, ref, query, state, offset, reload]);

  const person = result?.status === 'ok' && 'person' in result ? result.person : null;
  const rows = result?.status === 'ok' && 'rows' in result ? result : null;
  function button(label: string, click: () => void) {
    return <button className="wb-button" type="button" disabled={busy} onClick={click}>{label}</button>;
  }
  async function submit(action: Action, args: object) {
    if (busy) return;
    const last = pending.current;
    if (last && (last.action !== action || JSON.stringify(last.args) !== JSON.stringify(args))) {
      say('Retry the pending change before starting another one.');
      return;
    }
    const attempt = last ?? { request: crypto.randomUUID(), action, args };
    pending.current = attempt;
    saving(true);
    say('');
    try {
      const answer = await directory.call(operation(action), { ...attempt.args, request: attempt.request });
      if (answer.status !== 'saved' && answer.status !== 'not-applied' && answer.status !== 'invalid' &&
        answer.status !== 'stale' && answer.status !== 'mismatch') {
        // A previous attempt may already have committed. A read refresh cannot settle that.
        show({ status: 'unavailable' });
        say('The change is still unconfirmed. Retry when access returns.');
        return;
      }
      pending.current = null;
      if (answer.status === 'saved') {
        if (action === 'create') { search(''); filter('active'); page(0); }
        if (action === 'archive') open('');
        else if (may('read')) open(answer.ref);
        refresh(n => n + 1);
      } else if (answer.status === 'invalid') say('Check the value and try again.');
      else if (answer.status === 'not-applied') say('No change was made. Check the review reference or get a new review.');
      else if (answer.status === 'stale') say('This contact changed. Refresh before editing again.');
      else say('The request did not match. Check the directory before starting another change.');
    } catch { say('The change may have been saved. Retry the same details before starting another change.'); }
    finally { saving(false); }
  }

  function form(action: Action, title: string, label: string, field?: string, initial = '', revision?: number) {
    if (!may(action)) return null;
    return <form key={action + ref + revision} onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      const data = new FormData(e.currentTarget);
      const args = { ...(ref ? { ref } : {}), ...(field ? { [field]: data.get(field) } : {}),
        ...(revision ? { revision } : {}) };
      await submit(action, args);
    }}>
      <SettingRow title={title}>{ids => <>
        {field && <input {...ids} name={field} className="wb-by" disabled={busy} defaultValue={initial}
          required={field !== 'tags'} maxLength={field === 'review' ? 128 : 100} />}
        <button className="wb-button" type="submit" disabled={busy}>{label}</button>
      </>}</SettingRow>
    </form>;
  }

  return <>
    <PageHead title="Contacts" state={busy ? 'Saving…' : undefined} actions={ref ?
      button('Back to contacts', () => { open(''); say(''); }) : undefined} />
    <div className="wb-about"><p>Stage · {directory.stage}</p></div>
    <div className="wb-body"><div className="wb-column">
      <Said>{message}</Said>
      {pending.current && button('Retry pending change', () => {
        const last = pending.current;
        if (last) void submit(last.action, last.args);
      })}
      {message && button('Refresh', () => { say(''); refresh(n => n + 1); })}
      {!ref && <>
        <Card title="Directory">
          <SettingRow title="Search by name">{ids => <input {...ids} type="search" maxLength={100} className="wb-by"
            disabled={busy} value={query} onChange={e => { search(e.target.value); page(0); }} />}</SettingRow>
          <SettingRow title="Show"><Either label="Contact state" value={state}
            of={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]}
            onPick={value => { if (!busy) { filter(value); page(0); } }} /></SettingRow>
          {form('create', 'New display name', 'Add contact', 'name')}
        </Card>
      </>}
      {!result ? <Waiting label="Reading contacts…" /> : rows && !ref ? <>
        {rows.rows.length ? <Card title="Results">{rows.rows.map(row =>
          <SettingRow key={row.ref} title={row.name} detail={row.ref}>
            {may('read') && button('Open', () => { open(row.ref); say(''); })}
          </SettingRow>)}</Card> : <Empty title="No contacts found">Try another name or change the state.</Empty>}
        {offset > 0 && button('Previous', () => page(offset - 20))}
        {rows.more && button('Next', () => page(offset + 20))}
      </> : person && ref ? <>
        <Card title={person.name} detail={person.ref}>
          <SettingRow title="State"><Status tone="none">{person.state}</Status></SettingRow>
          {person.state === 'active' && form('edit', 'Display name', 'Save name', 'name', person.name, person.revision)}
          {person.tags !== undefined && (person.state === 'active' && may('tags')
            ? form('tags', 'Tags', 'Save tags', 'tags', person.tags, person.tagRevision)
            : <SettingRow title="Tags" detail={person.tags} />)}
          {person.state === 'active' && form('archive', 'Keep history and remove from active results', 'Archive', undefined, '', person.revision)}
        </Card>
        {person.history && <Card title="Activity">{person.history.map((p, i) =>
          <SettingRow key={i} title={p.action === 'link' ? 'Linked' : 'Detached'} detail={[p.source,p.instance,p.record,p.slot].join(' · ')} />)}</Card>}
        {(may('link') || may('detach')) && <Card title="Reviewed links" detail="No login or access rights will change.">
          {person.state === 'active' && form('link', 'Link review reference', 'Link', 'review')}
          {form('detach', 'Detach review reference', 'Detach', 'review')}
        </Card>}
      </> : <Empty title="Contacts unavailable" action={button('Try again', () => refresh(n => n + 1))}>
        Check your access to this site and stage.
      </Empty>}
    </div></div>
  </>;
}
