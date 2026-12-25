import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PreviewAdapter, PreviewSource, RecordSchema } from '../contracts.ts';
import { withFields, withNames } from '../choice-lists.ts';
import { onlyNamed } from '../compose.ts';
import type { BringLine, Candidate, Change, Finding, Report, StageGateway } from '../release-contracts.ts';
import type { ReleaseSession } from '../release-session.ts';
import { byWeight, describeCheck, describeRelease, entryName, foundOn, pageAt, pageWords, togetherWords, valueName } from '../release-status.ts';
import { showValue, sideBySide } from '../values.ts';
import { Dot } from './FieldSheet.tsx';
import { Both, Card, Dialog, Notice, Notices, PageHead, Said, SettingRow, Several, Status, Words, room } from './parts.tsx';
import { PreviewFrame } from './PreviewFrame.tsx';

export interface ReleaseScreenProps {
  session: ReleaseSession;
  schema: RecordSchema;
  preview: PreviewAdapter;
  /** It isn’t known yet which page is the record’s own. The pages are compared once it is, so that nobody looks at another one by mistake. */
  finding?: boolean | undefined;
  back: { label: string; href: string };
  /** Where its destination is opened, if not at its own address: the link that lets this person into a private one. */
  open?: string | undefined;
  /** Its destination is one of several stages, or could be. The screen then also lists what is wrong with its pages and what reports say, and shows the whole copy for a limited time. */
  stage?: { look: () => ReturnType<StageGateway['preview']>; end(): Promise<void> } | undefined;
  /** Where a copy with the very same pages could go too, so that one approval may cover both. Its row is there from the start. */
  beside?: { label: string } | undefined;
  /** Where what came from another stage is brought again, for someone who may. */
  again?: { label: string; href: string } | undefined;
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
  : c.brings ? 'from' in c.brings ? c.brings.exact ? `This is exactly what ${c.brings.from.label} served as ${c.brings.from.releaseId}.` : `This was brought from ${c.brings.from.label}, which served ${c.brings.from.releaseId}.` : 'This was brought from another stage.'
  : redesigned(c) ? 'This also uses the new page design.' : '';

export function ReleaseScreen({ session, schema: fields, preview, finding = false, back, open: opened, stage, beside, again, onRebuild }: ReleaseScreenProps) {
  const state = useSyncExternalStore(session.subscribe, session.get, session.get);
  const { candidate: c, doing, uncertain } = state;
  const status = describeRelease(state, !!stage), can = session.can();
  const headline = useRef<HTMLHeadingElement>(null);
  const was = useRef(doing);
  useEffect(() => {
    // The button that was pressed is often gone by now. Don’t strand the keyboard.
    if (was.current && !doing && (document.activeElement === document.body || (document.activeElement as HTMLButtonElement | null)?.disabled)) headline.current?.focus();
    was.current = doing;
  }, [doing]);
  // An answer can take away what had the keyboard, such as Look again, or a link to what a report found. Hand that to the result.
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return;
    held.current = null;
    if (document.activeElement === document.body) headline.current?.focus();
  });
  const track = { onFocus: (e: React.FocusEvent<HTMLElement>) => { held.current = e.target; }, onBlur: (e: React.FocusEvent<HTMLElement>) => { if (document.activeElement !== e.target) held.current = null; } };
  const schema = withNames(withFields(fields, c?.fields), c?.names);
  const label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id;
  const place = c?.destination.label ?? '';
  const a = c?.activation;
  /** What reading one page back found. */
  const read = (path: string) => { if (!a && open('publish')) return unknown; const x = a && pageAt(a.check, path); return <Status tone={!x ? 'none' : x.result === 'matched' ? 'ok' : 'stop'}>{x ? pageWords(x) : 'Not yet'}</Status>; };
  const others = [...new Set(a?.check.pages.filter(x => x.result !== 'matched' && ![...c!.pages, ...c!.removes ?? []].some(l => l.path === x.path)).map(x => x.path))];
  const moved = c && c.serving && c.serving.generation !== c.base.generation && !a;

  /** The other copy as it was when it was ticked. If anything about it changes, the tick is about something else and comes off. */
  const [both, setBoth] = useState(''), twin = c?.together, other = beside?.label ?? twin?.destination.label, ticked = !!twin && both === JSON.stringify(twin);
  /** While it works it can’t be pressed, and the words at the top say what is going on. Its name is whole, and what is shown is short enough for a phone. */
  const button = (words: string, short: React.ReactNode, act: () => void, main = true) => <button type="button" className="wb-button" data-main={main ? '' : undefined} disabled={!!doing} aria-label={words} onClick={act}>{short}</button>;
  const lookAgain = state.phase === 'unavailable' || state.phase === 'denied' || (c && !state.fresh) || (c && !c.serving);
  const done = (yes: boolean, tone: 'ok' | 'busy' | 'stop' = 'ok') => <Status tone={yes ? tone : 'none'}>{yes ? 'Done' : 'Not yet'}</Status>;
  /** As much room for a button as for a word, or a phone would put one of them on a line of its own and the steps under it would move. A wide one reaches into the gap beside it. */
  const end = (what: React.ReactNode, wide = false) => <span className="wb-step" data-wide={wide ? '' : undefined}>{what}</span>;
  /** Room for what a step says next is kept, so that a step that is done moves nothing under it. */
  const two = (words: React.ReactNode, lines = room(1, 2)) => <span style={{ display: 'block', minHeight: lines }}>{words}</span>;
  /** Its reply was lost, so nobody can say yet that it happened or that it didn’t. */
  const open = (step: 'approve' | 'publish') => uncertain?.what === step, unknown = <Status tone="stop">Not known</Status>, waits = 'The reply was lost, so this may or may not have happened.';

  return <>
    <PageHead crumb={back} title={c ? `Copy ${c.id}` : 'Fixed copy'} actions={c?.destination.url && <a className="wb-button" href={opened ?? c.destination.url} target="_blank" rel="noreferrer" aria-label={`Open ${place}`}><span>Open<span className="wb-wide"> {place}</span></span></a>} />
    <div className="wb-body"><div className="wb-column" {...track}>
      <div role="status"><h2 className="wb-heading" tabIndex={-1} ref={headline} style={{ minHeight: room(1, 2, 500) }}><Dot tone={status.tone} />{status.short}</h2><p>{two(status.detail, stage ? room(2, 6) : room(2, 4))}</p></div>
      <Said>{state.refusal}</Said>
      {c && <>
        {/* Each step has its button in its own row. In one place, a second press meant for the first would publish. */}
        <Card title="How far it is">
          <SettingRow title="Fixed copy" detail={two(<>{c.preparedBy} made this from {c.base.releaseId}, {when(c.preparedAt)}. Later edits to the draft don’t get in.</>)}>{end(done(true))}</SettingRow>
          <SettingRow title="Approval" detail={two(c.approval ? `${c.approval.by} approved this exact copy for ${place}, ${when(c.approval.at)}.`
            : open('approve') ? waits : moved ? 'A new copy is needed first.' : c.may.approve === true ? 'Allows exactly this copy to go out. It doesn’t publish it.' : c.may.approve)}>{end((can.approve || doing === 'approve') && !uncertain ? button(ticked ? `Approve for ${place} and ${other}` : `Approve this copy for ${place}`, other ? <><span className="wb-wide"><Words of={['Approve', 'Approve both']} show={ticked ? 1 : 0} /></span><span className="wb-thin">Approve</span></> : 'Approve', () => void session.approve(ticked ? twin : undefined)) : !c.approval && open('approve') ? unknown : done(!!c.approval), !!other)}</SettingRow>
          {/* Its name is the same with a copy, without one and afterwards, because a longer one takes a line more on a phone. */}
          {other && <SettingRow title={`The same pages for ${other}`} detail={two(state.also ? `Copy ${state.also.id} was approved in the same act. It is published by itself, on its own screen.`
            : twin ? <>Tick to approve copy {twin.id} too. {togetherWords(twin, label)} <a href={`#/releases/${twin.id}`}>Look at copy {twin.id}</a></> : 'There is no copy for it that you could approve together with this one.', room(2, 6))}>{state.also ? end(<a className="wb-button" href={`#/releases/${state.also.id}`} aria-label={`Open copy ${state.also.id} for ${state.also.label}`}>Open</a>)
            : twin ? <label className="wb-step"><input type="checkbox" aria-label={`Also approve copy ${twin.id} for ${other}`} checked={ticked} disabled={!can.approve} onChange={e => setBoth(e.currentTarget.checked ? JSON.stringify(twin) : '')} /></label> : end(<Status tone="none">None</Status>)}</SettingRow>}
          <SettingRow title={`Publishing to ${place}`} detail={two(a ? `${a.by} published ${a.releaseId}, ${when(a.at)}.`
            : open('publish') ? waits : moved ? `A new copy is needed first.${c.restores ? ' Make it again from the history.' : c.brings ? ` Bring it ${'from' in c.brings ? `from ${c.brings.from.label} ` : ''}again.` : !onRebuild ? ' Someone who prepares releases can make one.' : c.included.length ? '' : ` Open any ${schema.label.toLowerCase()}, choose Review changes and tick the new page design.`}`
              : !c.approval ? 'This needs approval first.' : c.may.publish === true ? `${place} changes as soon as you publish. Nothing else does.` : c.may.publish)}>{end((can.publish || doing === 'publish') && !uncertain ? button(`Publish to ${place}`, 'Publish', () => void session.publish()) : !a && open('publish') ? unknown : done(!!a))}</SettingRow>
          <SettingRow title="Reading the pages back" detail={two(a ? [describeCheck(a.check, c.pages), a.check.at && when(a.check.at)].filter(Boolean).join(', ') : open('publish') ? waits : 'Each page is read as a visitor gets it, and compared.')}>{end((can.check || doing === 'check') && !uncertain
            ? button(a!.check.state === 'not-checked' ? 'Check the pages' : 'Check again', 'Check', () => void session.check(), false) : !a && open('publish') ? unknown : done(!!a && a.check.state !== 'not-checked', status.tone))}</SettingRow>
        </Card>
        {stage && <Whole key={c.id} id={c.id} place={place} serving={c.serving?.generation} {...stage} />}
        {c.note && <Card title="Note"><SettingRow title={c.preparedBy} detail={c.note} /></Card>}
        <Card title="What goes out" detail={what(c) || undefined}>
          {c.included.length > 0 && <div className="wb-ticked"><div className="wb-opened"><Both label="What goes out" head={[place, 'This copy']} rows={c.included.map(i => { const f = schema.fields.find(x => x.id === i.fieldId), [before, after] = !f ? ['Something else', 'Rewritten'] : c.brings ? sideBySide(f, i.before, i.after, c.names?.[f.id]) : [showValue(f, i.before), showValue(f, i.after)]; return { name: valueName(i, label(i.fieldId)),
            was: before, now: <><strong>{i.stays ? 'Taken off. The name still shows where something links to it.' : after}</strong>{i.differsFromDraft && <p>The draft had a different value and keeps it.</p>}</> }; })} /></div></div>}
          {redesigned(c) && <SettingRow title="Page design" detail="New. It can change every page." />}
          {!c.included.length && !redesigned(c) && <SettingRow title="No field changes" />}
        </Card>
        {c.brings && <Brought brings={c.brings} place={place} schema={schema} names={c.names} />}
        <Card title={c.pages.length === 1 ? '1 page changes' : `${c.pages.length || 'No'} pages change`}>
          {c.pages.map(l => <SettingRow key={l.path} title={l.label} detail={<code>{l.path}</code>}>{read(l.path)}</SettingRow>)}
          {!c.pages.length && <SettingRow title="No page of the site shows what goes out." />}
        </Card>
        {stage && c.findings && <Findings findings={byWeight(c.findings)} from={c.base.releaseId} />}
        {stage && c.reports && <Reports reports={c.reports} place={place} />}
        {!!c.removes?.length && <Card title={c.removes.length === 1 ? '1 page goes' : `${c.removes.length} pages go`} detail="Visitors get “Page not found” there.">{c.removes.map(l => <SettingRow key={l.path} title={l.label} detail={<code>{l.path}</code>}>{read(l.path)}</SettingRow>)}</Card>}
        <Card title="Left out" detail={!c.leftOut.length ? undefined : `${c.leftOut.length === 1 ? '1 other draft change is' : `${c.leftOut.length} other draft changes are`} left out, and still in the draft.`}>
          {!c.leftOut.length && <SettingRow title="The draft had no other changes." />}
          {c.leftOut.map(l => <SettingRow key={`${l.recordId}.${l.fieldId}`} title={valueName(l, label(l.fieldId))} detail={l.changedBy && `by ${l.changedBy}`} />)}</Card>
        <Card title="Exact copy" detail={`Goes to ${place}, replacing ${c.base.releaseId}. Review rules ${c.policyVersion}.`}><SettingRow title="Fingerprint" detail={<code className="wb-digest">{c.digest}</code>} /></Card>
        {/* Last, because it is only known once they have been read. */}
        {others.length > 0 && <Card title="Other addresses that don’t match">{others.map(path => <SettingRow key={path} title={path}>{read(path)}</SettingRow>)}</Card>}
      </>}</div>
      {c && <Compare candidate={c} preview={preview} finding={finding} label={label} />}
    </div>
    <Notices>{uncertain && c ? <Notice actions={button('Find out', 'Find out', () => void session.settle())}><strong>Nothing more can be sent until this is known.</strong> It is asked about by itself every few seconds.</Notice>
      : lookAgain ? <Notice actions={<button type="button" className="wb-button" data-main="" {...track} onClick={() => void session.open()}>Look again</button>}>{c ? 'Nothing here can be decided until the server has answered.' : 'Looking again only reads. It sends nothing.'}</Notice>
      : can.rebuild && onRebuild && c ? <Notice actions={button(`Start again from ${c.serving!.releaseId}`, 'Start again', () => onRebuild(c.included.map(i => ({ recordId: i.recordId, fieldId: i.fieldId, value: i.after })), redesigned(c) ? c.design!.after : undefined))}><strong>This copy can’t go out any more.</strong> The same changes can go into a new one, built on {c.serving!.releaseId}.</Notice>
      : moved && again && <Notice actions={<a className="wb-button" data-main="" href={again.href}>{again.label}</a>}><strong>This copy can’t go out any more.</strong> Compare the two stages again, and make a new one.</Notice>}</Notices></>;
}

