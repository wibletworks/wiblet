import { Fragment, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css'; // As the installation has them, one after the other.
import '../connected/site.css';
import '../connected/entries.css';
import '../connected/plugins.css';
import { Card, Dialog, Empty, Filters, Icon, More, Notice, Notices, Said, SettingRow, Several, Shell, Status, Waiting, Words, type NavItem, type Tone } from '../src/index.ts';
import { Answers, Either, Facts, Happened, HeadedCard, LongSetting, Note, OutcomeRow, OwnCard, Pane, Picked, Picker, PluginHead, Records, StageRow, Switch, ThingRow, Things, Under, WithMenu, type Answer, type PluginMenu, type RecordColumn, type RecordLine } from '../src/ui/plugin-parts.tsx';

/**
 * For plugin-looks.pictures.ts and plugin-parts.check.ts only: how Forms and Email look when they are drawn from the shared pieces. Everybody
 * and everything in it is invented, nothing is kept, and no server is asked. `?look=` names the state and the hash is where one is.
 */
const asked = new URLSearchParams(location.search), look = asked.get('look') ?? '';
/** Three ways to draw a plugin’s menu, to compare: beside its screens, in place of the sidebar, or under its name in the sidebar. */
const way = (asked.get('menu') ?? 'beside') as 'beside' | 'instead' | 'under';

type State = 'new' | 'open' | 'handled' | 'spam' | 'aside';
const STATES: { [s in State]: { label: string; tone: Tone } } = { new: { label: 'New', tone: 'busy' }, open: { label: 'Open', tone: 'draft' }, handled: { label: 'Handled', tone: 'ok' }, spam: { label: 'Spam', tone: 'none' }, aside: { label: 'Set aside', tone: 'none' } };
interface Sent { id: string; form: string; state: State; name?: string; from?: string; answers: Answer[]; at: string; when: string; stage?: string; like?: string; note?: string; /** The page it was sent from, which is one of several when the form stands on several. */ page?: string }
interface Form { id: string; name: string; pages: string[]; /** Not on a page that is live. */ draft?: string; last: string; closed?: boolean; fresh?: number; open?: number }
const FOUR: Form[] = [
  { id: 'contact', name: 'Contact', pages: ['/visit', '/about', '/shop'], draft: '/shop', last: '14 min ago' },
  { id: 'question', name: 'Quick question', pages: [], last: '31 min ago' },
  { id: 'schools', name: 'School visits', pages: ['/learn/schools'], last: '2 hours ago' },
  { id: 'hall', name: 'Hire the long hall', pages: ['/hire'], last: 'Yesterday', closed: true },
];
const MORE = 'Paper weather opening,Kite workshop,Clay for beginners,Night drawing,Members’ evening,Lend us a picture,Volunteer with us,Work placement,Press and pictures,Guided walk,Birthday in the studio,Access and quiet hours,Shop order question,Return an order,Sponsor a frame,Artist residency,Open call: Harbour light,Open call: Small rooms,Family Sunday,Winter lecture,Café group booking,Lost property,Loan of a projector,Photography permit,Sound walk,Newsletter by post'.split(',');
const LATELY = ['Yesterday', '24 Mar', '23 Mar', '20 Mar', '18 Mar', '11 Mar', '2 Mar', '19 Feb', '30 Jan', '12 Jan'];
const THIRTY: Form[] = [...FOUR, ...MORE.map((name, n): Form => ({ id: `f${n}`, name, pages: n % 9 === 4 ? ['/whats-on', '/members'] : [`/${name.toLowerCase().replace(/[^a-z]+/g, '-')}`], last: LATELY[Math.min(9, Math.floor(n / 2.6))]!, closed: [5, 13, 16, 19].includes(n), ...(n % 7 === 1 ? { open: 1 + n % 3 } : {}) }))];
/** The forms this person may read. The rest are never sent to the browser, so no count, menu, search or file can hold them. */
const FORMS: Form[] = look === 'single' ? FOUR.slice(0, 1) : look === 'thirty' ? THIRTY : look === 'kit' ? FOUR.filter(f => f.id === 'contact' || f.id === 'schools') : FOUR;
const where = (f: Form) => f.pages.length > 1 ? `On ${f.pages.length} pages` : f.pages.length ? `On ${f.pages[0]}` : 'On every page';
const one = (id: string, form: string, state: State, name: string, from: string, words: string, at: string, when: string, rest: Answer[] = [], more: Partial<Sent> = {}): Sent => ({ id, form, state, name, from, at, when, answers: [{ question: form === 'schools' ? 'What would you like to see?' : form === 'hall' ? 'What is it for?' : 'Message', answer: words, long: true }, ...rest], ...more });
const SENT: Sent[] = [
  one('s14', 'contact', 'new', 'Marta Linden', 'marta@linden.example', 'Hello, my father uses a wheelchair and we would love to see Paper weather before it closes. Is there a way in without the steps on Alder Street, and is there somewhere to sit half way round?\n\nWe could come on a weekday if that is quieter.', '14 min', 'Fri 26 March 2027, 14:06', [{ question: 'Which day?', answer: 'Tuesday 30 March' }], { page: '/visit' }),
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
const mine = new Set(FORMS.map(f => f.id)); for (let n = SENT.length; n--;) if (!mine.has(SENT[n]!.form)) SENT.splice(n, 1);
// Someone may read a form without seeing who sent it, or without the message. The place stays, and says so.
if (look === 'partial') for (const s of SENT) { delete s.name; delete s.from; if (s.form === 'schools') s.answers[0]!.answer = ''; }
if (look === 'long') SENT.unshift(one('s99', 'contact', 'new', 'Wolfeschlegelsteinhausenbergerdorff-Featherstonehaugh the Younger, on behalf of the whole family', 'a.very.long.address.without.any.space.in.it.at.all@department-of-long-names.example', `Averyveryverylongwordwithoutaspacethatgoesonandonuntilitcantfitanywhereatallinthiscolumn and then ${'some more words that go on for a while. '.repeat(40)}`, 'Now', 'Fri 26 March 2027, 14:20', [{ question: 'Which day, and at what time, and with how many people, so that we can tell whoever is at the door?', answer: 'Any' }]));
const COLUMNS: RecordColumn[] = [{ key: 'words', label: 'Message', wide: true }, { key: 'form', label: 'Form', spare: true }];
const of = (id: string) => THIRTY.find(f => f.id === id)!, words = (s: Sent) => s.answers[0]!.answer.replace(/\s+/g, ' ');
const several = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;

const PLACES: { label?: string; items: NavItem[] }[] = [
  { items: [{ label: 'Home', href: '#/', icon: 'home' }, { label: 'Changes', href: '#/changes', icon: 'review', count: 2 }] },
  { label: 'Content', items: [{ label: 'Pages', href: '#/pages', icon: 'page' }, { label: 'Exhibitions', href: '#/exhibitions', icon: 'entries' }, { label: 'Venues', href: '#/venues', icon: 'entries' }, { label: 'Media', href: '#/pictures', icon: 'picture' }] },
];
const SITE: { label: string; items: NavItem[] } = { label: 'Site', items: [{ label: 'Menus', href: '#/menus', icon: 'menu' }, { label: 'Site details', href: '#/details', icon: 'details' }, { label: 'Design', href: '#/design', icon: 'design' }, { label: 'Releases', href: '#/releases', icon: 'release' }] };
const FOOT: NavItem[] = [{ label: 'Settings', href: '#/settings/email', icon: 'settings' }, { label: 'Jo Example', href: '#/account', icon: 'person' }];
const settings = (at: string): typeof PLACES => [
  { items: [{ label: 'Back to the site', href: '#/forms', icon: 'previous' }] },
  { label: 'Jo Example', items: [{ label: 'Your account', href: '#/account', icon: 'person' }] },
  { label: 'This site', items: [{ label: 'General', href: '#/general', icon: 'settings' }, { label: 'People', href: '#/people', icon: 'people' }, { label: 'Agents', href: '#/agents', icon: 'agent' }, { label: 'Collections and fields', href: '#/structure', icon: 'structure' }] },
  { label: 'Plugins', items: [{ label: 'Email', href: '#/settings/email', icon: 'extension', current: at === 'email' }] },
];

let stage = asked.get('stage') ?? 'Production';
function Looks() {
  const [at, setAt] = useState(stage); stage = at;
  const [hash, setHash] = useState(location.hash), [sent, setSent] = useState(look === 'empty' || look === 'noforms' ? [] : look === 'some' ? SENT.map(s => ['s14', 's12'].includes(s.id) ? { ...s, state: 'handled' as const } : s) : SENT), [done, setDone] = useState('');
  const go = (to: string) => { location.hash = to; };
  window.onhashchange = () => setHash(location.hash);
  const [, area = 'forms', a = '', b = '', c = ''] = hash.split('/'), fresh = SENT.filter(s => !s.stage && s.state === 'new').length, here = sent.filter(s => (s.stage ?? 'Production') === at);
  const forms = area === 'forms' || area === 'hash', only = FORMS.length === 1, n = (f?: Form) => here.filter(s => s.state === 'new' && (!f || s.form === f.id)).length || undefined;
  const form = a && a !== 'all' && a !== 'settings' ? a : '', set = a === 'settings' || b === 'settings';
  const all = { label: 'All submissions', href: '#/forms/all', count: n(), current: !form && !set }, gear = { label: reads ? '' : 'Settings', href: '#/forms/settings', current: a === 'settings' };
  const each = FORMS.map(f => ({ label: f.name, href: `#/forms/${f.id}`, count: n(f), word: f.closed ? 'Closed' : undefined, current: form === f.id }));
  const pick = { value: at, of: ['Production', 'Test', 'Development'], onPick: setAt };
  const menu: PluginMenu = area === 'bookings' ? { name: 'Bookings', stage: pick, groups: [{ items: [{ label: 'All bookings', href: '#/bookings', count: 2, current: !a }, { label: 'This week', href: '#/bookings/week' }] }, { label: 'Calendars', items: CALENDARS.map(c => ({ ...c, current: a !== 'settings' && c.href.endsWith(`/${a}`) })) }], foot: [{ label: 'Settings', href: '#/bookings/settings', icon: 'settings' }] }
    : { name: 'Forms', stage: pick, groups: [{ items: [all] }, { label: 'Forms', items: each }], ...(reads ? {} : { foot: [{ ...gear, icon: 'settings' as const }] }) };
  const screen = area === 'settings' ? a === 'email' ? <Email /> : <Email /> : area === 'pages' ? <Pages /> : area === 'bookings' ? b === 'settings' ? <Calendar /> : <Bookings one={a} />
    : a === 'settings' ? only ? <OneForm key="only" f={FORMS[0]!} only /> : <FormSettings /> : b === 'settings' ? <OneForm key={a} f={of(a)} /> : <Submissions key={(form || 'all') + at} {...{ sent: here, setDone, go }} setSent={now => setSent(sent.map(s => now.find(x => x.id === s.id) ?? s))} form={form || (only ? FORMS[0]!.id : 'all')} show={(b || 'new') as State} open={c} />;
  const plugin = (area === 'forms' && !only && look !== 'noforms') || area === 'bookings', swapped = plugin && way === 'instead';
  const inside = plugin && way === 'beside' ? <WithMenu menu={menu} start={asked.has('open')}>{screen}</WithMenu> : screen;
  const forNow = FORMS.length > 6 ? [...each.slice(0, 5), { label: `All ${FORMS.length} forms`, href: '#/forms/settings' }] : each;
  const visitors = { label: 'From visitors', items: [{ label: 'Forms', href: '#/forms', icon: 'extension' as const, count: fresh || undefined, current: area === 'forms' && way !== 'under' }, ...(area === 'forms' && way === 'under' ? [all, ...forNow, gear] : []), ...(area === 'bookings' ? [{ label: 'Bookings', href: '#/bookings', icon: 'extension' as const, count: 2, current: true }] : [])] };
  const own: typeof PLACES = [{ items: [{ label: 'Back to the site', href: '#/pages', icon: 'previous' }] }, { label: 'Forms', items: [{ ...all, icon: 'entries' }] }, { label: 'Each form', items: each.map(e => ({ ...e, icon: 'page' as const })) }, { items: [{ ...gear, icon: 'settings' }] }];
  const pages = PLACES.map(g => ({ ...g, items: g.items.map(i => ({ ...i, current: area === 'pages' && i.label === 'Pages' })) }));
  return <Shell site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ id: 'jo', role: 'jo@example.test' }} foot={area === 'settings' || swapped ? [] : FOOT}
    account={<button type="button" className="wb-button">Sign out</button>} status={<span>{area === 'settings' ? 'Settings' : fresh ? several(fresh, 'new submission', 'new submissions') : 'Nothing new'}</span>}
    sections={area === 'settings' ? settings(a) : swapped ? own : way === 'under' ? [...pages, SITE, visitors] : [...pages, visitors, SITE]}>
    {way === 'under' && <style>{'.wb-side li a:not(:has(>.wb-icon)){padding-left:33px}'}</style>}
    {inside}{area !== 'settings' && (look === 'off' ? <Notices><Notice actions={<button type="button" className="wb-button">Turn it on</button>}><strong>Forms is off.</strong> Visitors can’t send anything. What they sent before is still here.</Notice></Notices>
      : look === 'some' ? <Notices><Notice actions={<button type="button" className="wb-button">Undo</button>}><strong>2 are handled, 1 isn’t.</strong> Kit changed the one from Wren Castellan just before, so it stayed as it was.</Notice></Notices>
      : look === 'stale' ? <Notices><Notice actions={<button type="button" className="wb-button">Try again</button>}><strong>Can’t read what is new.</strong> What you see is from 14:20.</Notice></Notices> : <Notices done={done} onClose={() => setDone('')} />)}</Shell>;
}

