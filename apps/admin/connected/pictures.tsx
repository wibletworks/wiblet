import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Caution, Empty, Filters, Icon, Notice, Notices, PageHead, Row, Rows } from '../src/index.ts';
import type { Connection } from './connection.ts';
import type { Library, Picture, Pictures, PictureUse, Words } from './picture-connection.ts';
import { PictureDialog, type Picked } from './picture-dialog.tsx';
import { AddPictures, arranged, found, isOrder, MEDIA, ORDERS, Search, Thumb, under, usedIn, useDrop, useLibrary, type Order, type Show, type Typed } from './picture-library.tsx';
import { ReplaceDialog, titled } from './picture-replace.tsx';
import { PARTS, sameWords, settleWords, trimmed, wordsOf, type Part } from './picture-words.ts';
import { when } from './when.ts';

/** Where a use is: the address of its entry, what the field is called, and what its kind of entry is called. */
export type Place = (use: PictureUse) => { href: string; field: string; kind: string };
const KINDS: { [type: string]: string } = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP', 'image/svg+xml': 'SVG' };
/** What `wiblet add-content` calls the pictures it brings. */
const FROM_A_FILE = /^p-[0-9a-f]{32}$/;
const FILTERS: { show?: Show; label: string }[] = [{ label: 'All' }, { show: 'no-description', label: 'No description' }, { show: 'not-used', label: 'Not used' }];
const NO_WORDS = 'It has no suggested description. Each place that uses it then starts without one, and can’t go out until someone writes it there.';

/** `#/media/~not-used/sea`. An ID never has a ~, so no picture can be taken for a filter. */
export function pictureRoute(at: string): { show: Show | undefined; id: string; base: string } {
  const parts = at.slice(MEDIA.length + 1).split('/'), show = FILTERS.find(f => f.show && parts[0] === `~${f.show}`)?.show;
  if (show) parts.shift();
  return { show, id: parts[0] ?? '', base: show ? `${MEDIA}/~${show}` : MEDIA };
}