const FOUND = { hidden: 'Search engines', file: 'A picture or file that is missing', link: 'A link that leads to no page' };
/** What is wrong with the pages, in the server’s words. What was there already is said too, so that nobody takes it for new. */
function Findings({ findings, from }: { findings: Finding[]; from: string }) {
  return <Card title="What is wrong with its pages" detail={`Compared with ${from}, which it starts from.`}>
    {!findings.length && <SettingRow title="Nothing was found" detail="Links inside the site and missing files were looked for." />}
    <Several of={findings} what="found on its pages" first={10}>{some => some.map((f, n) => <SettingRow key={n} title={FOUND[f.kind]} detail={<>{f.message}{f.on > 1 && <> <code>{foundOn(f)}</code></>}</>}>
      {f.stops ? <Status tone="stop">Stops it</Status> : f.state === 'new' ? <Status tone="draft">New</Status> : f.state === 'there' ? <Status tone="none">There already</Status> : <Status tone="ok">Put right</Status>}</SettingRow>)}</Several></Card>;
}

const REPORTED = { missing: { tone: 'busy', word: 'Missing' }, failed: { tone: 'stop', word: 'Failed' }, unstable: { tone: 'stop', word: 'Unstable' }, passed: { tone: 'ok', word: 'Passed' } } as const;
/** What each check that this destination waits for has said. One can come at any time, so each has its room. */
function Reports({ reports, place }: { reports: Report[]; place: string }) {
  const [open, setOpen] = useState<string | null>(null), found = (r: Report) => r.said.find(s => s.counts && !s.passed)?.found ?? [], shown = reports.find(r => r.check === open);
  return <Card title="Reports" detail={`${place} takes a copy only once each of these has passed.`}>
    {reports.map(r => <SettingRow key={r.check} title={r.check} detail={<span style={{ display: 'block', minHeight: room(3, 7) }}>{r.message}{found(r).length > 3 && <> <button type="button" className="wb-link" onClick={() => setOpen(r.check)}>All {found(r).length} from {r.check}</button></>}</span>}>
      <span className="wb-step"><Status tone={REPORTED[r.state].tone}>{REPORTED[r.state].word}</Status></span></SettingRow>)}
    {shown && <Dialog title={`What ${shown.check} found`} onClose={() => setOpen(null)}><div className="wb-create"><ul className="wb-plainlist">{found(shown).map((f, n) => <li key={n}><code>{f.path}</code> {f.what}</li>)}</ul>
      <div className="wb-actions"><button type="button" className="wb-button" onClick={() => setOpen(null)}>Close</button></div></div></Dialog>}</Card>;
}

