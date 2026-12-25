import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { accessOf, addressFor, Caution, Dialog, Empty, FieldToolsContext, Icon, isAddress, itemsOf, Notice, Notices, PageHead, PreviewFrame, room, Row, Rows, Said, Status, switching, tidyAddress, Waiting, Words, type Body, type ControlProps, type DraftSession, type Field, type FieldTools, type MoreItem, type PageTemplate, type PreviewAdapter, type PreviewSource, type RecordSchema, type SessionState } from '../src/index.ts';
import { MENU, PAGE } from '../src/site.ts';
import type { Collection, Connection } from './connection.ts';
import { draftAt } from './draft-address.ts';
import { seesAll } from './on-site.ts';
import type { Changes } from './release-area.tsx';
import { goneFrom, movedFrom, type ServedAt } from './served-at.ts';
import { SiteStore, type SiteState } from './site-content.ts';
import type { SiteCode } from './site-code/site-code.ts';
import { listed, madeAddress, lookAt, titleOf, type Everything, type Listed } from './site-preview.ts';
import { useAway, useWhole } from './use-site-code.ts';
import { lower } from './words.ts';

export const PAGES = '#/pages', LOOK = `${PAGES}/look`;

/** The whole site as this person may read it. It is read again every few seconds, by its mark, while someone is looking. */
export function useSite(link: Connection, on: boolean, often = 4000): { store: SiteStore; state: SiteState } {
  const store = useMemo(() => new SiteStore(link), [link]), state = useSyncExternalStore(store.subscribe, store.get, store.get);
  useEffect(() => {
    if (!on) return;
    const see = () => { if (document.visibilityState === 'visible') void store.read(false); };
    void store.read();
    const every = setInterval(see, often);
    addEventListener('focus', see); addEventListener('visibilitychange', see);
    return () => { clearInterval(every); removeEventListener('focus', see); removeEventListener('visibilitychange', see); };
  }, [store, on, often]);
  return { store, state };
}

export interface Site { code: SiteCode; collections: Collection[]; store: SiteStore; state: SiteState; /** Where an entry is edited. `collection` is for one that was made a moment ago. */ address(id: string, collection?: string): string }
const pagesOf = (collections: Collection[]) => collections.find(c => c.part === 'pages');

/** What visitors have of a page or a menu, in a word for its row. With several stages it is about the one named, because “published” wouldn’t say where. */
export const standing = (changes: Changes | undefined, id: string, stage?: string) => changes && (changes.get(id) === 'new' ? <Status tone="draft">{stage ? `Not on ${stage} yet` : 'Not published yet'}</Status> : changes.has(id) ? <Status tone="draft">Changed</Status> : <Status tone="ok">{stage ? `On ${stage}` : 'Published'}</Status>);

export interface PagesProps extends Site { link: Connection; /** What visitors have of each page. Undefined while that isn’t known, or where this person can’t compare. */ changes: Changes | undefined; /** Which stage that is about. Left out on a site with one. */ stage?: string | undefined; /** The address this screen is open at. */ at: string }
export function PagesScreen(p: PagesProps) {
  return p.at.startsWith(`${LOOK}/`) ? <LookAt key={p.at} {...p} path={p.at.slice(LOOK.length)} /> : <PageList {...p} />;
}

/** Opens the draft of a page in a whole window, in a tab of its own. */
const FullScreenLink = ({ path, ready = true }: { path: string; /** Until then it only keeps its room. */ ready?: boolean }) => <a className="wb-button" style={ready ? undefined : { visibility: 'hidden' }} href={draftAt(path)} target="_blank" rel="noopener" aria-label="Full screen preview, in a new tab"><Icon name="full" />Full screen preview</a>;