const partial = look === 'partial', reads = look === 'reader' || look === 'kit' || partial;
/** To the settings of the form one is looking at. Those of every form are in the menu. With one form there is no menu, so the stage is chosen here. */
const Gear = ({ form }: { form: string }) => reads || form === 'all' ? null : <a className="wb-button" href={FORMS.length > 1 ? `#/forms/${form}/settings` : '#/forms/settings'} aria-label={`Settings of ${of(form).name}`}><Icon name="settings" /><span className="wb-wide">Settings</span></a>;
const CALENDARS = [{ label: 'The print studio', href: '#/bookings/studio', count: 2 }, { label: 'The long hall', href: '#/bookings/hall' }, { label: 'Tasting table', href: '#/bookings/table', word: 'Closed' }];
const Pages = () => <><PluginHead title="Pages" actions={<button type="button" className="wb-button" data-main="">New page</button>} /><div className="wb-body wb-entries"><Things label="Pages" name="Page" columns={[{ key: 'at', label: 'Address' }, { key: 'by', label: 'Changed by', spare: true }, { key: 'last', label: 'Last change', spare: true }]} lines={[['Visit', '/visit', 'Jo', 'Today'], ['About', '/about', 'Kit', 'Yesterday'], ['Shop', '/shop', 'Kit', 'Yesterday'], ['School visits', '/learn/schools', 'Jo', '20 Mar'], ['Hire', '/hire', 'Jo', '12 Mar']].map(([name, at, by, last]) => ({ id: at!, href: '#/pages', name: name!, cells: [at, by, last], state: at === '/shop' ? <Status tone="draft">Draft</Status> : <Status tone="ok">Live</Status> }))} /></div></>;
/** Another plugin, from the same pieces. Bookings isn’t built: this shows that nothing in them knows about forms. */
function Bookings({ one }: { one: string }) {
  const rows = [['b1', 'Theo Abara', 'office@fernhill.example', 'Clay for 28 children', 'The print studio', 'ask', 'Tue 30 Mar, 10:00', '#'], ['b2', 'Marta Linden', 'marta@linden.example', 'Two hours at the small press', 'The print studio', 'ask', 'Wed 31 Mar, 14:00', '#'], ['b3', 'Ines Vold', 'ines@voldandsons.example', 'Wedding lunch, forty people', 'The long hall', 'yes', 'Sat 12 Jun, 12:00', '#']].filter(r => !one || CALENDARS.find(c => c.href.endsWith(`/${one}`))?.label === r[4]);
  const lines = rows.map((r): RecordLine => ({ id: r[0]!, href: `#/bookings/${one}`, name: r[1]!, under: r[2]!, cells: one ? [r[3]!] : [r[3]!, r[4]!], state: r[5] === 'ask' ? <Status tone="busy">To confirm</Status> : <Status tone="ok">Confirmed</Status>, at: r[6]!.split(',')[0]!, when: r[6]!, fresh: r[5] === 'ask' }));
  return <><PluginHead title={CALENDARS.find(c => c.href.endsWith(`/${one}`) && one)?.label ?? 'All bookings'} state="" actions={one ? <a className="wb-button" href={`#/bookings/${one}/settings`}><Icon name="settings" /><span className="wb-wide">Settings</span></a> : undefined} />
    <div className="wb-sift"><Filters label="Which bookings" items={[{ label: 'To confirm', href: '#/bookings', count: 2, current: true }, { label: 'Coming', href: '#/bookings', count: 1 }, { label: 'Past', href: '#/bookings', count: 14 }, { label: 'Cancelled', href: '#/bookings', count: 0 }]} /><span className="wb-find"><input type="search" className="wb-search" aria-label="Search bookings" placeholder="Search" /></span></div>
    <Under open={null}><Records label="Bookings" name="Who" time="When" columns={[{ key: 'what', label: 'What for', wide: true }, ...(one ? [] : [{ key: 'where', label: 'Calendar', spare: true }])]} lines={lines} order="newest" onOrder={() => {}} picked={new Set()} onPick={() => {}} /></Under></>;
}