const NOT_OPENED = 'Your browser didn’t open a window. Allow windows for this address, then try again.';
/** The whole copy in a window of its own, for a limited time. Its address works once, so each press asks for a new one. */
function Whole({ id, place, serving, look, end }: { id: string; place: string; /** Which release its stage serves, if that can be read. */ serving: number | undefined; look: () => ReturnType<StageGateway['preview']>; end(): Promise<void> }) {
  /** What was last said, and what the stage served then. A new release there ends every open copy, so nothing said before it still holds. */
  const [last, setLast] = useState({ words: '', on: serving }), [busy, setBusy] = useState(false), here = useRef(true), over = !busy && last.on !== undefined && serving !== undefined && last.on !== serving;
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  // What it served then couldn’t be read, so it is the first that can.
  useEffect(() => { if (serving !== undefined) setLast(was => was.on === undefined ? { ...was, on: serving } : was); }, [serving, last.on]);
  const says = (words: string) => setLast({ words, on: serving }), tell = (words: string) => { if (here.current) { says(words); setBusy(false); } };
  const open = async () => {
    if (busy) return;
    // In the press itself, because a browser opens no window for an answer that comes later. It gets no way back to this one.
    const w = window.open('', '_blank');
    if (!w) return says(NOT_OPENED);
    w.opener = null;
    setBusy(true); says('Opening it…');
    const got = await look().catch(() => undefined);
    if (!got) w.close(); else if (!w.closed) w.location.replace(got.url);
    tell(got ? `It is there until ${when(got.until)}. You are let in for 15 minutes at a time. To go on after that, open it again.` : got === null ? 'It can’t be opened here.' : 'The server didn’t answer. Try again.');
  };
  const stop = async () => {
    if (busy) return;
    setBusy(true);
    await end().then(() => tell('It has ended in every window where you had it open.'), () => tell('The server didn’t answer, so it may still be open. Try again.'));
  };
  return <Card title="The whole copy"><SettingRow title="See all of it" detail={<span role="status" style={{ display: 'block', minHeight: room(2, 4) }}>{!over && last.words || 'Opens in a window of its own, as visitors would get it.'}</span>}>
    <span className="wb-acts"><button type="button" className="wb-button" data-quiet="" aria-disabled={busy} aria-label={`End it, for copy ${id}`} onClick={() => void stop()}>End it</button><button type="button" className="wb-button" aria-disabled={busy} aria-label={`Open this copy, made for ${place}`} onClick={() => void open()}>Open this copy</button></span></SettingRow></Card>;
}

