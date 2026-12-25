import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css'; // As the installation has them, one after the other.
import '../connected/site.css';
import '../connected/entries.css';
import '../connected/plugins.css';
import { Card, Dialog, Empty, Filters, Icon, More, Notice, Notices, PageHead, Said, SettingRow, Shell, Status, Waiting, Words, type NavItem, type Tone } from '../src/index.ts';
import { Answers, Facts, Happened, Pane, Picked, Picker, Records, StageRow, Switch, Under, type Answer, type RecordColumn, type RecordLine } from '../src/ui/plugin-parts.tsx';

/**
 * For plugin-looks.pictures.ts and plugin-parts.check.ts only: how Forms and Email look when they are drawn from the shared pieces. Everybody
 * and everything in it is invented, nothing is kept, and no server is asked. `?look=` names the state and the hash is where one is.
 */
const look = new URLSearchParams(location.search).get('look') ?? '';

type State = 'new' | 'open' | 'handled' | 'spam' | 'aside';
const STATES: { [s in State]: { label: string; tone: Tone } } = { new: { label: 'New', tone: 'busy' }, open: { label: 'Open', tone: 'draft' }, handled: { label: 'Handled', tone: 'ok' }, spam: { label: 'Spam', tone: 'none' }, aside: { label: 'Set aside', tone: 'none' } };
interface Sent { id: string; form: string; state: State; name?: string; from?: string; answers: Answer[]; at: string; when: string; stage?: string; like?: string; note?: string }
const FORMS = [
  { id: 'contact', name: 'Contact', page: '/visit', last: '14 min ago', asks: ['Your name', 'Email', 'Message', 'Which day?'] },
  { id: 'schools', name: 'School visits', page: '/learn/schools', last: '2 hours ago', asks: ['Your name', 'Email', 'School', 'How many children?', 'What would you like to see?'] },
  { id: 'hall', name: 'Hire the long hall', page: '/hire', last: 'Yesterday', asks: ['Your name', 'Email', 'What is it for?', 'Date'] },
  { id: 'question', name: 'Quick question', page: 'Foot of every page', last: '31 min ago', asks: ['What would you like to know?'] },
];
const one = (id: string, form: string, state: State, name: string, from: string, words: string, at: string, when: string, rest: Answer[] = [], more: Partial<Sent> = {}): Sent => ({ id, form, state, name, from, at, when, answers: [{ question: form === 'schools' ? 'What would you like to see?' : form === 'hall' ? 'What is it for?' : 'Message', answer: words, long: true }, ...rest], ...more });
const SENT: Sent[] = [
  one('s14', 'contact', 'new', 'Marta Linden', 'marta@linden.example', 'Hello, my father uses a wheelchair and we would love to see Paper weather before it closes. Is there a way in without the steps on Alder Street, and is there somewhere to sit half way round?\n\nWe could come on a weekday if that is quieter.', '14 min', 'Fri 26 March 2027, 14:06', [{ question: 'Which day?', answer: 'Tuesday 30 March' }]),
  { id: 's15', form: 'question', state: 'new', at: '31 min', when: 'Fri 26 March 2027, 13:49', answers: [{ question: 'What would you like to know?', answer: 'Is the café open when the galleries are closed for hanging?', long: true }] },
  one('s13', 'schools', 'new', 'Theo Abara', 'office@fernhill.example', 'The kites, and anything they can touch. They are six and seven years old.', '2 hours', 'Fri 26 March 2027, 12:11', [{ question: 'School', answer: 'Fernhill Primary' }, { question: 'How many children?', answer: '28' }]),
  one('s12', 'contact', 'new', 'Wren Castellan', 'wren.castellan@post.example', 'Do you sell the poster from the window? The blue one with the gulls.', '4 hours', 'Fri 26 March 2027, 10:20', [{ question: 'Which day?', answer: '' }]),
  one('s11', 'contact', 'new', 'Wren Castellan', 'wren.castellan@post.example', 'Do you sell the poster from the window? The blue one with the gulls.', '4 hours', 'Fri 26 March 2027, 10:19', [{ question: 'Which day?', answer: '' }], { like: 's12' }),
  one('s16', 'hall', 'new', 'Trial Person', 'trial@ninefold.example', 'Trying the form before it goes live.', 'Yesterday', 'Thu 25 March 2027, 17:20', [{ question: 'Date', answer: 'Friday 2 April 2027' }], { stage: 'Test' }),
  one('s10', 'hall', 'open', 'Ines Vold', 'ines@voldandsons.example', 'A small wedding lunch, forty people, no music after five.', 'Yesterday', 'Thu 25 March 2027, 16:42', [{ question: 'Date', answer: 'Saturday 12 June 2027' }], { note: 'Kit is asking the caterers. Answer by Monday.' }),
  { id: 's9', form: 'question', state: 'open', at: 'Yesterday', when: 'Thu 25 March 2027, 11:03', answers: [{ question: 'What would you like to know?', answer: 'Can I bring a sketchbook and a folding stool?', long: true }] },
  one('s8', 'contact', 'open', 'Oskar Pell', 'oskar@pell.example', 'I left a green umbrella in the cloakroom on Sunday. It has a duck for a handle.', 'Yesterday', 'Thu 25 March 2027, 09:15', [{ question: 'Which day?', answer: 'Sunday 21 March' }]),
  one('s7', 'schools', 'open', 'Ngaire Tui', 'ngaire@harbourside.example', 'We came last spring and the children still talk about the salt room. Could we have the same guide again?', '23 Mar', 'Tue 23 March 2027, 15:30', [{ question: 'School', answer: 'Harbourside' }, { question: 'How many children?', answer: '19' }], { stage: 'Test' }),
  one('s6', 'contact', 'handled', 'Bram Okonjo', 'bram@okonjo.example', 'Are you open on Easter Monday?', '22 Mar', 'Mon 22 March 2027, 08:02', [{ question: 'Which day?', answer: 'Monday 29 March' }]),
  one('s5', 'hall', 'handled', 'Pilar Esteve', 'pilar@esteve.example', 'Rehearsals for a choir of thirty, four Wednesdays.', '20 Mar', 'Sat 20 March 2027, 13:44', [{ question: 'Date', answer: 'Wednesday 5 May 2027' }]),
  one('s4', 'contact', 'spam', 'SEO Expert', 'grow@rank-fast.example', 'We noticed that your website is not on the first page.', '20 Mar', 'Sat 20 March 2027, 03:12'),
];
if (look === 'long') SENT.unshift(one('s99', 'contact', 'new', 'Wolfeschlegelsteinhausenbergerdorff-Featherstonehaugh the Younger, on behalf of the whole family', 'a.very.long.address.without.any.space.in.it.at.all@department-of-long-names.example', `Averyveryverylongwordwithoutaspacethatgoesonandonuntilitcantfitanywhereatallinthiscolumn and then ${'some more words that go on for a while. '.repeat(40)}`, 'Now', 'Fri 26 March 2027, 14:20', [{ question: 'Which day, and at what time, and with how many people, so that we can tell whoever is at the door?', answer: 'Any' }]));
const COLUMNS: RecordColumn[] = [{ key: 'words', label: 'Message', wide: true }, { key: 'form', label: 'Form', spare: true }];
const of = (id: string) => FORMS.find(f => f.id === id)!, words = (s: Sent) => s.answers[0]!.answer.replace(/\s+/g, ' ');
const several = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;

