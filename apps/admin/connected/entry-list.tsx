import { useEffect, useRef, useState } from 'react';
import { Dialog, Empty, Icon, Notice, Notices, PageHead, Row, Rows, Said, Status, Waiting, Words, type IconName, type RecordSchema } from '../src/index.ts';
import type { Connection, Entry } from './connection.ts';
import { a, lower } from './words.ts';

/** One line of a list. */
export interface Listed { id: string; title: string; href: string; detail?: React.ReactNode; icon?: IconName; picture?: string; /** How deep it sits under the ones above. */ level?: number; /** Its draft isn’t what is served. `new`: nothing of it is there. */ changed?: 'new' | 'changed' | undefined; status?: React.ReactNode }

/** A list of things that open, with what can be done with it at the top. It asks no server, so any collection or page list can use it. */
export function ListScreen({ title, things, reading, failed, onRead, action, empty, children, notices, stage }: {
  title: string;
  /** What `changed` is beside, on a site with several stages. */
  stage?: string | undefined;
  /** Undefined until it has been read once. Keep the last ones while it is read again. */
  things: Listed[] | undefined; reading: string;
  /** What couldn’t be read, as a sentence without its full stop. */
  failed?: string | undefined; onRead(): void;
  /** The filled button. In an empty list it stands in the middle. */
  action?: React.ReactNode;
  empty: { title: string; detail: string };
  /** Below the list. */
  children?: React.ReactNode;
  /** More of these over the foot of the sheet, the newest first. */
  notices?: React.ReactNode;
}) {
  const again = <button type="button" className="wb-button" onClick={onRead}>Try again</button>, none = things?.length === 0;
  return <><PageHead title={title} actions={!none && action} />
    <div className="wb-body wb-entries">
      {things?.length ? <Rows>{things.map(({ id, changed, ...t }) => <Row key={id} {...t} status={t.status ?? <span className="wb-slot" data-stages={stage && ''}>{changed && <Status tone="draft">{stage && changed === 'new' ? `Not on ${stage} yet` : 'Changed'}</Status>}</span>} />)}</Rows>
        : things ? <Empty title={empty.title} action={action}>{empty.detail}</Empty>
          : failed ? <div role="alert"><Empty title={`${failed}.`} action={again}>The server didn’t answer. Nothing has been lost.</Empty></div> : <Waiting label={reading} rows={4} />}
      {children}
    </div>
    <Notices>{notices}{things && failed && <Notice actions={again}>{failed}. What you see may be out of date.</Notice>}</Notices></>;
}

interface EntryListProps {
  /** What one is called, and several. */
  kind: { id: string | null; label: string; plural: string; schema: RecordSchema };
  /** Undefined while that isn’t known, or where there is no list to add to. Its button’s place is kept until the list is there. */
  mayAdd: boolean | undefined;
  entries: Listed[] | undefined; unread: boolean; onRead(): void;
  /** As for `ListScreen`. */
  stage?: string | undefined;
  link: Pick<Connection, 'create'>;
  busy: string; onBusy(title: string): void;
  unclear: ReadonlyMap<string, string>; onUnclear(change: (was: ReadonlyMap<string, string>) => ReadonlyMap<string, string>): void;
  onCreated(entry: Entry): void;
}

/** The entries of one collection. `busy` and `unclear` are kept by the host, because they outlast this screen. */
export function EntryList({ kind, mayAdd, entries, stage, unread, onRead, link, busy, onBusy, unclear, onUnclear, onCreated }: EntryListProps) {
  /** What its first field is called, such as Title or Name. */
  const name = kind.schema.fields.find(f => f.id === kind.schema.titleField)?.label ?? 'Title', called = lower(name), one = lower(kind.label), many = lower(kind.plural);
  const [asking, setAsking] = useState(false), [problem, setProblem] = useState(''), [refused, setRefused] = useState('');
  /** Goes up when the window or this screen closes, so a late answer can tell that nobody is waiting for it there. */
  const visit = useRef(0), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; visit.current++; }; }, []);
  const shut = () => { visit.current++; setAsking(false); setProblem(''); };
  const create = async (title: string, inWindow: boolean) => {
    if (busy) return;
    const mine = visit.current, before = unclear.get(title), operationId = before ?? crypto.randomUUID();
    onBusy(title); setProblem(''); setRefused('');
    const said = await link.create(title, operationId, kind.id ?? undefined).catch(() => null); // Null when the session ended, which has its own screen.
    onBusy('');
    if (!said) return;
    // Being denied a repeat says nothing about the first try.
    const open = said.status === 'unknown' || (said.status === 'denied' && before !== undefined);
    onUnclear(was => { const now = new Map(was); if (open) now.set(title, operationId); else now.delete(title); return now; });
    const waiting = inWindow && mine === visit.current;
    if (!here.current) return onRead(); // They have moved on, so don’t take them anywhere. Nor if they closed the window.
    if (said.status === 'created') return waiting || !inWindow ? onCreated(said.entry) : onRead();
    if (said.status === 'unknown') { if (waiting) shut(); return onRead(); }
    (waiting ? setProblem : setRefused)(said.status === 'refused' ? `That ${called} wasn’t accepted. Change it and try again.` : `You don’t have permission to create ${a(kind.label)}.`);
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get('title')).trim();
    if (title) void create(title, true); else if (!busy) setProblem(`Give it a ${called} first. You can change it later.`);
  };
  return <><ListScreen title={kind.plural} things={entries} stage={stage} reading="Reading the list…" failed={unread ? `Can’t read the list of ${many}` : undefined} onRead={onRead}
    action={(mayAdd || !entries) && <button type="button" className="wb-button" data-main="" style={mayAdd ? undefined : { visibility: 'hidden' }} aria-disabled={!!busy} onClick={() => { if (!busy) setAsking(true); }}><Icon name="add" /><Words of={[`New ${one}`, 'Creating…']} show={busy ? 1 : 0} /></button>}
    empty={{ title: `There are no ${many} yet.`, detail: mayAdd !== false ? 'What you add starts as a draft. Visitors see it once a release includes it.' : `You can’t add ${a(kind.label)}. Ask a site administrator if you need to.` }}
    notices={<>{refused && <Notice>{refused}</Notice>}{[...unclear.keys()].reverse().map(title => <Notice key={title} actions={<button type="button" className="wb-button" aria-disabled={!!busy} onClick={() => void create(title, false)}><Words of={['Try again', 'Trying again…']} show={busy === title ? 1 : 0} /></button>}>
      The server didn’t give a clear answer, so “{title}” may or may not have been created. Trying again can’t make a second one.</Notice>)}</>}>
    {!!entries?.length && mayAdd === false && <p className="wb-after">You can’t add {a(kind.label)}. Ask a site administrator if you need to.</p>}</ListScreen>
    {asking && <Dialog title={`New ${one}`} onClose={shut}><form className="wb-create" onSubmit={submit}>
      <label>{name} of the new {one}<input name="title" autoComplete="off" autoFocus aria-describedby="wb-new-said" aria-invalid={problem ? true : undefined} /></label>
      <Said id="wb-new-said">{problem}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" onClick={shut}>Cancel</button><button className="wb-button" data-main="" aria-disabled={!!busy}><Words of={[`Create ${one}`, 'Creating…']} show={busy ? 1 : 0} /></button></div></form></Dialog>}</>;
}