function Submissions({ sent, setSent, setDone, go, form, show, open }: { sent: Sent[]; setSent(s: Sent[]): void; setDone(s: string): void; go(to: string): void; form: string; show: State; open: string }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(look === 'picked' ? ['s14', 's12', 's11'] : [])), [text, setText] = useState(look === 'notfound' ? 'zebra' : ''), [order, setOrder] = useState<'newest' | 'oldest'>('newest'), [exporting, setExporting] = useState(look === 'export');
  // Which rows this list has is settled when it is opened, so one that is dealt with stays where it is.
  const here = sent.filter(s => form === 'all' || s.form === form), [kept, setKept] = useState({ show, ids: new Set(here.filter(s => s.state === show || (look === 'some' && ['s14', 's12'].includes(s.id))).map(s => s.id)) });
  if (kept.show !== show) setKept({ show, ids: new Set(here.filter(s => s.state === show).map(s => s.id)) });
  const rows = here.filter(s => kept.ids.has(s.id) && `${s.name} ${s.from} ${words(s)}`.toLowerCase().includes(text.trim().toLowerCase())), list = order === 'newest' ? rows : [...rows].reverse();
  const base = `#/forms/${form}`, at = list.findIndex(s => s.id === open), now = sent.find(s => s.id === open), title = form === 'all' ? 'All submissions' : of(form).name;
  const move = (ids: string[], to: State, said: string) => { setSent(sent.map(s => ids.includes(s.id) ? { ...s, state: to } : s)); setPicked(new Set()); setDone(said); };
  const lines = list.map((s): RecordLine => ({ id: s.id, href: `${base}/${show}/${s.id}`, name: s.name ?? (partial ? 'Name not shown' : 'No name'), under: s.from ?? (partial ? 'You can’t see who sent it' : 'The form doesn’t ask'), cells: form === 'all' ? [words(s) || 'You can’t see the message', of(s.form).name] : [words(s) || 'You can’t see the message'], state: <Status tone={STATES[s.state].tone}>{STATES[s.state].label}</Status>, at: s.at, when: s.when, fresh: s.state === 'new', caution: s.like && 'Maybe the same as the one after it. Both are kept, because one could be real.' }));
  const count = (s: State) => here.filter(x => x.state === s).length;
  return <><PluginHead title={title} {...(look === 'off' ? { state: 'Off' } : {})} actions={<><Gear form={form} />{!reads && <button type="button" className="wb-button" aria-disabled="true" title="Not available yet">Export</button>}</>} />
    <div className="wb-sift"><Filters label="Which submissions" items={(Object.keys(STATES) as State[]).map(s => ({ label: STATES[s].label, href: `${base}/${s}`, current: s === show, ...(look === 'reading' ? {} : { count: count(s) }) }))} />
      <span className="wb-find"><input type="search" className="wb-search" aria-label="Search submissions" placeholder="Search" value={text} onChange={e => setText(e.currentTarget.value)} /></span></div>
    <Under open={now ? <One key={now.id} s={now} reads={reads} close={() => { go(`${base}/${show}`); }} previous={at > 0 ? lines[at - 1]!.href : undefined} next={at >= 0 && at < lines.length - 1 ? lines[at + 1]!.href : undefined} onMove={(to, said) => move([now.id], to, said)} />
      : <Picked count={picked.size} what={['submission', 'submissions']} onNone={() => setPicked(new Set())}><button type="button" className="wb-button" onClick={() => move([...picked], 'handled', `${several(picked.size, 'submission is', 'submissions are')} handled.`)}>Mark handled</button><button type="button" className="wb-button" onClick={() => move([...picked], 'spam', `${several(picked.size, 'submission', 'submissions')} moved to spam.`)}>Spam</button><button type="button" className="wb-button" onClick={() => setExporting(true)}>Export</button><button type="button" className="wb-button">Delete</button></Picked>}>
      {look === 'reading' ? <Waiting label="Reading the submissions…" rows={5} />
        : look === 'failed' ? <div role="alert"><Empty title="Can’t read the submissions." action={<button type="button" className="wb-button">Try again</button>}>Where they are kept didn’t answer. Nothing that was received is lost.</Empty></div>
        : lines.length ? <Records label={title} name="From" columns={form === 'all' ? COLUMNS : COLUMNS.slice(0, 1)} {...{ lines, order }} current={open} onOrder={setOrder} {...(reads ? {} : { picked, onPick: (ids: string[], on: boolean) => setPicked(was => { const next = new Set(was); for (const id of ids) on ? next.add(id) : next.delete(id); return next; }) })} />
        : text.trim() ? <Empty whole spot="search" title={`No submission here has “${text.trim()}”.`} action={<button type="button" className="wb-button" onClick={() => setText('')}>Clear the search</button>}>It looks through names and messages. Open one to see everything that was sent.</Empty>
        : sent.length ? <Empty whole spot="search" title={`Nothing is ${STATES[show].label.toLowerCase()} here.`} action={<a className="wb-button" href={`${base}/handled`}>See what was handled</a>}>What visitors send next is under New.</Empty>
        : stage !== 'Production' && look !== 'empty' ? <Empty whole spot="nothing" title={`Nothing was sent on ${stage} yet`}>Try a form there, and what you send is kept here. Visitors never see it.</Empty>
        : <Empty whole spot="nothing" title="Nobody has sent anything yet">What visitors send with a form on the site is kept here. You can try one yourself on the draft of the page.</Empty>}
      {look === 'long' && <p className="wb-after"><button type="button" className="wb-button">Show 200 more</button></p>}</Under>
    {exporting && <Export title={title} count={picked.size || rows.length} chosen={picked.size > 0} show={show} onClose={() => setExporting(false)} />}</>;
}