const PLACES: { label?: string; items: NavItem[] }[] = [
  { items: [{ label: 'Home', href: '#/', icon: 'home' }, { label: 'Changes', href: '#/changes', icon: 'review', count: 2 }] },
  { label: 'Content', items: [{ label: 'Pages', href: '#/pages', icon: 'page' }, { label: 'Exhibitions', href: '#/exhibitions', icon: 'entries' }, { label: 'Venues', href: '#/venues', icon: 'entries' }, { label: 'Media', href: '#/pictures', icon: 'picture' }] },
];
const SITE: { label: string; items: NavItem[] } = { label: 'Site', items: [{ label: 'Menus', href: '#/menus', icon: 'menu' }, { label: 'Site details', href: '#/details', icon: 'details' }, { label: 'Design', href: '#/design', icon: 'design' }, { label: 'Releases', href: '#/releases', icon: 'release' }] };
const FOOT: NavItem[] = [{ label: 'Settings', href: '#/settings/forms', icon: 'settings' }, { label: 'Jo Example', href: '#/account', icon: 'person' }];
const settings = (at: string): typeof PLACES => [
  { items: [{ label: 'Back to the site', href: '#/forms', icon: 'previous' }] },
  { label: 'Jo Example', items: [{ label: 'Your account', href: '#/account', icon: 'person' }] },
  { label: 'This site', items: [{ label: 'General', href: '#/general', icon: 'settings' }, { label: 'People', href: '#/people', icon: 'people' }, { label: 'Agents', href: '#/agents', icon: 'agent' }, { label: 'Collections and fields', href: '#/structure', icon: 'structure' }] },
  { label: 'Plugins', items: [{ label: 'Forms', href: '#/settings/forms', icon: 'extension', current: at === 'forms' }, { label: 'Email', href: '#/settings/email', icon: 'extension', current: at === 'email' }] },
];