/** So many of the site’s entries have their pages listed here. The rest are in their own list. */
const FEW = 20;
function PageList(p: PagesProps) {
  const { collections, state: { content, failed }, address } = p, pages = pagesOf(collections), main = collections.find(c => c.main);
  const all = useWhole(p.code, collections, content), away = useAway(p.code), rows = useMemo(() => all && listed(all), [all]);
  const { changes, stage } = p, [making, setMaking] = useState(false), [unclear, setUnclear] = useState<string | null>(null), again = <button type="button" className="wb-button" onClick={() => void p.store.read()}>Try again</button>;
  const status = (r: Listed) => <span className="wb-slot" data-stages={stage && ''}>{r.twice ? <Status tone="stop">Address used twice</Status> : r.entry === undefined ? <Status tone="none">In the site’s code</Status>
    : !r.template ? <Status tone="stop">Needs a template</Status> : !r.path || rows?.off.includes(r) ? <Status tone="none">Off the site</Status>
      : standing(changes, r.entry, stage)}</span>;
  const row = (r: Listed) => <Row key={`${r.entry ?? ''} ${r.path}`} title={r.label} detail={r.path} icon="page" level={r.level} href={r.entry === undefined ? `${LOOK}${r.path}` : address(r.entry)} status={status(r)} end={r.template} />;
  return <>
    <PageHead title="Pages" actions={all !== null && <><FullScreenLink path="/" />{pages?.mayAdd && <button type="button" className="wb-button" data-main="" style={all ? undefined : { visibility: 'hidden' }} onClick={() => setMaking(true)}><Icon name="add" />New page</button>}</>} />
    <div className="wb-body wb-sitelist">
      {content === undefined || all === undefined ? failed && !content ? <div role="alert"><Empty title="Can’t read the pages." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div> : <Waiting label="Reading the pages…" rows={4} />
        : !rows ? <Empty title="Can’t list the pages.">{away ? 'This is tried again by itself. If it stays like this, reload this page or use another browser.' : 'The site’s template stopped while it was listing them. Whoever looks after its code has to correct that.'} Your {main && !main.unused ? lower(main.plural) : 'entries'} are safe.</Empty>
          : rows.site.length + rows.records.length + rows.off.length === 0 ? <Empty whole away={failed} spot={seesAll(collections) ? 'pages' : undefined} title="There are no pages yet.">{pages?.mayAdd ? 'Make the first one from a template that the site offers.' : 'The site’s template has none, and nobody has made one.'}</Empty> : <>
            {rows.site.length > 0 && <Rows label="On the site" count={rows.site.length} note={changes && stage && `compared with ${stage}`}>{rows.site.map(row)}</Rows>}
            {rows.off.length > 0 && <Rows label="Off the site" count={rows.off.length}>{rows.off.map(row)}</Rows>}
            {collections.map(c => { const its = rows.records.filter(r => all!.entries[r.record!]?.collection === c.id); return its.length > 0 && <Rows key={c.id} label={c.plural} count={its.length}>
              {/* One that can’t go out is never among the rest. */}
              {its.filter((r, n) => n < FEW || r.twice).map(r => <Row key={`${r.record} ${r.path}`} title={r.label} detail={r.path} icon="entries" href={address(r.record!)} status={<span className="wb-slot" data-stages={stage && ''}>{r.twice && <Status tone="stop">Address used twice</Status>}</span>} end={c.label} />)}
              {its.length > FEW && <Row title={`All ${its.length} ${lower(c.plural)}`} icon="entries" href={c.main ? address('') : address('', c.id)} />}</Rows>; })}
            {rows.site.some(r => r.entry === undefined) && <p className="wb-after">The words of a page in the site’s code are changed by a developer. Open one to see it as it is now.</p>}</>}
    </div>
    <Notices>{failed && content && <Notice actions={again}>Can’t read the pages. What you see may be out of date.</Notice>}
      {unclear && <Notice actions={<button type="button" className="wb-button" onClick={() => setUnclear(null)}>OK</button>}>The server gave no clear answer, so “{unclear}” may or may not have been made. If it was, it is in this list.</Notice>}</Notices>
    {making && pages && all && <NewPage link={p.link} pages={pages} all={all} onClose={name => { setMaking(false); setUnclear(name ?? null); }} onUnsure={() => void p.store.read()} onMade={id => { void p.store.read(); location.hash = address(id, pages.id); }} />}
  </>;
}

/** What has this address already, in words, or null. `except` is the page it is for. */
const taken = (all: Everything, path: string, except?: string): string | null => {
  const other = all.pages.find(p => p.path === path && p.entry !== except) ?? Object.entries(all.entries).filter(([id, e]) => id !== except && pagesOf(all.collections)?.id === e.collection && e.body[PAGE.path] === path).map(([entry]) => ({ entry, path, label: '' }))[0];
  return !other ? null : other.entry ? `${titleOf(all, other.entry)} has the address ${path} already.` : `The site’s code has a page at ${path} already.`;
};