function One({ s, reads, close, previous, next, onMove }: { s: Sent; reads: boolean; close(): void; previous?: string | undefined; next?: string | undefined; onMove(to: State, said: string): void }) {
  const [note, setNote] = useState(s.note ?? ''), name = s.name ?? (partial ? 'Name not shown' : 'No name'), handled = s.state === 'handled';
  return <Pane title={name} under={s.from ?? (partial ? 'An owner decides who can see who sent it' : 'This form doesn’t ask for an address')} {...{ previous, next }} onClose={close} state={<Status tone={STATES[s.state].tone}>{STATES[s.state].label}</Status>}
    actions={!reads && <>{s.from && <a className="wb-button" href={`mailto:${s.from}`}>Reply by email</a>}<button type="button" className="wb-button" data-main="" onClick={() => onMove(handled ? 'open' : 'handled', handled ? `${name} is open again.` : `${name} is handled.`)}><Words of={['Mark handled', 'Open it again']} show={handled ? 1 : 0} /></button>
      <More label={`the submission from ${name}`} items={[{ label: 'Leave it open', onSelect: () => onMove('open', `${name} is open.`), disabled: s.state === 'open' }, { label: 'Move to spam', onSelect: () => onMove('spam', `${name} was moved to spam.`) }, { label: 'Export this one', onSelect: () => {} }, { label: 'Delete for good', stop: true, onSelect: () => {} }]} /></>}>
    <Answers of={s.answers} />
    {!reads && <Note label="Note, for whoever can read this" value={note} onChange={setNote} />}
    <Facts label="About it" of={[{ name: 'Form', value: `${of(s.form).name}, sent from ${s.page ?? of(s.form).pages[0] ?? '/whats-on'}` }, { name: 'Received', value: s.when }, { name: 'Kept', value: handled ? 'A year after it was handled' : 'Two years, unless someone handles it' }]} />
    <Happened label="What happened" of={[...(handled ? [{ what: 'You marked it handled', at: 'Now' }] : []), s.id === 's13' ? { what: 'The email about it never left. There was no connection to Resend.', at: '2 hours', trouble: true, act: <button type="button" className="wb-button">Try again</button> } : { what: 'The email about it to Kit and Jo was sent', at: s.at }, { what: 'Received', at: s.at }]} /></Pane>;
}