/** What a copy that came from another stage leaves as it was here, and what stops showing. */
function Brought({ brings, place, schema, names }: { brings: NonNullable<Candidate['brings']>; place: string; schema: RecordSchema; names: Candidate['names'] }) {
  const label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id, kept = 'from' in brings ? brings.kept : [];
  const value = (l: BringLine, side: 'source' | 'target') => { const field = schema.fields.find(f => f.id === l.fieldId); return l.fieldId === null ? l.has === side ? 'All of it' : 'Not there' : field ? sideBySide(field, l.source, l.target, names?.[field.id])[side === 'source' ? 0 : 1] : 'Something we can’t show'; };
  return <>
    {'from' in brings && <Card title={`Kept on ${place}`} detail={kept.length ? `${brings.from.label} has these otherwise, and ${place} keeps its own.` : undefined}>{kept.length ? <div className="wb-ticked"><div className="wb-opened"><Both label={`Kept on ${place}`} head={[brings.from.label, `${place}, kept`]}
      rows={kept.map(l => ({ key: `${l.recordId}.${l.fieldId ?? ''}`, name: l.fieldId === null ? entryName(l) : valueName(l, label(l.fieldId)), was: value(l, 'source'), now: <><strong>{value(l, 'target')}</strong>{l.since && <small className="wb-small"> Changed in {l.since}.</small>}</> }))} /></div></div>
      : <SettingRow title="Nothing" detail={brings.exact ? undefined : `No field of ${place} is kept over one of ${brings.from.label}.`} />}</Card>}
    {brings.drops.length > 0 && <Card title={`Stops showing on ${place}`} detail="These fields aren’t empty, and no page of this copy shows them.">{brings.drops.map(f => <SettingRow key={f} title={label(f)} />)}</Card>}</>;
}