const MARKED = 'Not done yet. Look at what is marked.';
function NewPage({ link, pages, all, onClose, onMade, onUnsure }: { link: Connection; pages: Collection; all: Everything; /** With the title of one that may or may not have been made. */ onClose(unclear?: string): void; onMade(id: string): void; /** It may have been made, so the list is worth reading again. */ onUnsure(): void }) {
  const templates = pages.templates ?? [], id = useId();
  const [template, setTemplate] = useState(templates[0]?.id ?? ''), [title, setTitle] = useState(''), [typed, setTyped] = useState<string | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [issues, setIssues] = useState<Record<string, string>>({}), unclear = useRef<string | undefined>(undefined), close = () => onClose(unclear.current);
  /** One request for each thing asked, so that asking again after no clear answer can’t make a second page. */
  const asked = useRef(new Map<string, string>()), address = typed ?? addressFor(title);
  const here = useRef(true), form = useRef<HTMLFormElement>(null), [refused, setRefused] = useState(0);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => { if (refused) form.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus(); }, [refused]);
  /** What is wrong with a field goes beside it, and the keyboard goes there. The form’s own line says to look, which is also read out when the keyboard was there already. */
  const refuse = (wrong: Record<string, string>) => { setIssues(wrong); setSaid(MARKED); setRefused(n => n + 1); };
  const make = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const path = tidyAddress(address), name = title.trim();
    setSaid('');
    if (!name) return refuse({ title: 'Give the page a title. You can change it later.' });
    if (!isAddress(path)) return refuse({ address: path ? 'Use letters, digits and dashes, as in /find-us.' : 'Give the page an address, such as /find-us.' });
    const key = JSON.stringify([name, path, template]), before = asked.current.get(key), operationId = before ?? crypto.randomUUID();
    // Asked before with no clear answer, it may be this very page that has the address by now.
    const other = before ? null : taken(all, path);
    if (other) return refuse({ address: other });
    asked.current.set(key, operationId); setBusy(true); setIssues({});
    const now = await link.create(name, operationId, pages.id, { [PAGE.path]: path, [PAGE.template]: template }).catch(() => null);
    if (!now) return; // The session ended, which has its own screen.
    setBusy(false);
    if (!here.current) return onUnsure(); // They have gone elsewhere, so don’t take them anywhere.
    if (now.status === 'created') return onMade(now.entry.id);
    if (now.status === 'unknown') { unclear.current = name; onUnsure(); }
    if (now.status === 'refused' && now.about !== 'values') return refuse(now.about === 'address' ? { address: `Another page has the address ${path} already.` } : { title: 'That title wasn’t accepted. Change it.' });
    setSaid(now.status === 'unknown' || (now.status === 'denied' && before) ? 'The server gave no clear answer, so the page may or may not be there. Trying again can’t make a second one.'
      : now.status === 'denied' ? 'You don’t have permission to make a page.' : 'That template isn’t offered any more. Choose another.');
  };
  const right = (part: string) => { if (issues[part]) { setIssues({}); setSaid(''); } };
  const wrong = (part: string) => ({ id: `${id}-${part}`, 'aria-invalid': issues[part] ? true as const : undefined, 'aria-describedby': issues[part] && `${id}-${part}-wrong` });
  const label = (part: string, words: string) => <span><label htmlFor={`${id}-${part}`}>{words}</label> <Caution id={`${id}-${part}-wrong`} about={words} tone="stop">{issues[part]}</Caution></span>;
  return <Dialog title="New page" detail="Only people who work on this site see it until it is published." onClose={close} busy={busy}>
    <form ref={form} className="wb-create wb-newpage" onSubmit={e => void make(e)}>
      {templates.length > 1 && <fieldset><legend>Template</legend>{templates.map(t => <label key={t.id} className="wb-pick"><input type="radio" name="template" checked={template === t.id} onChange={() => setTemplate(t.id)} /><span><b>{t.label}</b>{t.help && <small>{t.help}</small>}</span></label>)}</fieldset>}
      <div className="wb-asked">{label('title', 'Title')}<input name="title" autoComplete="off" autoFocus value={title} {...wrong('title')} onChange={e => { setTitle(e.currentTarget.value); right('title'); if (typed === null) right('address'); }} /></div>
      <div className="wb-asked">{label('address', 'Address')}<input name="address" autoComplete="off" autoCapitalize="none" spellCheck={false} value={address} placeholder="/find-us" {...wrong('address')} onChange={e => { setTyped(e.currentTarget.value); right('address'); }} onBlur={() => { if (typed !== null) setTyped(typed.trim() ? tidyAddress(typed) : null); }} /></div>
      <Said>{said}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) close(); }}>Cancel</button><button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Make the page', 'Making it…']} show={busy ? 1 : 0} /></button></div>
    </form></Dialog>;
}