function Export({ title, count, chosen, show, onClose }: { title: string; count: number; chosen: boolean; show: State; onClose(): void }) {
  const [as, setAs] = useState('csv');
  return <Dialog title="Export submissions" detail={`From ${title}.`} onClose={onClose}><form className="wb-create" onSubmit={e => { e.preventDefault(); onClose(); }}>
    <label>Which ones<select defaultValue="these">{chosen && <option value="these">The {count} you picked</option>}{!chosen && <option value="these">The {count} in this list, {STATES[show].label.toLowerCase()}</option>}<option value="all">All of them, except spam</option></select></label>
    <label>As<select value={as} onChange={e => setAs(e.currentTarget.value)}><option value="csv">A table for Excel or Numbers (CSV)</option><option value="json">Everything, for a program (JSON)</option></select></label>
    <p>The file has names, addresses and messages in it. That you exported it is on record.</p>
    <div className="wb-actions"><button type="button" className="wb-button" onClick={onClose}>Cancel</button><button className="wb-button" data-main="">Export {count}</button></div></form></Dialog>;
}

type Group = 'line' | 'read' | 'told' | 'keep';
const DOES: { [g in Group]: string } = { line: 'privacy line', read: 'who can read', told: 'who is told', keep: 'time kept' };
const EVERY = { line: 'We use what you write only to answer you.', told: ['Jo Example (you)', 'Kit Example'], keep: { handled: '1 year', open: '2 years', spam: '30 days' } };
type Kept = typeof EVERY.keep;
/** What a form has for itself. What isn’t here follows every form. */
const OWN: { [form: string]: Group[] } = { hall: ['told', 'keep'], f3: ['read'], f7: ['line', 'read', 'keep'], f12: ['told'] };
const SAYS: { [t: string]: string } = { '30 days': '30 days', '6 months': 'six months', '1 year': 'a year', '2 years': 'two years' };
/** Wiblet writes how long it is kept behind the line, from what is set, so the two can’t say different things. */
const After = ({ keep }: { keep: Kept }) => <>Wiblet adds: {keep.handled === keep.open ? `“It is deleted ${SAYS[keep.open]} after it came in or was dealt with.”` : `“It is deleted ${SAYS[keep.handled]} after we have dealt with it, or after ${SAYS[keep.open]} if we never do.”`}</>;
const Line = ({ keep, saved, detail }: { keep: Kept; saved(): void; detail: string }) => { const [line, setLine] = useState(look === 'noline' ? '' : EVERY.line);
  return <LongSetting title="Line about privacy" detail={detail} caution={!line.trim() && 'Write a line about privacy. A page with a form can’t be published without one.'} after={<After keep={keep} />} value={line} onChange={setLine} onLeave={saved} />; };