type State = '' | 'Saving' | 'Saved' | 'Not saved';
/** Every picture this person may use on the site, with the one that the address names beside them. The server decides everything. This only asks. */
export function PicturesScreen({ link, at, adds, place }: { link: Connection; at: string; /** Whether they can likely add some, for the room it takes until the server has said. */ adds: boolean; place: Place }) {
  const { pictures, uploads, queue, typed, library, unread, read } = useLibrary(link), { show, id, base } = pictureRoute(at);
  const [words, setWords] = useState(''), [adding, setAdding] = useState(false), [state, setState] = useState<State>(''), [, setKept] = useState(0), last = useRef(''), side = useRef<HTMLHeadingElement>(null), order = useRef(new Map<string, number>()), mayAdd = library?.mayAdd ?? adds;
  /** Remembered in this tab. */
  const [by, setBy] = useState<Order>(() => { const kept = link.keep('media').load('order'); return isOrder(kept) ? kept : 'new'; });
  // Each keeps its place while this is open, also when a new name or another use would put it elsewhere. New ones come after the rest, until someone asks for an order or closes the box they added them in.
  const [asked, setAsked] = useState(0), /** Those that were put in order. The others came later, so they are at the end. */ sorted = useRef(new Set<string>()), /** Added in the box that was just closed, and perhaps not in the list yet. */ came = useRef<string[]>([]), grid = useRef<HTMLDivElement>(null);
  const all = useMemo(() => { const at = order.current, now = arranged(library?.pictures ?? [], by);
    if (came.current.length && came.current.every(id => now.some(p => p.id === id))) { came.current = []; at.clear(); }
    if (!at.size) sorted.current = new Set(now.map(p => p.id));
    for (const p of now) if (!at.has(p.id)) at.set(p.id, at.size); return [...now].sort((a, b) => at.get(a.id)! - at.get(b.id)!); }, [library, by, asked]), one = all.find(p => p.id === id);
  useEffect(() => { if (unread) came.current = []; }, [unread]); // By the time it can be read, they are looking at something.
  // One that no longer belongs in this list, because someone just described it, stays while it is open.
  const shown = useMemo(() => { const fit = new Set(found(all, words, show).map(p => p.id)); return all.filter(p => fit.has(p.id) || p.id === id && found([p], words).length); }, [all, words, show, id]);
  const drop = useDrop(files => { if (library?.mayAdd) { uploads.add(files); setAdding(true); } });
  // The keyboard goes to the picture’s details, and back to where it was. After the screen’s own move to the top.
  useEffect(() => {
    const from = last.current; last.current = id; setState(typed.has(id) ? 'Not saved' : '');
    if (!id && !from) return;
    const frame = requestAnimationFrame(() => (id ? side.current : document.getElementById(`wb-picture-${from}`))?.focus());
    return () => cancelAnimationFrame(frame);
  }, [id, !!library]);
  const { open, now } = under(queue), again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  const add = <button type="button" className="wb-button" onClick={() => setAdding(true)}>Add media</button>;
  const nothing = !all.length ? <Empty title="No media yet" action={library?.mayAdd && add}>{library?.mayAdd ? 'Everything you add here can be used anywhere on the site. Choose files, or drop them on this page.' : 'There are none that you can use. An owner can give you some.'}</Empty>
    : words.trim() ? <Empty title={`Nothing matches “${words.trim()}”`} action={<button type="button" className="wb-button" onClick={() => setWords('')}>Clear the search</button>}>Search looks in names, credits, descriptions and the names of what uses them.</Empty>
      : show === 'no-description' ? <Empty title="Every picture has a description">There is nothing left to do here.</Empty> : <Empty title="Every picture is used">Each one is in a draft that you can see.</Empty>;
  return <>
    <PageHead title="Media" state={open ? `Adding ${now} of ${queue.length}` : state} actions={mayAdd && <button type="button" className="wb-button" data-main="" aria-disabled={!library} onClick={() => { if (library) setAdding(true); }}><Icon name="add" />Add media</button>} />
    <div className="wb-sift"><Filters label="Which media" items={FILTERS.map(f => ({ label: f.label, href: f.show ? `${MEDIA}/~${f.show}` : MEDIA, current: f.show === show, ...(library ? { count: found(all, '', f.show).length } : {}) }))} />
      <select className="wb-by" aria-label="Order" value={by} onChange={e => { const to = e.currentTarget.value as Order; order.current.clear(); setBy(to); grid.current!.scrollTop = 0; try { link.keep('media').store('order', to); } catch { /* It holds until this closes. */ } }}>{Object.entries(ORDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <Search words={words} onWords={setWords} /></div>
    <p className="wb-vh" role="status">{library ? `${shown.length} of ${all.length} shown` : unread ? '' : 'Reading the media…'}</p>
    <div className="wb-library" data-one={id ? '' : undefined}>
      <div className="wb-shots-in" ref={grid} {...drop}>{!library ? unread ? <Empty title="Can’t read the media" action={again}>The server didn’t answer. Nothing was changed.</Empty> : <ul className="wb-shots wb-waiting" aria-hidden="true">{Array.from({ length: 6 }, (_, n) => <li key={n}><span className="wb-tile" /><i className="wb-bone" /></li>)}</ul>
        : shown.length ? <ul className="wb-shots">{shown.map(p => <li key={p.id}><a id={`wb-picture-${p.id}`} href={`${base}/${p.id}`} aria-current={p.id === id ? 'true' : undefined}><Thumb id={p.id} pictures={pictures} /><b>{p.label}</b>{!p.alt && <span className="wb-vh">, no description</span>}
          <small>{p.id !== id && typed.has(p.id) ? 'Your words aren’t saved' : usedIn(p)}</small></a><Caution id={`wb-bare-${p.id}`} about={p.label}>{!p.alt && NO_WORDS}</Caution></li>)}</ul> : nothing}</div>
      <aside className="wb-one" aria-label="The chosen picture">{one ? <One key={id} {...{ link, pictures, typed, picture: one, place, read, base, heading: side }} mayCorrect={library!.mayAdd} onState={setState} onKept={() => setKept(n => n + 1)} />
        : <p className="wb-after">{!id || !library ? all.length ? 'Choose a picture to see where it is used and what is said about it.' : '' : <>You can’t see a picture at this address. It may not be there. <a href={base}>Close</a></>}</p>}</aside>
    </div>
    <Notices>{unread && library && <Notice actions={again}><strong>Can’t read the media.</strong> What you see may be out of date.</Notice>}</Notices>
    {adding && <AddPictures uploads={uploads} onClose={() => { setAdding(false); came.current = unread ? [] : queue.flatMap(u => u.state === 'added' && !sorted.current.has(u.id!) ? [u.id!] : []); if (came.current.length) grid.current!.scrollTop = 0; setAsked(n => n + 1); }} />}
  </>;
}

interface About { link: Connection; pictures: Pictures; picture: Picture; place: Place; read(): Promise<Library | null> }
function One({ link, pictures, typed, picture, place, read, base, heading, mayCorrect, onState, onKept }: About & { typed: Map<string, Typed>; onKept(): void; base: string; heading: React.RefObject<HTMLHeadingElement | null>; mayCorrect: boolean; onState(s: State): void }) {
  const [src, setSrc] = useState<string | null>(null), [failed, setFailed] = useState(0), [seen, setSeen] = useState<{ width: number; height: number } | null>(null), [choosing, setChoosing] = useState(false), [plan, setPlan] = useState<{ to: Picked; uses: PictureUse[] } | null>(null);
  useEffect(() => { let here = true; pictures.read(picture.id).then(s => { if (here) setSrc(s); }, () => { if (here) setSrc(''); }); return () => { here = false; }; }, [pictures, picture.id, failed]);
  // One that came with the project has no facts of its own, so measure what is on screen. A drawing has a shape and no size in pixels.
  const drawing = picture.type === 'image/svg+xml', { width, height } = drawing ? {} : picture.width ? picture : seen ?? {}, bytes = picture.bytes ?? (src && src.includes(';base64,') ? Math.floor((src.length - src.indexOf(',') - 1) * 3 / 4) : undefined);
  const facts = [drawing ? 'A drawing, sharp at any size' : width && `${width} × ${height} pixels`, bytes && `${Math.max(1, Math.round(bytes / 1000))} kB`, KINDS[picture.type ?? '']].filter(Boolean).join(', ');
  return <>
    <header><h2 ref={heading} tabIndex={-1}>{picture.label}</h2><a className="wb-square" href={base} aria-label={`Close ${picture.label}`}><Icon name="close" /></a></header>
    <div className="wb-picture">{src ? <img src={src} alt={picture.alt} onLoad={e => setSeen({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} />
      : src === '' ? <p role="alert">Can’t show it now. <button type="button" className="wb-button" onClick={() => { setSrc(null); setFailed(n => n + 1); }}>Try again</button></p> : null}</div>
    {(mayCorrect || typed.has(picture.id)) && <Correct {...{ pictures, typed, picture, read, onState, onKept }} />}
    <dl className="wb-facts">{!mayCorrect && <><div><dt>Credit</dt><dd>{picture.credit || 'None'}</dd></div><div><dt>Description</dt><dd>{picture.alt || 'None'}</dd></div></>}
      <div><dt>File</dt><dd>{facts || 'Not known'}</dd></div><div><dt>Added</dt><dd>{picture.at ? `${when(picture.at)}${picture.by ? `, by ${picture.by}` : ''}` : FROM_A_FILE.test(picture.id) ? 'From a file, with its entry' : 'With the site’s project'}</dd></div></dl>
    {picture.uses.length ? <Rows label="Used in" count={picture.uses.length}>{picture.uses.map(u => { const { href, field, kind } = place(u); return <Row key={`${u.id} ${u.field}`} title={titled(u)} detail={`${field}, ${kind}`} href={href} />; })}</Rows> : <p className="wb-after">Nothing you can see uses it now.</p>}
    {picture.uses.length > 0 && <p className="wb-after"><button type="button" className="wb-button" onClick={() => setChoosing(true)}>Put another in its place</button></p>}
    {choosing && <PictureDialog link={link} chosen={picture.id} onPick={to => setPlan({ to, uses: picture.uses })} onClose={() => setChoosing(false)} />}
    {plan && !choosing && <ReplaceDialog {...{ link, pictures, picture, place, read }} {...plan} onClose={() => setPlan(null)} />}
  </>;
}

const FIELDS: { [part in Part]: { label: string; hint: string } } = {
  label: { label: 'Name', hint: 'What it is called here. Visitors don’t see it.' }, credit: { label: 'Credit', hint: 'Who made it, or who has to be named.' },
  alt: { label: 'Suggested description', hint: 'For people who can’t see it. A page starts with these words, and each can have its own.' },
};
/** The words about a picture, saved when someone leaves a field. What they type stays, also when a colleague corrects the same picture meanwhile or they look at something else before it is saved. */
function Correct({ pictures, typed, picture, read, onState, onKept }: Pick<About, 'pictures' | 'picture' | 'read'> & { typed: Map<string, Typed>; onState(s: State): void; /** What waits to be saved began or ended. */ onKept(): void }) {
  const kept = useRef(typed.get(picture.id)), [now, setNow] = useState<Words>(() => kept.current?.words ?? wordsOf(picture)), [issues, setIssues] = useState<{ [part: string]: string }>({}), [trouble, setTrouble] = useState<'denied' | 'unknown' | ''>(''), [clash, setClash] = useState<Part[]>(kept.current?.clash ?? []);
  /** What `now` was made from, with its revision. */
  const base = useRef<Typed['base']>(kept.current?.base ?? picture), latest = useRef(now), saving = useRef(false), /** What had no clear answer, so it may be there already. */ sent = useRef<Words[]>([]), here = useRef(true), id = useId();
  const put = (words: Words, apart = clash) => {
    latest.current = words;
    if (!here.current && typed.get(picture.id) !== kept.current) return; // They are back here already, and typed on.
    const had = typed.has(picture.id);
    kept.current = sameWords(words, base.current) ? undefined : { words, base: base.current, clash: apart };
    if (kept.current) typed.set(picture.id, kept.current); else typed.delete(picture.id);
    if (had !== typed.has(picture.id)) onKept();
    if (here.current) setNow(words);
  };
  // What wasn’t saved when they left is saved now, after a look at what a colleague did meanwhile.
  useEffect(() => { here.current = true; if (kept.current) { onState('Not saved'); void again.current(); } return () => { here.current = false; }; }, []);
  // A colleague’s words come in where this person has typed nothing.
  useEffect(() => { if (picture.revision > base.current.revision && !saving.current && !sent.current.length && sameWords(latest.current, base.current)) { base.current = picture; put(wordsOf(picture)); } }, [picture]);
  const tell = (s: State) => { if (here.current) onState(s); };
  const save = async (): Promise<void> => {
    if (saving.current || clash.length) return;
    saving.current = true; setTrouble(''); setIssues({});
    for (let tries = 0; tries < 4; tries++) {
      const words = trimmed(latest.current);
      if (sameWords(words, base.current) && !sent.current.length) { put(words); if (tries) tell('Saved'); break; }
      tell('Saving');
      const said = await pictures.correct(picture.id, base.current.revision, words), fresh = said.status === 'saved' || said.status === 'stale' ? (await read())?.pictures.find(p => p.id === picture.id) : undefined;
      if (said.status === 'saved') {
        sent.current = [];
        const more = !sameWords(trimmed(latest.current), words), now = fresh ?? { ...base.current, ...words }; // They typed on, and a colleague can have been here since.
        const { words: both, clash: apart } = settleWords(words, more ? latest.current : words, now);
        base.current = now; put(both, apart); tell(apart.length ? 'Not saved' : 'Saved');
        if (apart.length) { if (here.current) setClash(apart); break; }
        if (more) continue; break;
      }
      tell('Not saved');
      if (said.status === 'stale' && fresh) { // A colleague corrected it meanwhile. Both are kept, unless they are about the same words.
        // What had no answer and is there now was this person’s own, so changing it again isn’t a clash.
        const mine = sent.current, was = mine.length ? Object.fromEntries(PARTS.map(p => [p, mine.some(m => m[p] === fresh[p]) ? fresh[p] : base.current[p]])) as unknown as Words : base.current; sent.current = [];
        const { words: both, clash: apart } = settleWords(was, trimmed(latest.current), fresh);
        base.current = fresh; put(both, apart);
        if (!apart.length) continue;
        if (here.current) setClash(apart);
      } else { if (said.status === 'unknown') sent.current.push(words); if (!here.current) break; if (said.status === 'invalid' && Object.keys(said.issues).length) setIssues(said.issues); else setTrouble(said.status === 'denied' ? 'denied' : 'unknown'); }
      break;
    }
    saving.current = false;
  };
  const decide = (part: Part, value: string) => { const left = clash.filter(p => p !== part); put({ ...latest.current, [part]: value }, left); setClash(left); if (sameWords(trimmed(latest.current), base.current)) onState(''); if (!left.length) setTimeout(() => again.current()); };
  const again = useRef(save); again.current = save;
  const field = (part: Part) => { const { label, hint } = FIELDS[part], wrong = issues[part] && `Not saved. ${issues[part]}`, bare = part === 'alt' && !now.alt.trim() && !base.current.alt;
    const props = { id: `${id}-${part}`, value: now[part], autoComplete: 'off', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { put({ ...latest.current, [part]: e.currentTarget.value.replace(/\n/g, ' ') }); onState(''); }, onBlur: () => void save(),
      'aria-describedby': `${wrong || bare ? `${id}-${part}-wrong ` : ''}${id}-${part}-hint`, 'aria-invalid': wrong ? true as const : undefined };
    return <div key={part} className="wb-asked"><span><label htmlFor={`${id}-${part}`}>{label}</label> <Caution id={`${id}-${part}-wrong`} about={label} tone={wrong ? 'stop' : 'caution'}>{wrong || bare && NO_WORDS}</Caution></span>
      {part === 'alt' ? <textarea {...props} rows={3} /> : <input {...props} onKeyDown={e => { if (e.key === 'Enter') void save(); }} />}<small id={`${id}-${part}-hint`}>{hint}</small></div>; };
  const part = clash[0];
  return <div className="wb-create" role="group" aria-label="What is said about it">{PARTS.map(field)}
    {(trouble || part) && createPortal(part ? <Notice choice={{ label: `Two values for ${FIELDS[part].label}`, of: [{ value: latest.current[part].trim() || 'Nothing', does: 'Use yours', onSelect: () => decide(part, latest.current[part]) }, { value: base.current[part] || 'Nothing', does: 'Keep what a colleague wrote', onSelect: () => decide(part, base.current[part]) }] }}>
      <strong>{FIELDS[part].label} has two values, choose one.</strong> Someone corrected it while you were writing.</Notice>
      : trouble === 'denied' ? <Notice actions={<button type="button" className="wb-button" onClick={() => setTrouble('')}>Close</button>}><strong>You can’t correct this now.</strong> Nothing was saved. Your words are still here to copy.</Notice>
        : <Notice actions={<button type="button" className="wb-button" onClick={() => void save()}>Try again</button>}><strong>Your words may not be saved.</strong> The server didn’t give a clear answer. Trying again is safe.</Notice>, document.querySelector('#wb-main>.wb-notices')!)}
  </div>;
}