function Looks() {
  const [hash, setHash] = useState(location.hash), [sent, setSent] = useState(look === 'empty' || look === 'noforms' ? [] : SENT), [done, setDone] = useState('');
  const go = (to: string) => { location.hash = to; };
  window.onhashchange = () => setHash(location.hash);
  const [, area = 'forms', a = '', b = '', c = ''] = hash.split('/'), fresh = sent.filter(s => s.state === 'new').length;
  const inside = area === 'settings' ? a === 'email' ? <Email /> : <FormSettings /> : !a ? <Overview sent={sent} /> : <Submissions key={a} {...{ sent, setSent, setDone, go }} form={a} show={(b || 'new') as State} open={c} />;
  return <Shell site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ role: 'jo@example.test' }} foot={area === 'settings' ? [] : FOOT}
    account={<button type="button" className="wb-button">Sign out</button>} status={<span>{area === 'settings' ? 'Settings' : fresh ? several(fresh, 'new submission', 'new submissions') : 'Nothing new'}</span>}
    sections={area === 'settings' ? settings(a) : [...PLACES, { label: 'From visitors', items: [{ label: 'Forms', href: '#/forms', icon: 'extension', count: fresh || undefined, current: true }] }, SITE]}>
    {inside}{area !== 'settings' && (look === 'off' ? <Notices><Notice actions={<button type="button" className="wb-button">Turn it on</button>}><strong>Forms is off.</strong> Visitors can’t send anything. What they sent before is still here.</Notice></Notices>
      : look === 'stale' ? <Notices><Notice actions={<button type="button" className="wb-button">Try again</button>}><strong>Can’t read what is new.</strong> What you see is from 14:20.</Notice></Notices> : <Notices done={done} onClose={() => setDone('')} />)}</Shell>;
}

const Gear = () => <a className="wb-button" href="#/settings/forms" aria-label="Settings of forms"><Icon name="settings" /><span className="wb-wide">Settings</span></a>;
/** All forms of the site. With one form, this is left out and its submissions come straight away. */
function Overview({ sent }: { sent: Sent[] }) {
  const n = (form: string, state: State) => sent.filter(s => s.form === form && s.state === state).length || '';
  return <><PageHead title="Forms" state={look === 'off' ? 'Off' : ''} actions={<><Gear />{look !== 'noforms' && <a className="wb-button" data-main="" href="#/forms/all">All submissions</a>}</>} />
    <div className="wb-body wb-entries">{look === 'noforms' ? <Empty whole spot="nothing" title="No page has a form yet">A developer writes a form where it goes in the site’s code. It is listed here once that is published.</Empty>
      : <table role="table" className="wb-table wb-forms" aria-label="Forms"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col" data-col="title">Form</th>{['On the page', 'New', 'Open', 'Last received', 'State'].map((h, i) => <th key={h} role="columnheader" scope="col" data-col="field" data-n={i} data-number={i === 1 || i === 2 ? '' : undefined}>{h}</th>)}</tr></thead>
        <tbody role="rowgroup">{FORMS.map(f => <tr key={f.id} role="row" onClick={e => { if (!(e.target as Element).closest('a')) e.currentTarget.querySelector('a')!.click(); }}><th role="rowheader" scope="row" data-col="title"><div><span className="wb-named"><a href={`#/forms/${f.id}`}>{f.name}</a></span></div></th>
          <td role="cell" data-col="field" data-n="0">{f.page}</td><td role="cell" data-col="field" data-n="1" data-number="">{n(f.id, 'new') && <><b>{n(f.id, 'new')}</b><span className="wb-vh"> new</span></>}</td><td role="cell" data-col="field" data-n="2" data-number="">{n(f.id, 'open') && <>{n(f.id, 'open')}<span className="wb-vh"> open</span></>}</td><td role="cell" data-col="field" data-n="3">{f.last}</td>
          <td role="cell" data-col="field" data-n="4">{look === 'off' ? <Status tone="none">Off</Status> : f.id === 'hall' ? <Status tone="none">Closed</Status> : <Status tone="ok">Accepting</Status>}</td></tr>)}</tbody></table>}</div></>;
}