const Readers = ({ saved, follows }: { saved(): void; follows?: boolean }) => <>
  <SettingRow title="Jo Example (you)" detail="Owner">Everything</SettingRow>
  <SettingRow title="Kit Example" detail="Editor">{ids => <select {...ids} defaultValue="handle" onChange={saved}><option value="read">Only read</option><option value="handle">Read and handle</option><option value="export">Also export and delete</option><option>Take away</option></select>}</SettingRow>
  <SettingRow title="Anyone else" detail="From the people who work on this site."><button type="button" className="wb-button">{follows ? 'Can’t read them' : 'Choose someone'}</button></SettingRow></>;
/** People who may read the form, and addresses that belong to nobody in particular, such as the office’s. An owner approves each one, for each stage. */
const Told = ({ is, saved }: { is: string[]; saved(): void }) => { const [on, setOn] = useState<ReadonlySet<string>>(new Set(is)); const off = look === 'nomail' && 'Email is off for Production, so nobody is told. What visitors send is still kept.';
  return <>{[['Jo Example (you)', 'jo@example.test'], ['Kit Example', 'kit@example.test'], ['bookings@example.test', 'A shared address. Jo approved it on 12 March.']].map(([name, detail]) => <SettingRow key={name} title={name!} detail={detail} caution={on.has(name!) && off}>{ids => <Switch {...ids} on={on.has(name!)} onTurn={to => { setOn(o => { const next = new Set(o); to ? next.add(name!) : next.delete(name!); return next; }); saved(); }} />}</SettingRow>)}
    <SettingRow title="Another address" detail="For one that several people read."><button type="button" className="wb-button">Add an address</button></SettingRow></>; };
const SAID = 'By email. It says that there is something new, and nothing of what was written. People here can read the form.';
const Keep = ({ keep, onKeep }: { keep: Kept; onKeep(k: Kept): void }) => <>{([['handled', 'Handled', 'From the day someone marks it.'], ['open', 'New and open', 'From the day it arrived.'], ['spam', 'Spam', 'From the day it arrived.']] as const).map(([k, title, detail]) =>
  <SettingRow key={k} title={title} detail={detail}>{ids => <select {...ids} value={keep[k]} onChange={e => onKeep({ ...keep, [k]: e.currentTarget.value })}>{Object.keys(SAYS).map(m => <option key={m}>{m}</option>)}</select>}</SettingRow>)}</>;
const KEPT = 'After that they are deleted for good. Copies in backups go up to two weeks later.', NEXT = 'A change comes with the next release, for what is sent after it.';

/** What every form of the site does, and the way to each one’s own. */
function FormSettings() {
  const [state, setState] = useState(''), saved = () => setState('Saved'), [keep, setKeep] = useState<Kept>(EVERY.keep);
  const own = FORMS.filter(f => OWN[f.id]), list = FORMS.length > 6 ? [...own, ...FORMS.filter(f => !OWN[f.id])] : FORMS;
  // Whom a change here reaches, said where it is made.
  const reach = (g: Group) => { const not = own.filter(f => OWN[f.id]!.includes(g)); return not.length === 0 ? 'Every form follows this.' : not.length < 3 ? `Every form follows this, except ${not.map(f => f.name).join(' and ')}.` : `${FORMS.length - not.length} of ${FORMS.length} forms follow this. ${not.length} have their own.`; };
  return <><PluginHead title={'Settings'} state={state} /><div className="wb-body"><div className="wb-column">
    <Card title="Each form" detail="Open one to close it, or to give it settings of its own."><Several of={list} what="forms" first={6}>{some => some.map(f =>
      <ThingRow key={f.id} href={`#/forms/${f.id}/settings`} name={f.name} detail={where(f)} differs={OWN[f.id] && `Differs in ${OWN[f.id]!.map(g => DOES[g]).join(', ').replace(/, ([^,]*)$/, ' and $1')}`} state={f.closed ? <Status tone="none">Closed</Status> : <Status tone="ok">Accepting</Status>} />)}</Several></Card>
    <Card title="Privacy, for every form" detail={`${reach('line')} ${NEXT}`}><Line {...{ keep, saved }} detail="Stands under the form. Say what you do with what people send." /></Card>
    <Card title="Who can read, for every form" detail={`${reach('read')} Owners always can.`}><Readers saved={saved} /></Card>
    <Card title="Who is told, for every form" detail={`${reach('told')} ${SAID}`}><Told is={EVERY.told} saved={saved} /></Card>
    <Card title="Time kept, for every form" detail={`${reach('keep')} ${KEPT} ${NEXT}`}><Keep keep={keep} onKeep={k => { setKeep(k); saved(); }} /></Card>
    <Card title="Turn Forms off"><SettingRow title="Forms is on" detail="Off, every form says that nothing can be sent now. What was sent stays, and you can still read it."><button type="button" className="wb-button" data-stop="">Turn off</button></SettingRow></Card>
  </div></div><Notices done="" /></>;
}