const nothing = () => {};
/** A page as it stands, to look at. Its links lead on, to where each page is changed or shown. */
function LookAt({ path, ...p }: PagesProps & { path: string }) {
  const { code, collections, state: { content, failed }, store } = p, all = useWhole(code, collections, content), away = useAway(code), late = useSyncExternalStore(store.pictures.subscribe, store.pictures.count, store.pictures.count);
  const page = all?.pages.find(x => x.path === path), [phone, setPhone] = useState(false), [said, setSaid] = useState(''), again = <button type="button" className="wb-button" onClick={() => void store.read()}>Try again</button>;
  const adapter = useMemo((): PreviewAdapter => ({ pages: () => [], showing: async () => [], render: ({ still }) => content ? lookAt({ code, collections, content, pictures: store.pictures }, path, 'editor', { still }) : Promise.reject(new Error('not read yet')) }), [code, collections, content, store, path, late, away]);
  const source = useMemo<PreviewSource>(() => ({ kind: 'draft', body: {} }), []);
  const go = (href: string) => {
    const to = all?.pages.find(x => x.path === href.split(/[?#]/)[0]), record = to && to.entry === undefined ? to.path.split('/').find(part => Object.hasOwn(all!.records, part)) : undefined;
    if (to) location.hash = to.entry ? p.address(to.entry) : record ? p.address(record) : `${LOOK}${to.path}`; else setSaid(`${href} isn’t a page of this site.`);
  };
  return <>
    <PageHead crumb={{ label: 'Pages', href: PAGES }} title={page?.label ?? path}
      actions={<><div className="wb-segment" role="group" aria-label="Page size"><button type="button" aria-pressed={!phone} aria-label="Desktop" onClick={() => setPhone(false)}><Icon name="desktop" /></button><button type="button" aria-pressed={phone} aria-label="Phone" onClick={() => setPhone(true)}><Icon name="phone" /></button></div><FullScreenLink path={path} ready={!!page} /></>} />
    {!content && failed ? <div role="alert"><Empty title="Can’t read this page." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div>
      : all === null ? <Empty title="Can’t show this page.">{away ? 'This is tried again by itself. If it stays like this, reload this page or use another browser.' : 'The site’s template stopped while it was listing its pages. Whoever looks after its code has to correct that.'}</Empty> : all && !page ? <Empty whole away={failed} spot={seesAll(collections) ? 'search' : undefined} title="There is no such page." action={<a className="wb-button" href={PAGES}>See all pages</a>}>{path} isn’t an address on this site now.</Empty> : <>
      <p className="wb-why">{path} · The words of this page are in the site’s code, so a developer changes them. What it lists is changed where it is kept.</p>
      <div className="wb-look">{all && <PreviewFrame adapter={adapter} recordId="" path={path} source={source} mode="browse" fit={phone ? 'phone' : 'desktop'} pointing={null} label="" nameFields={() => ''} reveal={0} focus={0} onPoint={nothing} onKey={nothing} onBrowse={go} />}
        {said && <p className="wb-float" role="status">{said} <button type="button" onClick={() => setSaid('')}>Close</button></p>}</div></>}
    <Notices>{failed && content && <Notice actions={again}>Can’t read the site. What you see may be out of date.</Notice>}</Notices>
  </>;
}

// ---- One page in the editor ----

interface Changing { templates: PageTemplate[]; ask(what: 'template' | 'off'): void }
const ChangingContext = createContext<Changing>({ templates: [], ask: nothing });

function TemplateControl({ value, locked, common }: ControlProps) {
  const { templates, ask } = useContext(ChangingContext), now = templates.find(t => t.id === value);
  return <span className="wb-with"><span className="wb-now">{now?.label ?? (value ? 'No longer offered' : 'None yet')}</span>{!locked && <button type="button" className="wb-button" data-focus="" aria-describedby={[common['aria-labelledby'], common['aria-describedby']].filter(Boolean).join(' ')} onKeyDown={common.onKeyDown} onClick={() => ask('template')}>Change</button>}</span>;
}
const CONTROLS = { [PAGE.template]: TemplateControl };

export interface SiteFieldsProps extends Site {
  entry: string; schema: RecordSchema; session: DraftSession; draft: SessionState; preview: PreviewAdapter;
  /** Each place where visitors have the page now, with its address there. */
  servedAt: ServedAt[];
  /** The site has several stages, so each is named. */
  several: boolean;
  /** Gets what else can be done with this entry, for the menu in its top row. */
  children(more: MoreItem[]): React.ReactNode;
}
/** What the fields of a page, a menu and the like need to know of the rest of the site, and the two changes to a page that ask first. */
export function SiteFields({ preview, children, ...p }: SiteFieldsProps) {
  const { more, around } = useSiteFields(p);
  return around(children(more), preview);
}
/** The same for a screen that also needs it outside of what it draws. `around` goes round the fields, and draws what is asked. */
export function useSiteFields({ entry, schema, session, draft, servedAt, several, ...site }: Omit<SiteFieldsProps, 'preview' | 'children'>): { tools: FieldTools; more: MoreItem[]; around(fields: React.ReactNode, preview: PreviewAdapter): React.ReactNode } {
  const { code, collections, state: { content } } = site, all = useWhole(code, collections, content), [asked, setAsked] = useState<{ entry: string; what: 'template' | 'off' } | null>(null), asking = asked?.entry === entry ? asked.what : null, ask = useCallback((what: 'template' | 'off' | null) => setAsked(what && { entry, what }), [entry]);
  useEffect(() => () => setAsked(null), [entry]); // A question is about the page it was asked for, and goes with it.
  const pages = pagesOf(collections), main = collections.find(c => c.main), kept = !!content && content.entries[entry]?.collection === pages?.id || schema.fields.some(f => f.id === PAGE.template);
  const changing = useMemo<Changing>(() => ({ templates: pages?.templates ?? [], ask }), [pages, ask]);
  const tools = useMemo<FieldTools>(() => {
    const entries = content?.entries ?? {}, of = (id: string | undefined) => !id ? [] : Object.keys(entries).filter(e => entries[e]!.collection === id).map(value => ({ value, label: titleOf({ entries, collections }, value) })).sort((a, b) => a.label < b.label ? -1 : 1);
    return {
      controls: CONTROLS, unread: !content, targets: [{ label: 'Pages', of: of(pages?.id) }, { label: main?.plural ?? '', of: of(main?.id) }].filter(g => g.of.length), onEmpty: () => ask('off'),
      warn(fieldId, body) {
        const path = body[PAGE.path];
        if (fieldId === PAGE.path && typeof path === 'string' && path) return (all && taken(all, path, entry)) ?? movedFrom(servedAt, path);
        const its = collections.find(c => c.id === content?.entries[entry]?.collection), made = all && its?.drawn && madeAddress(its, entry, body);
        if (made && made.field === fieldId) { const other = taken(all, made.path, entry); if (other) return `${other} Another ${lower(its!.fields.find(f => f.id === fieldId)?.label ?? 'name')} gives this another address. It can’t be published like this.`; if (String(body[fieldId] ?? '').trim()) return movedFrom(servedAt, made.path); }
        if (fieldId !== MENU.items || !all) return null;
        const lost = itemsOf(body[MENU.items]).filter(i => 'entry' in i && i.entry && !all.pages.some(x => x.entry === i.entry || x.path.split('/').includes(i.entry))).map(i => i.label);
        return lost.length ? `${lost.join(' and ')} ${lost.length === 1 ? 'goes to a page that is' : 'go to pages that are'} off the site. The menu can’t be published like this.` : null;
      },
    };
  }, [all, content, collections, pages, main, entry, ask, JSON.stringify(servedAt)]);
  const inMenus = Object.keys(content?.entries ?? {}).filter(id => itemsOf(content!.entries[id]!.body[MENU.items]).some(i => 'entry' in i && i.entry === entry)).map(id => titleOf({ entries: content!.entries, collections }, id));
  const path = draft.body[PAGE.path], title = String(draft.body[PAGE.title] ?? '') || 'this page', may = kept && accessOf(draft, PAGE.path) === 'edit' && Object.hasOwn(draft.body, PAGE.path);
  return { tools, more: may ? [{ label: 'Take off the site', stop: true, disabled: !path, onSelect: () => ask('off') }] : [], around: (fields, preview) => <ChangingContext value={changing}><FieldToolsContext value={tools}>
    {fields}
    {asking === 'off' && <Dialog title={`Take ${title} off the site?`} onClose={() => ask(null)}
      detail={`${servedAt.length ? `${goneFrom(servedAt, several)} ` : ''}${inMenus.length ? `${inMenus.join(' and ')} still ${inMenus.length === 1 ? 'goes' : 'go'} to it. Take it out there too before you publish this. ` : ''}Its words stay here, and it comes back when you give it an address.`}>
      <div className="wb-actions"><button type="button" className="wb-button" autoFocus onClick={() => ask(null)}>Cancel</button><button type="button" className="wb-button" data-stop="" onClick={() => { ask(null); session.hold(PAGE.path, null); session.edit(PAGE.path, null); }}>Take it off the site</button></div></Dialog>}
    {asking === 'template' && <ChangeTemplate templates={pages?.templates ?? []} fields={schemaOf(pages)} entry={entry} title={title} body={draft.body} preview={preview} onClose={() => ask(null)} onUse={to => { ask(null); session.edit(PAGE.template, to); }} />}
  </FieldToolsContext></ChangingContext> };
}
const schemaOf = (c: Collection | undefined) => (c?.fields ?? []) as unknown as Field[];

/** The page as it is and as another template draws it, before anything is changed. */
function ChangeTemplate({ templates, fields, entry, title, body, preview, onClose, onUse }: { templates: PageTemplate[]; fields: Field[]; entry: string; title: string; body: Body; preview: PreviewAdapter; onClose(): void; onUse(id: string): void }) {
  const now = templates.find(t => t.id === body[PAGE.template]), [to, setTo] = useState(templates.find(t => t !== now)?.id ?? now?.id ?? ''), next = templates.find(t => t.id === to);
  /** As tall as the longest of these lists, so that choosing another template moves nothing. The second is for a phone, where they are one above the other with space between. */
  const long = templates.map(t => Object.values(switching(fields, templates, body, t.id)).map(l => Math.max(1, l.length))), tall = [Math.max(1, ...long.flat()) + 1, Math.max(3, ...long.map(l => l.reduce((a, b) => a + b))) + 3];
  const { kept, hidden, needed } = switching(fields, templates, body, to), path = preview.pages(entry)[0]?.path ?? '';
  const sides = useMemo((): [string, PreviewSource][] => [[now ? `Now, ${now.label}` : 'Now', { kind: 'draft', body }], [`With ${next?.label ?? 'another'}`, { kind: 'draft', body: { ...body, [PAGE.template]: to } }]], [body, to]);
  const list = (label: string, of: Field[], none: string) => <section><h3>{label}</h3>{of.length ? <ul>{of.map(f => <li key={f.id}>{f.label}</li>)}</ul> : <p>{none}</p>}</section>;
  return <Dialog title={`Change the template of ${title}`} detail="Nothing changes until you choose the button at the end. You can come back to this template later." onClose={onClose}>
    <div className="wb-switch">
      <fieldset><legend className="wb-vh">Template</legend>{templates.map(t => <label key={t.id} className="wb-pick"><input type="radio" name="to" checked={to === t.id} autoFocus={to === t.id} onChange={() => setTo(t.id)} /><span><b>{t.label}{t === now && <small> · in use</small>}</b>{t.help && <small>{t.help}</small>}</span></label>)}</fieldset>
      <div className="wb-sides">{sides.map(([label, source], n) => <figure key={n}><figcaption>{label}</figcaption><PreviewFrame adapter={preview} recordId={entry} path={path} source={source} mode="browse" fit="desktop" title={label} pointing={null} label="" nameFields={() => ''} reveal={0} focus={0} onPoint={nothing} onKey={(k: 'Escape' | 'p') => { if (k === 'Escape') onClose(); }} onBrowse={nothing} /></figure>)}</div>
      <div className="wb-fate" style={{ minHeight: room(tall[0]!, tall[1]! + 2) }}>{list('Kept', kept, 'Nothing filled in is on both.')}{list('Not shown, but kept in the draft', hidden, 'Nothing.')}{list('Still needed', needed, 'Nothing. It is all filled in.')}</div>
    </div>
    <div className="wb-actions"><button type="button" className="wb-button" onClick={onClose}>Cancel</button><button type="button" className="wb-button" data-main="" aria-disabled={!next || next === now} onClick={() => { if (next && next !== now) onUse(to); }}><Words of={templates.map(t => `Use ${t.label}`)} show={templates.findIndex(t => t.id === to)} /></button></div>
  </Dialog>;
}