function Submissions({ sent, setSent, setDone, go, form, show, open }: { sent: Sent[]; setSent(s: Sent[]): void; setDone(s: string): void; go(to: string): void; form: string; show: State; open: string }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(look === 'picked' ? ['s14', 's12', 's11'] : [])), [text, setText] = useState(look === 'notfound' ? 'zebra' : ''), [order, setOrder] = useState<'newest' | 'oldest'>('newest'), [exporting, setExporting] = useState(look === 'export');
  // Which rows this list has is settled when it is opened, so one that is dealt with stays where it is.
  const here = sent.filter(s => form === 'all' || s.form === form), [kept, setKept] = useState({ show, ids: new Set(here.filter(s => s.state === show).map(s => s.id)) });
  if (kept.show !== show) setKept({ show, ids: new Set(here.filter(s => s.state === show).map(s => s.id)) });
  const rows = here.filter(s => kept.ids.has(s.id) && `${s.name} ${s.from} ${words(s)}`.toLowerCase().includes(text.trim().toLowerCase())), list = order === 'newest' ? rows : [...rows].reverse();
  const base = `#/forms/${form}`, at = list.findIndex(s => s.id === open), now = sent.find(s => s.id === open), title = form === 'all' ? 'All submissions' : of(form).name;
  const move = (ids: string[], to: State, said: string) => { setSent(sent.map(s => ids.includes(s.id) ? { ...s, state: to } : s)); setPicked(new Set()); setDone(said); };
  const lines = list.map((s): RecordLine => ({ id: s.id, href: `${base}/${show}/${s.id}`, name: s.name ?? 'No name', under: s.from ?? 'The form doesn’t ask', stage: s.stage, cells: form === 'all' ? [words(s), of(s.form).name] : [words(s)], state: <Status tone={STATES[s.state].tone}>{STATES[s.state].label}</Status>, at: s.at, when: s.when, fresh: s.state === 'new', caution: s.like && 'Maybe the same as the one after it. Both are kept, because one could be real.' }));
  const count = (s: State) => here.filter(x => x.state === s).length, reads = look === 'reader';
  return <><PageHead title={title} crumb={{ label: 'Forms', href: '#/forms' }} state={look === 'off' ? 'Off' : ''} actions={<><Gear />{!reads && <button type="button" className="wb-button" aria-disabled={!rows.length} onClick={() => { if (rows.length) setExporting(true); }}>Export</button>}</>} />
    <div className="wb-sift"><Filters label="Which submissions" items={(Object.keys(STATES) as State[]).map(s => ({ label: STATES[s].label, href: `${base}/${s}`, current: s === show, ...(look === 'reading' ? {} : { count: count(s) }) }))} />
      <span className="wb-find"><Picker label="Form" value={form} of={[{ value: 'all', label: 'All forms' }, ...FORMS.map(f => ({ value: f.id, label: f.name }))]} onPick={f => go(`#/forms/${f}`)} /><input type="search" className="wb-search" aria-label="Search submissions" placeholder="Search" value={text} onChange={e => setText(e.currentTarget.value)} /></span></div>
    <Under open={now ? <One key={now.id} s={now} reads={reads} close={() => { go(`${base}/${show}`); }} previous={at > 0 ? lines[at - 1]!.href : undefined} next={at >= 0 && at < lines.length - 1 ? lines[at + 1]!.href : undefined} onMove={(to, said) => move([now.id], to, said)} />
      : <Picked count={picked.size} what={['submission', 'submissions']} onNone={() => setPicked(new Set())}><button type="button" className="wb-button" onClick={() => move([...picked], 'handled', `${several(picked.size, 'submission is', 'submissions are')} handled.`)}>Mark handled</button><button type="button" className="wb-button" onClick={() => move([...picked], 'spam', `${several(picked.size, 'submission', 'submissions')} moved to spam.`)}>Spam</button><button type="button" className="wb-button" onClick={() => setExporting(true)}>Export</button><button type="button" className="wb-button">Delete</button></Picked>}>
      {look === 'reading' ? <Waiting label="Reading the submissions…" rows={5} />
        : look === 'failed' ? <div role="alert"><Empty title="Can’t read the submissions." action={<button type="button" className="wb-button">Try again</button>}>Where they are kept didn’t answer. Nothing that was received is lost.</Empty></div>
        : lines.length ? <Records label={title} name="From" columns={form === 'all' ? COLUMNS : COLUMNS.slice(0, 1)} {...{ lines, order }} current={open} onOrder={setOrder} {...(reads ? {} : { picked, onPick: (ids: string[], on: boolean) => setPicked(was => { const next = new Set(was); for (const id of ids) on ? next.add(id) : next.delete(id); return next; }) })} />
        : text.trim() ? <Empty whole spot="search" title={`No submission here has “${text.trim()}”.`} action={<button type="button" className="wb-button" onClick={() => setText('')}>Clear the search</button>}>It looks through names, addresses and every answer.</Empty>
        : sent.length ? <Empty whole spot="search" title={`Nothing is ${STATES[show].label.toLowerCase()} here.`} action={<a className="wb-button" href={`${base}/handled`}>See what was handled</a>}>What visitors send next is under New.</Empty>
        : <Empty whole spot="nothing" title="Nobody has sent anything yet">What visitors send with a form on the site is kept here. You can try one yourself on the draft of the page.</Empty>}
      {look === 'long' && <p className="wb-after"><button type="button" className="wb-button">Show 200 more</button></p>}</Under>
    {exporting && <Export title={title} count={picked.size || rows.length} chosen={picked.size > 0} show={show} onClose={() => setExporting(false)} />}</>;
}

