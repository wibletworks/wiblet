import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PreviewAdapter, PreviewSource, RecordSchema } from '../contracts.ts';
import { withFields, withNames } from '../choice-lists.ts';
import type { Candidate, Change } from '../release-contracts.ts';
import type { ReleaseSession } from '../release-session.ts';
import { describeCheck, describeRelease, entryName, valueName } from '../release-status.ts';
import { showValue } from '../values.ts';
import { Dot } from './FieldSheet.tsx';
import { PreviewFrame } from './PreviewFrame.tsx';

export interface ReleaseScreenProps {
  session: ReleaseSession;
  schema: RecordSchema;
  preview: PreviewAdapter;
  back: { label: string; href: string };
  /** Take the same changes to a new comparison with what is served now. Nothing carries over but the values. */
  /** Starts a new copy with these values, and the page design if it was a new one. Left out for someone who can’t prepare one. */
  onRebuild?: (changes: Change[], design: string | undefined) => void;
}

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
};

const redesigned = (c: Candidate) => !!c.design && c.design.before !== c.design.after;
/** What this copy does beyond changing values, or nothing. */
const what = (c: Candidate): string => c.restores ? c.restores.part === 'all' ? `This brings back ${c.restores.releaseId} as it was.` : `This puts today’s content in the page design of ${c.restores.releaseId}.`
  : redesigned(c) ? 'This also uses the new page design.' : '';

export function ReleaseScreen({ session, schema: fields, preview, back, onRebuild }: ReleaseScreenProps) {
  const state = useSyncExternalStore(session.subscribe, session.get, session.get);
  const { candidate: c, doing, uncertain } = state;
  const status = describeRelease(state), can = session.can();
  const headline = useRef<HTMLHeadingElement>(null);
  const was = useRef(doing);
  useEffect(() => {
    // The button that was pressed is often gone by now. Don’t strand the keyboard.
    if (was.current && !doing && (document.activeElement === document.body || (document.activeElement as HTMLButtonElement | null)?.disabled)) headline.current?.focus();
    was.current = doing;
  }, [doing]);
  // Look again goes when the copy opens. If it still had the keyboard, hand that to the result.
  const look = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!look.current || look.current.isConnected) return;
    look.current = null;
    if (document.activeElement === document.body) headline.current?.focus();
  });
  const schema = withNames(withFields(fields, c?.fields), c?.names);
  const label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id;
  const place = c?.destination.label ?? '';
  const a = c?.activation;
  const moved = c && c.serving && c.serving.generation !== c.base.generation && !a;

  return (
    <div className="wb-release">
      <div className="wb-bar"><nav aria-label="Where you are"><a href={back.href}>{back.label}</a><span aria-hidden="true">/</span><h1>{c ? `Copy ${c.id}` : 'Fixed copy'}</h1></nav></div>
      <div className="wb-columns">
        <div className="wb-main">
          <div role="status"><h2 className="wb-heading" tabIndex={-1} ref={headline}><Dot tone={status.tone} />{status.short}</h2><p className="wb-lede">{status.detail}</p></div>
          {state.refusal && <p className="wb-alert" role="alert">{state.refusal}</p>}
          {(state.phase === 'unavailable' || state.phase === 'denied' || (c && !state.fresh) || (c && !c.serving)) && <p><button type="button" className="wb-button" onFocus={e => { look.current = e.currentTarget; }} onBlur={e => { if (document.activeElement !== e.currentTarget) look.current = null; }} onClick={() => void session.open()}>Look again</button></p>}
          {c && uncertain && <p><button type="button" className="wb-button" disabled={!!doing} onClick={() => void session.settle()}>{doing ? 'Looking it up…' : 'Find out'}</button></p>}
          {c && <>
            <ol className="wb-steps">
              <li><h3>Fixed copy</h3><p>{c.preparedBy} made this from {c.base.releaseId}, {when(c.preparedAt)}. Later edits to the draft don’t get in.</p>
                {what(c) && <p>{what(c)}</p>}
                <ul className="wb-plainlist">{c.included.map(i => { const f = schema.fields.find(x => x.id === i.fieldId); return <li key={`${i.recordId}.${i.fieldId}`}>{entryName(i)}, {label(i.fieldId)}: {f?.type === 'long-text' || !f ? 'rewritten' : <>{showValue(f, i.before)} → <b>{showValue(f, i.after)}</b></>}</li>; })}</ul>
                {c.leftOut.length > 0 && <p>{c.leftOut.length === 1 ? '1 other draft change is' : `${c.leftOut.length} other draft changes are`} left out.</p>}{c.note && <blockquote>{c.note}</blockquote>}</li>
              <li><h3>Approval</h3>{c.approval
                ? <p>{c.approval.by} approved this exact copy for {place}, {when(c.approval.at)}.</p>
                : <><p>{moved ? 'A new copy is needed first.' : c.may.approve === true ? `Approving records that this exact copy may go to ${place}. It doesn’t publish it.` : c.may.approve}</p>
                  {(can.approve || doing === 'approve') && <button type="button" className="wb-button" data-main="" disabled={!!doing} onClick={() => void session.approve()}>{doing === 'approve' ? 'Approving…' : `Approve this copy for ${place}`}</button>}</>}
              </li>
              <li><h3>Publish to {place}</h3>{!a
                ? <><p>{moved ? `A new copy is needed first.${c.restores ? ' Make it again from the history.' : !onRebuild ? ' Someone who prepares releases can make one.' : c.included.length ? '' : ` Open any ${schema.label.toLowerCase()}, choose Review changes and tick the new page design.`}` : !c.approval ? 'This needs approval first.' : c.may.publish === true ? `${place} changes as soon as you publish. Nothing else does.` : c.may.publish}</p>
                  {(can.publish || doing === 'publish') && <button type="button" className="wb-button" data-main="" disabled={!!doing} onClick={() => void session.publish()}>{doing === 'publish' ? 'Publishing…' : `Publish to ${place}`}</button>}
                  {can.rebuild && onRebuild && <button type="button" className="wb-button" data-main="" onClick={() => onRebuild(c.included.map(i => ({ recordId: i.recordId, fieldId: i.fieldId, value: i.after })), redesigned(c) ? c.design!.after : undefined)}>Start again from {c.serving!.releaseId}</button>}</>
                : <><dl className="wb-facts"><div><dt>Switched</dt><dd>{a.by} published {a.releaseId}, {when(a.at)}</dd></div>
                    <div><dt>Checked</dt><dd>{[describeCheck(a.check, c.pages), a.check.at && when(a.check.at)].filter(Boolean).join(', ')}</dd></div></dl>
                  {a.check.pages.length > 0 && <ul className="wb-checked">{a.check.pages.map(x => <li key={x.path}><Dot tone={x.result === 'matched' ? 'ok' : 'stop'} />{x.result === 'matched' ? 'Matches' : x.result === 'different' ? 'Different' : 'No answer'} <code>{x.path}</code></li>)}</ul>}
                  <div className="wb-actions">{(can.check || doing === 'check') && <button type="button" className="wb-button" disabled={!!doing} onClick={() => void session.check()}>{doing === 'check' ? 'Checking…' : a.check.state === 'not-checked' ? 'Check the pages' : 'Check again'}</button>}
                    {c.destination.url && <a className="wb-button" href={c.destination.url} target="_blank" rel="noreferrer">Open {place}</a>}</div></>}
              </li>
            </ol>
            <Compare candidate={c} preview={preview} label={label} />
          </>}
        </div>
        {c && <aside className="wb-rail" aria-label="What this copy contains">
          <section><h2>In this copy</h2>{what(c) && <p>{what(c)}</p>}<ul>{c.included.map(i => {
            const f = schema.fields.find(x => x.id === i.fieldId);
            return <li key={`${i.recordId}.${i.fieldId}`}><strong>{label(i.fieldId)}</strong>, {entryName(i)}{f && <span>{showValue(f, i.before)} → <b>{showValue(f, i.after)}</b></span>}{i.differsFromDraft && <span>The draft had a different value and keeps it.</span>}</li>;
          })}</ul></section>
          <section><h2>{c.pages.length === 1 ? '1 page changes' : `${c.pages.length} pages change`}</h2><ul>{c.pages.map(l => <li key={l.path}>{l.label} <code>{l.path}</code></li>)}</ul></section>
          {!!c.removes?.length && <section><h2>{c.removes.length === 1 ? '1 page goes' : `${c.removes.length} pages go`}</h2><ul>{c.removes.map(l => <li key={l.path}>{l.label} <code>{l.path}</code></li>)}</ul><p className="wb-small">Visitors get “Page not found” there.</p></section>}
          <section><h2>Left out</h2>{c.leftOut.length ? <><ul>{c.leftOut.map(l => <li key={`${l.recordId}.${l.fieldId}`}>{valueName(l, label(l.fieldId))}{l.changedBy && <span>by {l.changedBy}</span>}</li>)}</ul><p className="wb-small">Still in the draft.</p></> : <p>The draft had no other changes.</p>}</section>
          <section><h2>Exact copy</h2><p>Goes to {place}, replacing {c.base.releaseId}. Review rules {c.policyVersion}.</p><details><summary>Fingerprint</summary><code className="wb-digest">{c.digest}</code></details></section>
        </aside>}
      </div>
    </div>
  );
}

