import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { canSeal, LONGEST } from '../../../internal/bridge/seal.ts';
import { Card, Caution, Dialog, Empty, More, Notice, Notices, PageHead, room, Said, SettingRow, Status, Waiting, Words } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { goesTo, oddFor, sealedFor, secretAccess, wrongWith, type Need, type SealingStage, type SecretAccess, type SecretChange, type Seen, type Uses } from './secret-access.ts';
import { CHOICES, choosing, meaning, stateOf, told } from './secret-words.ts';
import { when } from './when.ts';

const listed = (all: string[]) => new Intl.ListFormat('en-GB').format(all);
const UNCLEAR = 'The server didn’t give a clear answer, so this may or may not have been done. Trying again can’t do it twice.';
type Asked = { access: SecretAccess; read(): Promise<Seen | null | undefined> };
type What = { what: 'allow'; need: Need; stage: SealingStage } | { what: 'unused'; item: Seen['kept'][number] } | { what: 'enter' | 'remove'; need: Need; stage: SealingStage } | { what: 'use'; plugin: string; of: string; stage: SealingStage; uses: Uses; was: Uses };

/**
 * One change at a time, and the same one again after no clear answer. What is kept for that has a value only sealed. Never pass it one that isn’t.
 */
function useChange({ access, read }: Asked, onSaved: (seen: Seen | null | undefined, state?: string) => void) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [open, setOpen] = useState<{ operationId: string; change: SecretChange } | null>(null), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const send = async (change: SecretChange | null) => {
    const asked = change ? { operationId: crypto.randomUUID(), change } : open;
    if (busy || !asked) return;
    setBusy(true); setProblem('');
    const said = await access.change(asked.operationId, asked.change), seen = await read();
    if (!here.current) return;
    setBusy(false); setOpen(said.status === 'unknown' ? asked : null);
    if (said.status === 'saved') return onSaved(seen, said.state);
    setProblem(said.status === 'unknown' ? UNCLEAR : said.status === 'away' ? 'That stage can’t be reached now. Check its status before trying again.' : said.status === 'denied' ? 'You can’t change this now. Nothing was done.'
      : said.status === 'stale' ? 'This changed meanwhile, so nothing was done. Look at it again, then repeat what you wanted.' : 'That wasn’t accepted. Nothing was done.');
  };
  return { busy, problem, send, again: !!open, clear: () => setProblem('') };
}
const turn = ({ busy, again }: { busy: boolean; again: boolean }) => busy ? 1 : again ? 2 : 0;