function One({ s, reads, close, previous, next, onMove }: { s: Sent; reads: boolean; close(): void; previous?: string | undefined; next?: string | undefined; onMove(to: State, said: string): void }) {
  const [note, setNote] = useState(s.note ?? ''), name = s.name ?? 'No name', handled = s.state === 'handled';
  return <Pane title={name} under={s.from ?? 'This form doesn’t ask for an address'} {...{ previous, next }} onClose={close} state={<Status tone={STATES[s.state].tone}>{STATES[s.state].label}</Status>}
    actions={!reads && <>{s.from && <a className="wb-button" href={`mailto:${s.from}`}>Reply by email</a>}<button type="button" className="wb-button" data-main="" onClick={() => onMove(handled ? 'open' : 'handled', handled ? `${name} is open again.` : `${name} is handled.`)}><Words of={['Mark handled', 'Open it again']} show={handled ? 1 : 0} /></button>
      <More label={`the submission from ${name}`} items={[{ label: 'Leave it open', onSelect: () => onMove('open', `${name} is open.`), disabled: s.state === 'open' }, { label: 'Move to spam', onSelect: () => onMove('spam', `${name} was moved to spam.`) }, { label: 'Export this one', onSelect: () => {} }, { label: 'Delete for good', stop: true, onSelect: () => {} }]} /></>}>
    <Answers of={s.answers} />
    {!reads && <div className="wb-noted"><label htmlFor="wb-note">Note, for whoever can read this</label><textarea id="wb-note" value={note} onChange={e => setNote(e.currentTarget.value)} /></div>}
    <Facts label="About it" of={[{ name: 'Form', value: `${of(s.form).name}, on ${of(s.form).page}` }, { name: 'Received', value: s.when }, ...(s.stage ? [{ name: 'Stage', value: `${s.stage}, so it isn’t from a visitor` }] : []), { name: 'Kept until', value: handled ? '26 March 2028, then it is deleted' : '26 March 2029, if nobody handles it' }]} />
    <Happened label="What happened" of={[...(handled ? [{ what: 'You marked it handled', at: 'Now' }] : []), s.id === 's13' ? { what: 'The email about it wasn’t sent. Resend didn’t answer.', at: '2 hours', trouble: true, act: <button type="button" className="wb-button">Try again</button> } : { what: 'Kit and Jo were told by email', at: s.at }, { what: 'Received', at: s.at }]} /></Pane>;
}