/** One form’s own. With only one form there is nothing to follow, so it is all there is: `only`. */
function OneForm({ f, only }: { f: Form; only?: boolean }) {
  const [state, setState] = useState(''), saved = () => setState('Saved'), [open, setOpen] = useState(!f.closed), [own, setOwn] = useState<ReadonlySet<Group>>(new Set(OWN[f.id] ?? [])), [keep, setKeep] = useState<Kept>(OWN[f.id]?.includes('keep') ? { handled: '2 years', open: '2 years', spam: '30 days' } : EVERY.keep), [done, setDone] = useState('');
  const group = (g: Group, title: string, detail: string | undefined, inside: React.ReactNode) => only ? <Card title={title} {...(detail ? { detail } : {})}>{inside}</Card>
    : <OwnCard title={title} {...(detail ? { detail } : {})} all="As every form" own={own.has(g)} onOwn={to => { setOwn(o => { const next = new Set(o); to ? next.add(g) : next.delete(g); return next; }); if (!to && g === 'keep') setKeep(EVERY.keep); saved(); setDone(to ? '' : `${title}: as every form again.`); }}><Fragment key={String(own.has(g))}>{inside}</Fragment></OwnCard>;
  return <><PluginHead title={only ? 'Settings' : `Settings`} crumb={{ label: f.name, href: `#/forms/${f.id}` }} state={state} /><div className="wb-body"><div className="wb-column">
    <Card><SettingRow title="Takes submissions" detail="Closed, it says on the page that nothing can be sent now.">{ids => <Switch {...ids} words={['Closed', 'Accepting']} on={open} onTurn={on => { setOpen(on); saved(); }} />}</SettingRow>
      <ThingRow href={`#/forms/${f.id}`} name="What was sent" detail={`${several(SENT.filter(s => s.form === f.id && s.state === 'new').length, 'is new', 'are new')}, ${several(SENT.filter(s => s.form === f.id && s.state === 'open').length, 'is open', 'are open')}`} /></Card>
    <Card title="Where it is" detail="A developer puts it there in the site’s code. From wherever it is sent, it comes in here, and says from which page.">{f.pages.length ? f.pages.map(p => <SettingRow key={p} title={p}><span className="wb-acts">{p === f.draft ? <Status tone="draft">Draft</Status> : <Status tone="ok">Live</Status>}</span></SettingRow>) : <SettingRow title="Every page" detail="It is in the foot of the site."><Status tone="ok">Live</Status></SettingRow>}</Card>
    {group('line', 'Privacy', NEXT, <Line {...{ keep, saved }} detail="Stands under the form. Say what you do with what people send." />)}
    {group('read', 'Who can read', 'Owners always can.', <Readers saved={saved} follows={!only && !own.has('read')} />)}
    {group('told', 'Who is told', SAID, <Told is={own.has('told') && !only ? ['bookings@example.test'] : EVERY.told} saved={saved} />)}
    {group('keep', 'Time kept', `${KEPT} ${NEXT}`, <Keep keep={keep} onKeep={k => { setKeep(k); saved(); }} />)}
    {only && <Card title="Turn Forms off"><SettingRow title="Forms is on" detail="Off, the form says that nothing can be sent now. What was sent stays, and you can still read it."><button type="button" className="wb-button" data-stop="">Turn off</button></SettingRow></Card>}
  </div></div><Notices done={done} onClose={() => setDone('')} /></>;
}

/** Another plugin with several of its thing, from the same pieces. Bookings isn’t built: this shows that nothing in them knows about forms. */
function Calendar() {
  const [own, setOwn] = useState(true), [other, setOther] = useState(false);
  return <><PluginHead title="Settings" crumb={{ label: 'The print studio', href: '#/bookings/studio' }} state="" /><div className="wb-body"><div className="wb-column">
    <Card><SettingRow title="Takes bookings" detail="Closed, it says on the page that nothing can be booked now.">{ids => <Switch {...ids} words={['Closed', 'Open']} on onTurn={() => {}} />}</SettingRow></Card>
    <OwnCard title="When it can be booked" all="As every calendar" own={own} onOwn={setOwn}><SettingRow title="Earliest" detail="Before the time itself.">{ids => <select {...ids}><option>2 days before</option></select>}</SettingRow><SettingRow title="Furthest ahead">{ids => <select {...ids}><option>3 months</option></select>}</SettingRow></OwnCard>
    <OwnCard title="Who is told" all="As every calendar" own={other} onOwn={setOther}><SettingRow title="Tell by email" detail="Says that there is a booking, and nothing of who made it.">{ids => <input {...ids} defaultValue="jo@example.test" />}</SettingRow></OwnCard>
  </div></div><Notices done="" /></>;
}

