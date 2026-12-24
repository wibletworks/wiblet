import { useEffect, useId, useRef, useState } from 'react';
import type { Connection } from './connection.ts';
import type { Library, Picture, Pictures, PictureUse, Words } from './picture-connection.ts';
import { AddPictures, Find, PICTURES, Thumb, useLibrary } from './picture-library.tsx';

/** Where a use is: the address of its entry, what the field is called, and what its kind of entry is called. */
export type Place = (use: PictureUse) => { href: string; field: string; kind: string };
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const KINDS: { [type: string]: string } = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP', 'image/svg+xml': 'SVG' };
const titled = (u: PictureUse) => u.title || 'One without a title';

/** Every picture this person may use on the site, or the one that the address names. The server decides everything. This only asks. */
export function PicturesScreen({ link, at, place }: { link: Connection; at: string; place: Place }) {
  const { pictures, uploads, library, unread, read } = useLibrary(link);
  const id = at.slice(PICTURES.length + 1), one = library?.pictures.find(p => p.id === id), last = useRef('');
  // Back from one picture, the keyboard goes to where it was. After the screen’s own move to the top.
  useEffect(() => {
    const from = last.current; last.current = id;
    if (id || !from) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(`.wb-pictures a[href="${PICTURES}/${CSS.escape(from)}"]`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [id]);
  const trouble = <>{!library && !unread && <p role="status">Reading the pictures…</p>}
    {unread && <p role="alert">Can’t read the pictures.{library ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}</>;
  if (id) return <div className="wb-list wb-library"><p><a href={PICTURES}>All pictures</a></p>
    {one ? <One key={id} {...{ pictures, picture: one, place, read }} mayCorrect={library!.mayAdd} />
      : <><h1>Pictures</h1>{trouble}{library && <p role="alert">You can’t see a picture at this address. It may not be there.</p>}</>}
    {one && trouble}</div>;
  return <div className="wb-list wb-library"><h1>Pictures</h1>
    <p>Every picture you can use on this site. One that is here never changes: to use a better version, add it and put it in the old one’s place.</p>
    {library?.mayAdd && <AddPictures uploads={uploads} />}
    {trouble}
    {library && <Find library={library} tile={p => <a href={`${PICTURES}/${p.id}`}><Thumb id={p.id} pictures={pictures} /><strong>{p.label}</strong>{p.credit && <span>{p.credit}</span>}
      <span>{p.uses.length ? `Used in ${p.uses.length} ${p.uses.length === 1 ? 'place' : 'places'}` : 'Not used anywhere you can see'}</span></a>} />}
  </div>;
}

interface About { pictures: Pictures; picture: Picture; place: Place; read(): Promise<Library | null> }
function One({ pictures, picture, place, read, mayCorrect }: About & { mayCorrect: boolean }) {
  const [src, setSrc] = useState<string | null>(null), [failed, setFailed] = useState(0), [seen, setSeen] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => { let here = true; pictures.read(picture.id).then(s => { if (here) setSrc(s); }, () => { if (here) setSrc(''); }); return () => { here = false; }; }, [pictures, picture.id, failed]);
  // One that came with the project has no facts of its own, so measure what is on screen. A drawing has no size in pixels.
  const { width, height } = picture.width ? picture : picture.type !== 'image/svg+xml' && seen || {}, bytes = picture.bytes ?? (src && src.includes(';base64,') ? Math.floor((src.length - src.indexOf(',') - 1) * 3 / 4) : undefined);
  const facts = [width && `${width} × ${height} pixels`, bytes && `${Math.max(1, Math.round(bytes / 1000))} kB`, KINDS[picture.type ?? '']].filter(Boolean).join(', ');
  return <><h1>{picture.label}</h1>
    <div className="wb-picture">{src ? <img src={src} alt={picture.alt} onLoad={e => setSeen({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} />
      : src === '' ? <p role="alert">Can’t show it now. <button type="button" className="wb-button" onClick={() => { setSrc(null); setFailed(n => n + 1); }}>Try again</button></p> : <p role="status">Reading the picture…</p>}</div>
    <dl className="wb-facts"><div><dt>File</dt><dd>{facts || 'Not known'}</dd></div>
      <div><dt>Added</dt><dd>{picture.at ? `${when(picture.at)}${picture.by ? `, by ${picture.by}` : ''}` : 'With the site’s project'}</dd></div>
      {!mayCorrect && <><div><dt>Credit</dt><dd>{picture.credit || 'None'}</dd></div><div><dt>Description</dt><dd>{picture.alt || 'None'}</dd></div></>}</dl>
    {mayCorrect && <Correct {...{ pictures, picture, read }} />}
    <h2 id="wb-used">Where it is used</h2>
    {picture.uses.length ? <ul aria-labelledby="wb-used">{picture.uses.map(u => { const { href, field, kind } = place(u); return <li key={`${u.id} ${u.field}`}><a href={href}>{titled(u)}<span>{field}, {kind}</span></a></li>; })}</ul>
      : <p>Nothing you can see uses it now.</p>}
  </>;
}

/** The words about a picture. What someone types stays, also when a colleague corrects them meanwhile. */
function Correct({ pictures, picture, read }: Pick<About, 'pictures' | 'picture' | 'read'>) {
  const [base, setBase] = useState(picture), [typed, setTyped] = useState<Words | null>(null), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(''), [problem, setProblem] = useState(''), [issues, setIssues] = useState<{ [part: string]: string }>({}), note = useId(), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => { if (!typed && picture.revision > base.revision) setBase(picture); }, [picture, typed, base]);
  const now: Words = typed ?? base, set = (part: keyof Words) => (e: React.ChangeEvent<HTMLInputElement>) => { setTyped({ label: now.label, credit: now.credit, alt: now.alt, [part]: e.currentTarget.value }); setSaid(''); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const sent: Words = { label: now.label, credit: now.credit, alt: now.alt }, words = { label: now.label.trim(), credit: now.credit.trim(), alt: now.alt.trim() };
    setBusy(true); setSaid(''); setProblem(''); setIssues({});
    const answer = await pictures.correct(picture.id, base.revision, words), fresh = answer.status === 'saved' || answer.status === 'stale' ? (await read())?.pictures.find(p => p.id === picture.id) : undefined;
    if (!here.current) return;
    setBusy(false);
    if (answer.status === 'saved') { setBase(fresh ?? { ...base, ...words }); setTyped(t => t && JSON.stringify(t) !== JSON.stringify(sent) ? t : null); setSaid('Saved. Lists of pictures have these words now. Pages that visitors have stay as they are.'); }
    else if (answer.status === 'invalid') { setIssues(answer.issues); if (!Object.keys(answer.issues).length) setProblem('That wasn’t accepted. Check it and try again.'); }
    else if (answer.status === 'denied') setProblem('You can’t correct this now. Nothing was saved.');
    else if (answer.status === 'unknown') setProblem('The server didn’t give a clear answer, so this may or may not have been saved. Save again. That can’t do any harm.');
    else if (fresh) { setBase(fresh); setTyped(words); setProblem(`Someone corrected this meanwhile. It now has the name “${fresh.label}”, ${fresh.credit ? `the credit “${fresh.credit}”` : 'no credit'} and ${fresh.alt ? `the description “${fresh.alt}”` : 'no description'}. Yours is still here and isn’t saved. Save again to use yours.`); }
    else setProblem('Someone corrected this meanwhile, and what it says now can’t be read. Nothing was saved. Save again in a moment.');
  };
  const input = (part: keyof Words, label: string, hint?: string) => <label>{label}<input autoComplete="off" value={now[part]} onChange={set(part)} {...(issues[part] ? { 'aria-invalid': true, 'aria-describedby': note } : {})} />{hint && <small>{hint}</small>}</label>;
  return <form className="wb-create" aria-label="What it is called" onSubmit={e => void save(e)}>
    {input('label', 'Name')}{input('credit', 'Credit', 'Who made it, or who has to be named.')}{input('alt', 'Suggested description', 'For people who can’t see it. A page starts with these words, and each can have its own.')}
    {(problem || Object.keys(issues).length > 0) && <p role="alert" id={note}>{problem || Object.values(issues).join(' ')}</p>}
    <button className="wb-button" data-main aria-disabled={busy}>{busy ? 'Saving…' : 'Save the words'}</button><p role="status">{said}</p>
  </form>;
}