function Export({ title, count, chosen, show, onClose }: { title: string; count: number; chosen: boolean; show: State; onClose(): void }) {
  const [as, setAs] = useState('csv');
  return <Dialog title="Export submissions" detail={`From ${title}.`} onClose={onClose}><form className="wb-create" onSubmit={e => { e.preventDefault(); onClose(); }}>
    <label>Which ones<select defaultValue="these">{chosen && <option value="these">The {count} you picked</option>}{!chosen && <option value="these">The {count} in this list, {STATES[show].label.toLowerCase()}</option>}<option value="all">All of them, except spam</option></select></label>
    <label>As<select value={as} onChange={e => setAs(e.currentTarget.value)}><option value="csv">A table for Excel or Numbers (CSV)</option><option value="json">Everything, for a program (JSON)</option></select></label>
    <p>The file has names, addresses and messages in it. That you exported it is on record.</p>
    <div className="wb-actions"><button type="button" className="wb-button" onClick={onClose}>Cancel</button><button className="wb-button" data-main="">Export {count}</button></div></form></Dialog>;
}

function FormSettings() {
  const [open, setOpen] = useState<{ [id: string]: boolean }>({ contact: true, schools: true, hall: false, question: true }), [state, setState] = useState(''), [line, setLine] = useState(look === 'noline' ? '' : 'We use what you write only to answer you, and delete it after a year.'), [tell, setTell] = useState('kit@example.test, jo@example.test');
  const saved = () => setState('Saved'), many = ['30 days', '6 months', '1 year', '2 years'];
  const Keep = ({ title, detail, is }: { title: string; detail: string; is: string }) => <SettingRow title={title} detail={detail}>{ids => <select {...ids} defaultValue={is} onChange={saved}>{many.map(m => <option key={m}>{m}</option>)}</select>}</SettingRow>;
  return <><PageHead title="Forms" state={state} /><div className="wb-body"><div className="wb-column">
    <Card title="Forms on this site" detail="They are written in the site’s code. Here you say whether each one takes anything.">{FORMS.map(f => <SettingRow key={f.id} title={f.name} detail={f.page.startsWith('/') ? `On ${f.page}` : f.page}>{ids => <Switch {...ids} words={['Closed', 'Accepting']} on={open[f.id]!} onTurn={on => { setOpen(o => ({ ...o, [f.id]: on })); saved(); }} />}</SettingRow>)}</Card>
    <Card title="On the page">
      <Area title="Line about privacy" detail="Under every form. Say what you do with what people send." caution={!line.trim() && 'Write a line about privacy. A page with a form can’t be published without one.'} value={line} onChange={setLine} onLeave={saved} /></Card>
    <Card title="Who can read them" detail="Owners always can. Anyone else, only if you choose them here.">
      <SettingRow title="Jo Example (you)" detail="Owner">Everything</SettingRow>
      <SettingRow title="Kit Example" detail="Editor">{ids => <select {...ids} defaultValue="handle" onChange={saved}><option value="read">Only read</option><option value="handle">Read and handle</option><option value="export">Also export and delete</option><option>Take away</option></select>}</SettingRow>
      <SettingRow title="Someone else" detail="From the people who work on this site."><button type="button" className="wb-button">Choose someone</button></SettingRow></Card>
    <Card title="When something arrives">
      <SettingRow title="Tell by email" detail="Says that there is something new, and nothing of what was written." caution={look === 'nomail' && 'Email is off for Production, so nobody is told. What visitors send is still kept.'}>{ids => <input {...ids} value={tell} onChange={e => setTell(e.currentTarget.value)} onBlur={saved} />}</SettingRow></Card>
    <Card title="How long they are kept" detail="After that they are deleted for good. Copies in backups go up to two weeks later.">
      <Keep title="Handled" detail="From the day someone marks it." is="1 year" /><Keep title="New and open" detail="From the day it arrived." is="2 years" /><Keep title="Spam" detail="From the day it arrived." is="30 days" /></Card>
    <Card title="Turn Forms off"><SettingRow title="Forms is on" detail="Off, every form says that nothing can be sent now. What was sent stays, and you can still read it."><button type="button" className="wb-button" data-stop="">Turn off</button></SettingRow></Card>
  </div></div><Notices done="" /></>;
}
/** A longer text among settings. Its name and what it is for stand above it. */
function Area({ title, detail, caution, value, onChange, onLeave }: { title: string; detail: string; caution?: React.ReactNode; value: string; onChange(v: string): void; onLeave(): void }) {
  return <SettingLong {...{ title, detail, caution }}>{ids => <textarea {...ids} value={value} onChange={e => onChange(e.currentTarget.value)} onBlur={onLeave} />}</SettingLong>;
}
const SettingLong = (p: Parameters<typeof SettingRow>[0]) => <div className="wb-area"><SettingRow {...p} /></div>;