type Mail = 'send' | 'keep' | 'off';
const STAGES = ['Production', 'Test', 'Development'] as const;
const WENT: { what: string; to: string; state: string; tone: Tone; at: string; stage: string; why?: string; act?: string }[] = [
  { what: 'New in Contact', to: 'jo@example.test', state: 'Sent', tone: 'ok', at: '14 min', stage: 'Production' },
  { what: 'New in School visits', to: 'kit@example.test', state: 'Not sent', tone: 'stop', at: '2 hours', stage: 'Production', why: 'There was no connection to Resend, so it never left.', act: 'Try again' },
  { what: 'New in Contact', to: 'kit@example.test', state: 'Unknown', tone: 'draft', at: '4 hours', stage: 'Production', why: 'Resend didn’t answer in time. Sent again, it may arrive twice.', act: 'Send it again' },
  { what: 'New in Hire the long hall', to: 'kit@example.test', state: 'Sent', tone: 'ok', at: 'Yesterday', stage: 'Production' },
  { what: 'New in School visits', to: 'kit@example.test', state: 'Kept here', tone: 'none', at: '23 Mar', stage: 'Test' },
];
function Email() {
  const bare = look === 'bare', refused = look === 'refused' || look === 'sent';
  const [mail, setMail] = useState<{ [s: string]: Mail }>(bare ? { Production: 'off', Test: 'keep', Development: 'off' } : { Production: 'send', Test: 'keep', Development: 'off' }), [asks, setAsks] = useState(look === 'key' || look === 'keyrefused' ? 'Production' : ''), [state, setState] = useState(''), [only, setOnly] = useState(false);
  const at = (s: string) => !bare && s === 'Production' ? refused ? <Status tone="stop">Key refused</Status> : mail[s] === 'send' ? <Status tone="ok">Sending</Status> : <Status tone="none">Off</Status> : mail[s] === 'keep' ? <Status tone="none">Kept here</Status> : <Status tone="none">Off</Status>;
  const says = (s: string) => s === 'Production' ? bare ? 'No sender and no key yet.' : 'From office@ninefold.example. Jo entered the key on 12 March, and it was last used today.' : s === 'Test' ? 'Nothing leaves Wiblet. The last 30 are below, for you to look at.' : 'No sender and no key yet.';
  const went = WENT.filter(w => !only || w.tone === 'stop' || w.tone === 'draft');
  return <><PluginHead title="Email" state={state} />{look === 'denied' ? <div className="wb-body"><Empty title="Only owners can see this">Ask Jo Example, who owns this site, if something about email has to change.</Empty></div>
    : look === 'failed' ? <div className="wb-body" role="alert"><Empty title="Can’t read the email settings." action={<button type="button" className="wb-button">Try again</button>}>The server didn’t answer. Nothing was changed.</Empty></div>
    : <div className="wb-body"><div className="wb-column">
    <Card title="Where email goes" detail="Wiblet sends email, such as word that a form has something new, through your own account at Resend. Each stage has a sender and a key of its own.">{STAGES.map(s => { const ready = !bare && s === 'Production'; return <StageRow key={s} stage={s} state={at(s)} detail={says(s)} tone={refused && s === 'Production' ? 'stop' : 'caution'} caution={refused && s === 'Production' && 'Resend doesn’t accept this key any more. Nothing has been sent since 12:11. Enter a new one.'}
      more={<More label={`email from ${s}`} items={ready ? [{ label: 'Send me a test', onSelect: () => {} }, { label: 'Change the sender', onSelect: () => setAsks(s) }, { label: 'Enter a new key', onSelect: () => setAsks(s) }, { label: 'Remove the key', stop: true, onSelect: () => {} }] : [{ label: 'Set up a sender and key', onSelect: () => setAsks(s) }]} />}>
      {ids => <select {...ids} value={mail[s]} onChange={e => { const to = e.currentTarget.value as Mail; if (to === 'send' && !ready) return setAsks(s); setMail(m => ({ ...m, [s]: to })); setState('Saved'); }}><option value="send">{ready ? 'Send with Resend' : 'Send with Resend…'}</option><option value="keep">Keep here, don’t send</option><option value="off">Off</option></select>}</StageRow>; })}</Card>
    <HeadedCard title="What went out" end={<Either label="Which emails" value={only ? 'look' : 'all'} onPick={v => setOnly(v === 'look')} of={[{ value: 'all', label: 'All' }, { value: 'look', label: `Needs a look ${bare ? 0 : 2}` }]} />}>
      {bare ? <SettingRow title="Nothing yet" detail="Each email is listed here with what became of it." /> : went.map((w, n) => <OutcomeRow key={n} title={w.what} detail={<>{w.why ?? `To ${w.to}`}{w.stage !== 'Production' && `, from ${w.stage}`}</>} at={w.at} state={<Status tone={w.tone}>{w.state}</Status>} act={w.act && <button type="button" className="wb-button" aria-label={`${w.act}: ${w.what}`}>{w.act}</button>} />)}</HeadedCard>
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