/** The keys that plugins need, for an owner. The server decides who may. A value is sealed here, for each stage that gets it, and leaves this page in no other way. */
export function KeysScreen({ link }: { link: Pick<Connection, 'request'>; /** What the operator types before a command. */ tool: string }) {
  const access = useMemo(() => secretAccess(link), [link]);
  const [seen, setSeen] = useState<Seen | null | undefined>(undefined), [unread, setUnread] = useState(false), [done, setDone] = useState(''), [asking, setAsking] = useState<What | null>(null), [lines, setLines] = useState<{ id: string; at: string; says: string }[] | null>(null);
  const turns = useRef(0), able = canSeal();
  const read = useCallback(async () => {
    const mine = ++turns.current, now = await access.read().catch(() => undefined);
    if (mine !== turns.current) return now;
    setUnread(now === undefined); if (now !== undefined) setSeen(now);
    return now;
  }, [access]);
  useEffect(() => {
    document.getElementById('wb-main')?.focus();
    const look = () => { if (document.visibilityState === 'visible') void read(); };
    look();
    const every = setInterval(look, 10_000);
    addEventListener('focus', look);
    return () => { turns.current++; clearInterval(every); removeEventListener('focus', look); };
  }, [read]);
  const straight = useChange({ access, read }, (_, state) => setDone(state === undefined ? 'Allowed.' : state === 'works' ? 'The service takes this key.' : state === 'refused' ? 'The service refused this key.' : 'The service gave no clear answer, so nobody knows whether this key is right.'));
  const again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  const ask = (what: What) => { setDone(''); straight.clear(); setAsking(what); }, shut = () => setAsking(null);
  const plugins = [...new Map((seen?.needs ?? []).map(n => [n.plugin, n.of]))];
  return <>
    <PageHead title="Keys" actions={seen !== null && <button type="button" className="wb-button" aria-disabled={!seen} onClick={() => { if (seen) { setDone(''); setLines(seen.record.map(l => ({ id: l.id, at: l.at, says: told(seen, l) }))); } }}>What was done</button>} />
    <div className="wb-body"><div className="wb-column wb-keyed">
      {seen === null ? <Empty title="There are no keys to look after">Nothing here needs one now, or you don’t own this site any more.</Empty>
        : seen === undefined && unread ? <Empty title="Can’t read the keys" action={again}>The server didn’t answer. Nothing was changed.</Empty> : <>
        <p>For the services that this site uses. Enter each key for the stage that needs it. After that nobody can read it, and only what it was entered for can use it.</p>
        {!able && <p className="wb-failed"><strong>No key can be entered from here.</strong> Use an address that begins with https:// or open Wiblet on this computer.</p>}
        {!seen ? <div className="wb-group"><h2>Keys</h2><Waiting label="Reading the keys…" /></div> : <>
          {seen.stages.filter(s => s.trouble === 'needs').map(s => <p key={s.id} className="wb-failed">Couldn’t read which keys {s.label} needs. You can still request removal of a stored key.</p>)}
          {plugins.map(([plugin, of]) => <Plugin key={plugin} {...{ seen, plugin, of, able, ask }} busy={straight.busy} onSend={change => { setDone(''); void straight.send(change); }} />)}
          {[true, false].map(unknown => {
            const items = seen.kept.filter(k => (seen.stages.find(s => s.id === k.stage)?.trouble === 'needs') === unknown);
            if (!items.length) return null;
            return <Card key={String(unknown)} title={unknown ? 'Stored keys' : 'No longer needed'}
              detail={unknown ? 'We can’t check whether these keys are still needed. Removing one may stop a service.' : 'These keys are still stored. Remove them when you no longer need them.'}>
            {items.map(item => <SettingRow key={JSON.stringify([item.stage, item.plugin, item.name])} title={`${item.of}: ${item.title}`} detail={seen.stages.find(s => s.id === item.stage)?.label ?? item.stage}>
              {item.waiting?.what === 'remove' ? <Status tone="busy">Not removed yet</Status> : <button type="button" className="wb-button" onClick={() => ask({ what: 'unused', item })}>Remove</button>}
            </SettingRow>)}
          </Card>;
          })}
        </>}</>}
    </div></div>
    <Notices done={done} onClose={() => setDone('')}>
      {straight.problem && <Notice actions={<button type="button" className="wb-button" onClick={() => { if (straight.again) void straight.send(null); else straight.clear(); }}>{straight.again ? 'Try again' : 'Close'}</button>}>{straight.problem}</Notice>}
      {unread && seen && <Notice actions={again}><strong>Can’t read the keys.</strong> What you see may be out of date.</Notice>}</Notices>
    {lines && <Dialog title="What was done" detail="The newest first. Never a key, or anything about one. What a stage did is listed while it can be reached." onClose={() => setLines(null)}>
      {lines.length ? <ol className="wb-log">{lines.map(l => <li key={l.id}><time dateTime={l.at}>{when(l.at)}</time><div>{l.says}</div></li>)}</ol> : <p>Nothing yet.</p>}
      <div className="wb-actions"><button type="button" className="wb-button" autoFocus onClick={() => setLines(null)}>Close</button></div></Dialog>}
    {asking && seen && (asking.what === 'allow' || asking.what === 'unused') && <Confirm seen={seen} action={asking} access={access} read={read} onClose={shut} onDone={words => { shut(); setDone(words); }} />}
    {asking && seen && asking.what === 'enter' && <Enter {...{ access, read, seen }} need={asking.need} stage={asking.stage} onClose={shut} onDone={words => { shut(); setDone(words); }} />}
    {asking && seen && asking.what === 'remove' && <Remove {...{ access, read, seen }} need={asking.need} stage={asking.stage} onClose={shut} onDone={words => { shut(); setDone(words); }} />}
    {asking && seen && asking.what === 'use' && <Use {...{ access, read, seen }} asked={asking} onClose={shut} onDone={words => { shut(); setDone(words); }} />}
  </>;
}

/** One plugin: whose key it uses on each stage, then each key it needs. */
export function Plugin({ seen, plugin, of, able, busy, ask, onSend }: { seen: Seen; plugin: string; of: string; able: boolean; busy: boolean; ask(what: What): void; onSend(change: SecretChange): void }) {
  const needs = seen.needs.filter(n => n.plugin === plugin), on = seen.stages.filter(s => needs.some(n => n.at[s.id]));
  return <>
    <Card title={of} detail={`Which key ${of} uses on each stage.`}>{on.map(stage => { const uses = seen.uses[plugin]?.[stage.id] ?? 'separate'; return <SettingRow key={stage.id} title={stage.label} detail={meaning(stage.id, uses)}>{ids =>
      <select {...ids} value={uses} onChange={e => { const to = e.currentTarget.value as Uses; ask({ what: 'use', plugin, of, stage, uses: to, was: uses }); }}>{CHOICES(stage.id).map(c => <option key={c.uses} value={c.uses}>{c.label}</option>)}</select>}</SettingRow>; })}</Card>
    {needs.map(need => <Card key={need.name} title={`${of}: ${need.title}`} detail={<>It is for {need.for}. <Where to={on.flatMap(s => need.at[s.id]?.to ?? [])} /></>}>{on.filter(s => need.at[s.id]).map(stage => {
      const at = need.at[stage.id]!, { tone, word, detail, sign, stop, help, asks } = stateOf(seen, need, stage.id), has = !!(at.held?.now || at.held?.next?.state === 'untried' || at.waiting?.what === 'put'), it = `${of}’s ${need.title} for ${stage.label}`, fixed = at.held?.file != null, unknown = goesTo(seen, need, stage.id).filter(s => !s.key), free = able && !fixed && !unknown.length, name = { id: stage.id, digest: at.digest };
      return <SettingRow key={stage.id} title={stage.label} caution={sign} tone={stop ? 'stop' : help ? 'help' : 'caution'} detail={<span style={{ minHeight: room(2, 3) }}>{unknown.length ? `${listed(unknown.map(s => s.label))} has to be reached once before a key can be entered.` : detail}</span>}><span className="wb-acts"><Status tone={tone}>{word}</Status>
        <button type="button" className="wb-button" aria-label={`${has ? 'Replace' : 'Enter'} ${it}`} aria-disabled={!free} onClick={() => { if (free) ask({ what: 'enter', need, stage }); }}><Words of={['Enter', 'Replace']} show={has ? 1 : 0} /></button>
        <More label={it} items={[
          { label: 'Ask the service again', disabled: busy || !!at.held?.now?.shared || !!at.held?.next?.shared || !at.tries || seen.uses[plugin]?.[stage.id] === 'off' || !at.held || !(at.held.now || at.held.next || at.held.file === 'fine'), onSelect: () => onSend({ do: 'try', plugin, name: need.name, stage: name }) },
          { label: 'Allow what it is for now', disabled: busy || !asks, onSelect: () => ask({ what: 'allow', need, stage }) },
          { label: 'Remove it', disabled: !has && !at.held?.next, stop: true, onSelect: () => ask({ what: 'remove', need, stage }) }]} /></span></SettingRow>; })}</Card>)}
  </>;
}
/** Every address it may be sent to, once each. */
function Where({ to }: { to: string[] }) {
  const all = [...new Set(to)];
  return <>{all.length ? <>It goes to {listed(all.map(a => a.endsWith('/') ? `${a}…` : a))}, and nowhere else.</> : 'No address receives this key.'}</>;
}

const Buttons = ({ onClose, busy, children }: { onClose(): void; busy: boolean; children: React.ReactNode }) => <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Cancel</button>{children}</div>;
/** How it went on each stage, in a sentence for each. */
const became = (seen: Seen | null | undefined, need: Need, stages: SealingStage[]) => { const now = seen?.needs.find(n => n.plugin === need.plugin && n.name === need.name); return stages.map(s => seen && now?.at[s.id] ? `${s.label}: ${stateOf(seen, now, s.id).word}${now.at[s.id]!.held?.next && now.at[s.id]!.held?.now ? ', with the one before' : ''}.` : `${s.label} hasn’t said yet.`).join(' '); };

function pasted(e: React.ClipboardEvent<HTMLInputElement>, warn: (words: string) => void) {
  const value = e.clipboardData.getData('text/plain');
  if (/[\r\n\u2028\u2029]/.test(value) || value.length > LONGEST) {
    e.preventDefault(); e.currentTarget.value = '';
    warn(value.length > LONGEST ? 'It is too long to be a key.' : 'Paste a single line. Nothing was entered.');
  }
}
function Destinations({ at }: { at: NonNullable<Need['at'][string]> }) {
  const known = at.held?.now?.to ?? at.held?.to ?? [];
  return <>{at.to.map(to => <span className="wb-line" key={to}>{known.length > 0 && !known.includes(to) && <strong>New address · </strong>}{to}</span>)}</>;
}

/** The one place where a value is. It is only ever in the field itself, and the field is emptied as soon as it has been sealed. */
export function Enter({ seen: initial, need, stage, onClose, onDone, ...asked }: Asked & { seen: Seen; need: Need; stage: SealingStage; onClose(): void; onDone(words: string): void }) {
  const [seen] = useState(initial), [working, setWorking] = useState(false);
  const id = useId(), field = useRef<HTMLInputElement>(null), stages = goesTo(seen, need, stage.id), names = listed(stages.map(s => s.label)), ats = stages.map(s => need.at[s.id]!), replaces = ats.some(a => a.held?.now), checks = ats.some(a => a.checks);
  const [reuse, setReuse] = useState(false), [consent, setConsent] = useState(false);
  const canReuse = stage.id !== 'production' && ats.some(a => a.to.length > 0 && !a.checks && !a.signing);
  const [wrong, setWrong] = useState(''), [odd, setOdd] = useState(''), ask = useChange(asked, now => onDone(`${need.of}’s ${need.title} was saved for delivery. ${became(now, need, stages)}`));
  const submit = async () => {
    if (working || ask.busy || (reuse && !consent)) return;
    const input = field.current!, value = input.value;
    if (!value && ask.again) return ask.send(null);
    const no = wrongWith(value) || (ats.some(a => a.plain) && /[^!-~]/.test(value) ? 'Use only unaccented characters without spaces.' : ''), question = reuse ? '' : oddFor(need, value, stages);
    setWrong(no);
    if (no) return input.focus();
    if (question && !odd) return setOdd(question);
    setWorking(true); input.value = ''; setOdd('');
    const change = await sealedFor(seen, need, stages, value, reuse).catch(() => null);
    setWorking(false);
    if (!change) return setWrong('This browser couldn’t prepare the key. Nothing was sent. Enter it once more.');
    if (input.isConnected) await ask.send(change);
  };
  return <Dialog title={`${need.of}: ${need.title}`} detail={<>For {names}. It is for {need.for}. {ats.map((at, i) => <Destinations key={i} at={at} />)}</>} busy={working || ask.busy} onClose={onClose}>
    <form className="wb-create" noValidate autoComplete="off" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <div className="wb-asked"><span><label htmlFor={`${id}-key`}>The key</label> <Caution id={`${id}-wrong`} about="The key" tone="stop">{wrong}</Caution></span>
        <input ref={field} readOnly={working || ask.busy || ask.again} id={`${id}-key`} type="password" autoFocus autoComplete="new-password" onPaste={e => pasted(e, setWrong)} autoCapitalize="off" spellCheck={false} maxLength={LONGEST + 100} aria-invalid={wrong ? true : undefined} aria-describedby={[wrong && `${id}-wrong`, `${id}-more`].filter(Boolean).join(' ')} onInput={() => { setWrong(''); setOdd(''); }} />
        <small id={`${id}-more`} style={{ minHeight: room(3, 4) }}>Only {stage.label} can open it. Nobody can read it afterwards, so keep it where you got it.{replaces ? ats.some(a => a.tries) ? ' The one that is there is used until the service has taken the new one.' : ' It takes the place of the one that is there.' : ''}</small></div>
      {canReuse && <fieldset className="wb-jobs" disabled={working || ask.busy || ask.again}>
        <legend>Use a separate key by default</legend>
        <label className="wb-tick"><input type="checkbox" checked={reuse} onChange={e => { setReuse(e.currentTarget.checked); setConsent(false); setOdd(''); }} /><span>Reuse a Production service key on {stage.label}</span></label>
        {reuse && <><p>{stage.label} could change real Production orders or use up the service’s quota. Enter the key here yourself. Changes on one stage never update another.</p>
          <label className="wb-tick"><input type="checkbox" checked={consent} onChange={e => setConsent(e.currentTarget.checked)} /><span>I accept this risk for {need.of} on {stage.label}</span></label></>}
      </fieldset>}
      {checks && replaces && <p>The previous key may still verify signatures for one day.</p>}
      <div style={{ minHeight: room(4, 5) }}><Said>{ask.problem ? `${ask.problem}${ask.again ? '' : ' Enter the key once more.'}` : odd}</Said></div>
      <Buttons onClose={onClose} busy={working || ask.busy}><button className="wb-button" data-main="" disabled={reuse && !consent} aria-disabled={working || ask.busy || (reuse && !consent)}><Words of={['Allow this and save', 'Saving…', 'Try again', 'Use it all the same']} show={odd ? 3 : turn(ask)} /></button></Buttons>
    </form></Dialog>;
}

function Remove({ seen, need, stage, onClose, onDone, ...asked }: Asked & { seen: Seen; need: Need; stage: SealingStage; onClose(): void; onDone(words: string): void }) {
  const stages = [stage], ask = useChange(asked, now => onDone(`Removal requested for ${need.of}’s ${need.title}. ${became(now, need, stages)}`));
  return <Dialog title={`Remove ${need.of}’s ${need.title} from ${stage.label}?`} detail="The stage may still use this key until it confirms removal. Requests already sent may finish. To stop access now, revoke the key at the service." busy={ask.busy} onClose={onClose}>
    <Said>{ask.problem}</Said>
    <Buttons onClose={onClose} busy={ask.busy}><button type="button" className="wb-button" data-main="" aria-disabled={ask.busy} onClick={() => void ask.send(ask.again ? null : { do: 'remove', plugin: need.plugin, name: need.name, stages: stages.map(s => s.id) })}><Words of={['Remove it', 'Removing…', 'Try again']} show={turn(ask)} /></button></Buttons></Dialog>;
}

function Use({ seen, asked: { plugin, of, stage, uses, was }, onClose, onDone, ...asked }: Asked & { seen: Seen; asked: Extract<What, { what: 'use' }>; onClose(): void; onDone(words: string): void }) {
  const { title, detail, does } = choosing(of, stage.id, stage.label, uses, was), ask = useChange(asked, () => onDone(`Saved the setting “${CHOICES(stage.id).find(c => c.uses === uses)!.label}” for ${of} on ${stage.label}. ${uses === 'off' ? 'It can take up to 30 seconds to stop new requests. Requests already sent may finish.' : 'The change takes effect when the stage receives it.'}`));
  return <Dialog title={title} detail={detail} busy={ask.busy} onClose={onClose}>
    {uses !== 'off' && seen.needs.filter(n => n.plugin === plugin && n.at[stage.id]).map(n => <Destinations key={n.name} at={n.at[stage.id]!} />)}
    <Said>{ask.problem}</Said>
    <Buttons onClose={onClose} busy={ask.busy}><button type="button" className="wb-button" data-main="" aria-disabled={ask.busy} onClick={() => void ask.send(ask.again ? null : { do: 'use', plugin, stage: stage.id, uses })}><Words of={[does, 'Saving…', 'Try again']} show={turn(ask)} /></button></Buttons></Dialog>;
}

type WindowProps = Asked & { seen: Seen; onClose(): void; onDone(words: string): void };
function Confirm({ action, seen, onClose, onDone, ...asked }: WindowProps & { action: Extract<What, { what: 'unused' | 'allow' }> }) {
  const ask = useChange(asked, () => onDone(action.what === 'allow' ? 'Allowed.' : 'Removal requested. Check the stage for confirmation.'));
  const allow = action.what === 'allow', item = allow ? action.need : action.item, stage = allow ? action.stage.id : action.item.stage;
  const label = seen.stages.find(s => s.id === stage)?.label ?? stage;
  const change: SecretChange = allow ? { do: 'allow', plugin: item.plugin, name: item.name, stage: { id: stage, digest: action.need.at[stage]!.digest } }
    : { do: 'remove', plugin: item.plugin, name: item.name, stages: [stage] };
  return <Dialog title={`${allow ? 'Allow' : 'Remove'} ${item.of}’s ${item.title} on ${label}?`} busy={ask.busy} onClose={onClose}>
    {allow ? <><p>{action.need.for}</p><Destinations at={action.need.at[stage]!} /></> : <p>The stage may still use this key until it confirms removal. To stop access now, revoke the key at the service.</p>}
    <Said>{ask.problem}</Said>
    <Buttons onClose={onClose} busy={ask.busy}><button className="wb-button" type="button" disabled={ask.busy} onClick={() => void ask.send(ask.again ? null : change)}>{ask.again ? 'Try again' : allow ? 'Allow' : 'Remove'}</button></Buttons>
  </Dialog>;
}