type Mail = 'send' | 'keep' | 'off';
const STAGES = ['Production', 'Test', 'Development'] as const;
const WENT: { what: string; to: string; state: string; tone: Tone; at: string; stage: string; why?: string; act?: string }[] = [
  { what: 'New in Contact', to: 'jo@example.test', state: 'Sent', tone: 'ok', at: '14 min', stage: 'Production' },
  { what: 'New in School visits', to: 'kit@example.test', state: 'Not sent', tone: 'stop', at: '2 hours', stage: 'Production', why: 'Resend didn’t answer in time, so nothing was sent.', act: 'Try again' },
  { what: 'New in Contact', to: 'kit@example.test', state: 'Unknown', tone: 'draft', at: '4 hours', stage: 'Production', why: 'No clear answer. Look in Resend before you send it again.', act: 'Send it again' },
  { what: 'New in Hire the long hall', to: 'kit@example.test', state: 'Sent', tone: 'ok', at: 'Yesterday', stage: 'Production' },
  { what: 'New in School visits', to: 'kit@example.test', state: 'Kept here', tone: 'none', at: '23 Mar', stage: 'Test' },
];
function Email() {
  const bare = look === 'bare', refused = look === 'refused' || look === 'sent';
  const [mail, setMail] = useState<{ [s: string]: Mail }>(bare ? { Production: 'off', Test: 'keep', Development: 'off' } : { Production: 'send', Test: 'keep', Development: 'off' }), [asks, setAsks] = useState(look === 'key' || look === 'keyrefused' ? 'Production' : ''), [state, setState] = useState(''), [only, setOnly] = useState(false);
  const at = (s: string) => !bare && s === 'Production' ? refused ? <Status tone="stop">Key refused</Status> : mail[s] === 'send' ? <Status tone="ok">Sending</Status> : <Status tone="none">Off</Status> : mail[s] === 'keep' ? <Status tone="none">Kept here</Status> : <Status tone="none">Off</Status>;
  const says = (s: string) => s === 'Production' ? bare ? 'No sender and no key yet.' : 'From office@ninefold.example. Jo entered the key on 12 March, and it was last used today.' : s === 'Test' ? 'Nothing leaves Wiblet. The last 30 are below, for you to look at.' : 'No sender and no key yet.';
  const went = WENT.filter(w => !only || w.tone === 'stop' || w.tone === 'draft');
  return <><PageHead title="Email" state={state} />{look === 'denied' ? <div className="wb-body"><Empty title="Only owners can see this">Ask Jo Example, who owns this site, if something about email has to change.</Empty></div>
    : look === 'failed' ? <div className="wb-body" role="alert"><Empty title="Can’t read the email settings." action={<button type="button" className="wb-button">Try again</button>}>The server didn’t answer. Nothing was changed.</Empty></div>
    : <div className="wb-body"><div className="wb-column">
    <p className="wb-lead">Wiblet sends email, such as word that a form has something new, through your own account at Resend. Each stage has a sender and a key of its own.</p>
    <Card title="Where email goes">{STAGES.map(s => { const ready = !bare && s === 'Production'; return <StageRow key={s} stage={s} state={at(s)} detail={says(s)} tone={refused && s === 'Production' ? 'stop' : 'caution'} caution={refused && s === 'Production' && 'Resend doesn’t accept this key any more. Nothing has been sent since 12:11. Enter a new one.'}
      more={<More label={`email from ${s}`} items={ready ? [{ label: 'Send me a test', onSelect: () => {} }, { label: 'Change the sender', onSelect: () => setAsks(s) }, { label: 'Enter a new key', onSelect: () => setAsks(s) }, { label: 'Remove the key', stop: true, onSelect: () => {} }] : [{ label: 'Set up a sender and key', onSelect: () => setAsks(s) }]} />}>
      {ids => <select {...ids} value={mail[s]} onChange={e => { const to = e.currentTarget.value as Mail; if (to === 'send' && !ready) return setAsks(s); setMail(m => ({ ...m, [s]: to })); setState('Saved'); }}><option value="send">{ready ? 'Send with Resend' : 'Send with Resend…'}</option><option value="keep">Keep here, don’t send</option><option value="off">Off</option></select>}</StageRow>; })}</Card>
    <section className="wb-set"><div className="wb-went"><h2>What went out</h2><span className="wb-segment" role="group" aria-label="Which emails"><button type="button" aria-pressed={!only} onClick={() => setOnly(false)}>All</button><button type="button" aria-pressed={only} onClick={() => setOnly(true)}>Needs a look {bare ? 0 : 2}</button></span></div>
      <div className="wb-card">{bare ? <SettingRow title="Nothing yet" detail="Each email is listed here with what became of it." /> : went.map((w, n) => <SettingRow key={n} title={w.what} detail={<>{w.why ?? `To ${w.to}`}{w.stage !== 'Production' && `, from ${w.stage}`}</>}><span className="wb-acts">{w.act && <button type="button" className="wb-button" aria-label={`${w.act}: ${w.what}`}>{w.act}</button>}<Status tone={w.tone}>{w.state}</Status><small className="wb-end">{w.at}</small></span></SettingRow>)}</div></section>
  </div></div>}{asks && <Sender stage={asks} onClose={() => setAsks('')} />}<Notices done="" /></>;
}
function Sender({ stage, onClose }: { stage: string; onClose(): void }) {
  const wrong = look === 'keyrefused', [from, setFrom] = useState('office@ninefold.example');
  return <Dialog title={`Email from ${stage}`} detail="Resend has to know the domain of the address. You add it in your account there." onClose={onClose}><form className="wb-create" onSubmit={e => { e.preventDefault(); onClose(); }}>
    <label>Name people see<input defaultValue="Ninefold Yard" /></label><label>Address it comes from<input type="email" value={from} onChange={e => setFrom(e.currentTarget.value)} /></label>
    {stage !== 'Production' && <label>Key<select><option>One of its own</option><option>The same as Production, entered again</option></select></label>}
    <label>Resend key<input type="password" autoComplete="off" spellCheck={false} aria-describedby="wb-key-more wb-key-said" aria-invalid={wrong || undefined} defaultValue={wrong ? 'not a real one' : ''} /><small id="wb-key-more">Once it is saved, nobody can read it back, and that includes you. Only {stage} can use it, and only to send email. A key that may only send is enough.</small></label>
    <Said id="wb-key-said">{wrong && 'Resend didn’t accept this key. Nothing was changed.'}</Said>
    <div className="wb-actions"><button type="button" className="wb-button" onClick={onClose}>Cancel</button><button className="wb-button" data-main=""><Words of={['Try it and save', 'Trying it…']} show={0} /></button></div></form></Dialog>;
}
createRoot(document.getElementById('root')!).render(<Looks />);