const never: PreviewAdapter = { pages: () => [], render: () => new Promise(() => {}), showing: async () => [] };
function Compare({ candidate: c, preview, finding, label }: { label(id: string): string; finding: boolean; candidate: NonNullable<ReturnType<ReleaseSession['get']>['candidate']>; preview: PreviewAdapter }) {
  /** The first that has a page of its own. */
  const record = c.included.find(i => !onlyNamed(i))?.recordId ?? '';
  // Start on the record’s own page when it changes, not on whichever page sorts first. It stays where it began, until someone chooses.
  const [chosen, setPath] = useState<string | null>(null), first = useRef<string | null>(null), waits = chosen === null && first.current === null && finding;
  if (first.current === null && !finding) first.current = ((record ? preview.pages(record) : []).find(l => c.pages.some(x => x.path === l.path)) ?? c.pages[0])?.path ?? '';
  const path = chosen ?? first.current ?? '';
  const [side, setSide] = useState<'before' | 'after'>('after');
  const [phone, setPhone] = useState(() => matchMedia('(max-width:700px)').matches);
  const source = useMemo<PreviewSource>(() => ({ kind: 'candidate', candidateId: c.id, side }), [c.id, side]);
  if (!c.pages.length) return null;
  return (
    <section className="wb-compare" aria-label="Compare pages">
      <div className="wb-tools">
        <select aria-label="Page to compare" style={waits ? { visibility: 'hidden' } : undefined} value={path} onChange={e => setPath(e.currentTarget.value)}>{c.pages.map(l => <option key={l.path} value={l.path}>{l.label}</option>)}</select>
        <div className="wb-segment" role="group" aria-label="Version">
          <button type="button" aria-pressed={side === 'before'} onClick={() => setSide('before')}>{c.base.releaseId}</button>
          <button type="button" aria-pressed={side === 'after'} onClick={() => setSide('after')}>This copy</button>
        </div>
        <button type="button" className="wb-button" aria-pressed={phone} onClick={() => setPhone(x => !x)}>Phone size</button>
      </div>
      <PreviewFrame adapter={waits ? never : preview} recordId={record} path={path} source={source} mode="browse" fit={phone ? 'phone' : 'desktop'} pointing={null} label="" nameFields={ids => ids.map(label).join(', ')} reveal={0} focus={0}
        onPoint={() => {}} onKey={() => {}} onBrowse={href => { if (c.pages.some(l => l.path === href)) setPath(href); }} />
    </section>
  );
}