function Compare({ candidate: c, preview, label }: { label(id: string): string; candidate: NonNullable<ReturnType<ReleaseSession['get']>['candidate']>; preview: PreviewAdapter }) {
  /** The first that has a page of its own. */
  const record = c.included.find(i => !i.kind)?.recordId ?? '';
  const [path, setPath] = useState(() => {
    // Start on the record’s own page when it changes, not on whichever page sorts first.
    const own = record ? preview.pages(record) : [];
    return (own.find(l => c.pages.some(x => x.path === l.path)) ?? c.pages[0])?.path ?? '';
  });
  const [side, setSide] = useState<'before' | 'after'>('after');
  const [phone, setPhone] = useState(() => matchMedia('(max-width:700px)').matches);
  const source = useMemo<PreviewSource>(() => ({ kind: 'candidate', candidateId: c.id, side }), [c.id, side]);
  if (!c.pages.length) return null;
  return (
    <section className="wb-compare" aria-label="Compare pages">
      <div className="wb-tools">
        <select aria-label="Page to compare" value={path} onChange={e => setPath(e.currentTarget.value)}>{c.pages.map(l => <option key={l.path} value={l.path}>{l.label}</option>)}</select>
        <div className="wb-segment" role="group" aria-label="Version">
          <button type="button" aria-pressed={side === 'before'} onClick={() => setSide('before')}>{c.base.releaseId}</button>
          <button type="button" aria-pressed={side === 'after'} onClick={() => setSide('after')}>This copy</button>
        </div>
        <button type="button" className="wb-button" aria-pressed={phone} onClick={() => setPhone(x => !x)}>Phone size</button>
      </div>
      <PreviewFrame adapter={preview} recordId={record} path={path} source={source} mode="browse" fit={phone ? 'phone' : 'desktop'} pointing={null} label="" nameFields={ids => ids.map(label).join(', ')} reveal={0} focus={0}
        onPoint={() => {}} onKey={() => {}} onBrowse={href => { if (c.pages.some(l => l.path === href)) setPath(href); }} />
    </section>
  );
}
