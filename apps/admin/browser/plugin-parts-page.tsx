import { Fragment, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css'; // As the installation has them, one after the other.
import '../connected/site.css';
import '../connected/entries.css';
import '../connected/plugins.css';
import { Card, Dialog, Empty, Filters, Icon, More, Notice, Notices, Said, SettingRow, Several, Shell, Status, Waiting, Words, type NavItem, type Tone } from '../src/index.ts';
import { Answers, Either, Facts, Happened, HeadedCard, LongSetting, Note, NoList, OldList, OutcomeRow, OwnCard, Pane, Picked, Records, ShowMore, StageRow, Switch, ThingRow, Things, Under, type Answer, type RecordColumn, type RecordLine, type What } from '../src/ui/plugin-parts.tsx';
import { Offers, PluginHead, STAGE_NAMES, WithMenu } from '../src/ui/plugin-menu.tsx';
import { addressOf, routeOf, type Asks, type Place, type Route, type Stage } from '../src/plugin-navigation.ts';

/**
 * For plugin-parts.check.ts, and as an example: how Forms and Email look when they are drawn from the shared pieces. Everybody
 * and everything in it is invented, nothing is kept, and no server is asked. `?look=` names the state and the hash is where one is.
 */
const asked = new URLSearchParams(location.search), look = asked.get('look') ?? '';

type State = 'new' | 'open' | 'handled' | 'spam' | 'aside';
const STATES: { [s in State]: { label: string; tone: Tone } } = { new: { label: 'New', tone: 'busy' }, open: { label: 'Open', tone: 'draft' }, handled: { label: 'Handled', tone: 'ok' }, spam: { label: 'Spam', tone: 'none' }, aside: { label: 'Set aside', tone: 'none' } };
interface Sent { id: string; form: string; state: State; name?: string; from?: string; answers: Answer[]; at: string; when: string; stage?: Stage; like?: string; note?: string; /** The page it was sent from, which is one of several when the form stands on several. */ page?: string }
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
  one('s16', 'hall', 'new', 'Trial Person', 'trial@ninefold.example', 'Trying the form before it goes live.', 'Yesterday', 'Thu 25 March 2027, 17:20', [{ question: 'Date', answer: 'Friday 2 April 2027' }], { stage: 'test' }),
  one('s10', 'hall', 'open', 'Ines Vold', 'ines@voldandsons.example', 'A small wedding lunch, forty people, no music after five.', 'Yesterday', 'Thu 25 March 2027, 16:42', [{ question: 'Date', answer: 'Saturday 12 June 2027' }], { note: 'Kit is asking the caterers. Answer by Monday.' }),
  { id: 's9', form: 'question', state: 'open', at: 'Yesterday', when: 'Thu 25 March 2027, 11:03', answers: [{ question: 'What would you like to know?', answer: 'Can I bring a sketchbook and a folding stool?', long: true }] },
  one('s8', 'contact', 'open', 'Oskar Pell', 'oskar@pell.example', 'I left a green umbrella in the cloakroom on Sunday. It has a duck for a handle.', 'Yesterday', 'Thu 25 March 2027, 09:15', [{ question: 'Which day?', answer: 'Sunday 21 March' }]),
  one('s7', 'schools', 'open', 'Ngaire Tui', 'ngaire@harbourside.example', 'We came last spring and the children still talk about the salt room. Could we have the same guide again?', '23 Mar', 'Tue 23 March 2027, 15:30', [{ question: 'School', answer: 'Harbourside' }, { question: 'How many children?', answer: '19' }], { stage: 'test' }),
  one('s6', 'contact', 'handled', 'Bram Okonjo', 'bram@okonjo.example', 'Are you open on Easter Monday?', '22 Mar', 'Mon 22 March 2027, 08:02', [{ question: 'Which day?', answer: 'Monday 29 March' }]),
  one('s5', 'hall', 'handled', 'Pilar Esteve', 'pilar@esteve.example', 'Rehearsals for a choir of thirty, four Wednesdays.', '20 Mar', 'Sat 20 March 2027, 13:44', [{ question: 'Date', answer: 'Wednesday 5 May 2027' }]),
  one('s4', 'contact', 'spam', 'SEO Expert', 'grow@rank-fast.example', 'We noticed that your website is not on the first page.', '20 Mar', 'Sat 20 March 2027, 03:12'),
];
const mine = new Set(FORMS.map(f => f.id)); for (let n = SENT.length; n--;) if (!mine.has(SENT[n]!.form)) SENT.splice(n, 1);
// Someone may read a form without seeing who sent it, or without the message. The place stays, and says so.
if (look === 'partial') for (const s of SENT) { delete s.name; delete s.from; if (s.form === 'schools') s.answers[0]!.answer = ''; }
if (look === 'long') SENT.unshift(one('s99', 'contact', 'new', 'Wolfeschlegelsteinhausenbergerdorff-Featherstonehaugh the Younger, on behalf of the whole family', 'a.very.long.address.without.any.space.in.it.at.all@department-of-long-names.example', `Averyveryverylongwordwithoutaspacethatgoesonandonuntilitcantfitanywhereatallinthiscolumn and then ${'some more words that go on for a while. '.repeat(40)}`, 'Now', 'Fri 26 March 2027, 14:20', [{ question: 'Which day, and at what time, and with how many people, so that we can tell whoever is at the door?', answer: 'Any' }]));
if (look === 'many') for (let n = 0; n < 40; n++) SENT.push(one(`m${n}`, 'contact', 'new', `Visitor ${n + 1}`, `v${n + 1}@visitors.example`, 'Are you open on Monday?', '2 Mar', 'Tue 2 March 2027, 10:00'));
const COLUMNS: RecordColumn[] = [{ key: 'words', label: 'Message', wide: true }, { key: 'form', label: 'Form', spare: true }];
const of = (id: string) => THIRTY.find(f => f.id === id)!, words = (s: Sent) => s.answers[0]!.answer.replace(/\s+/g, ' ');
const WHAT: What = ['submission', 'submissions'];
const several = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;

const PLACES: { label?: string; items: NavItem[] }[] = [
  { items: [{ label: 'Home', href: '#/', icon: 'home' }, { label: 'Changes', href: '#/changes', icon: 'review', count: 2 }] },
  { label: 'Content', items: [{ label: 'Pages', href: '#/pages', icon: 'page' }, { label: 'Exhibitions', href: '#/exhibitions', icon: 'entries' }, { label: 'Venues', href: '#/venues', icon: 'entries' }, { label: 'Media', href: '#/pictures', icon: 'picture' }] },
];
const SITE: { label: string; items: NavItem[] } = { label: 'Site', items: [{ label: 'Menus', href: '#/menus', icon: 'menu' }, { label: 'Site details', href: '#/details', icon: 'details' }, { label: 'Design', href: '#/design', icon: 'design' }, { label: 'Releases', href: '#/releases', icon: 'release' }] };
const FOOT: NavItem[] = [{ label: 'Settings', href: '#/settings/email', icon: 'settings' }, { label: 'Jo Example', href: '#/account', icon: 'person' }];
const settings = (at: string): typeof PLACES => [
  { items: [{ label: 'Back to the site', href: '#/plugins/forms', icon: 'previous' }] },
  { label: 'Jo Example', items: [{ label: 'Your account', href: '#/account', icon: 'person' }] },
  { label: 'This site', items: [{ label: 'General', href: '#/general', icon: 'settings' }, { label: 'People', href: '#/people', icon: 'people' }, { label: 'Agents', href: '#/agents', icon: 'agent' }, { label: 'Collections and fields', href: '#/structure', icon: 'structure' }] },
  { label: 'Plugins', items: [{ label: 'Email', href: '#/settings/email', icon: 'extension', current: at === 'email' }] },
];

/** The right to read them has ended while someone looked. */
const barred = look === 'refused' || look === 'forbidden';
const partial = look === 'partial', reads = look === 'reader' || look === 'kit' || partial;
/** An address on the stage that is shown. */
let on: Stage = 'production';
const to = (plugin: string, page: string | null, thing: string | null = null, more: Partial<Route> = {}) => addressOf({ plugin, page, thing, stage: on, ...more }, plugin === 'forms' ? 'new' : undefined);

const CALENDARS = [{ id: 'studio', label: 'The print studio', count: 2 }, { id: 'hall', label: 'The long hall' }, { id: 'table', label: 'Tasting table', word: 'Closed' }];
/** What the server would say, in its own shape. Nothing in the screens knows that it is made up. */
function answer(plugin: string, stage: Stage, sent: Sent[]): unknown {
  const op = (id: string, right: string, more: object = {}) => ({ id: `${plugin}.${id}`, right, version: 1, available: true, ...more }), head = { v: 1, status: 'ok', stage: { at: stage, of: ['dev', 'test', 'production'] }, plugin, place: 'visitors' };
  if (plugin === 'bookings') { const tabDetails = [{ id: 'ask', label: 'To confirm', tone: 'busy' }, { id: 'coming', label: 'coming', tone: 'ok' }, { id: 'past', label: 'past', tone: 'none' }, { id: 'cancelled', label: 'cancelled', tone: 'none' }], page = (more: object) => ({ read: op('list', 'read'), actions: [], tabs: tabDetails.map(t => t.id), tabDetails, ...more });
    return { ...head, title: 'Bookings', things: { one: 'calendar', many: 'Calendars' }, icon: 'calendar', settings: true, groups: [{ items: [page({ page: 'all', label: 'All bookings', count: 2 }), page({ page: 'week', label: 'This week' })] }, { label: 'Calendars', items: CALENDARS.map(({ id, ...c }) => page({ page: 'one', thing: id, settings: true, ...c })) }] }; }
  if (plugin !== 'forms' || look === 'refused') return { v: 1, status: 'unavailable' };
  const count = (f?: Form) => sent.filter(s => (s.stage ?? 'production') === stage && s.state === 'new' && (!f || s.form === f.id)).length, page = (more: object) => ({ read: op('list', 'read'), actions: reads ? [] : [op('export', 'export', { label: 'Export', available: false, reason: 'not_registered' })], tabs: Object.keys(STATES), tabDetails: Object.entries(STATES).map(([id, s]) => ({ id, ...s })), ...more });
  return { ...head, title: 'Forms', things: { one: 'form', many: 'Forms' }, icon: 'form', settings: !reads, groups: [{ items: [page({ page: 'all', label: 'All submissions', ...(barred ? {} : { count: count() }) })] }, ...(look === 'noforms' ? [] : [{ label: 'Forms', items: FORMS.map(f => page({ page: 'one', thing: f.id, label: f.name, ...(reads ? {} : { settings: true }), ...(f.closed ? { word: 'Closed' } : barred ? {} : { count: count(f) }) })) }])] };
}

function Looks() {
  const [hash, setHash] = useState(location.hash), [sent, setSent] = useState(look === 'empty' || look === 'noforms' ? [] : look === 'some' ? SENT.map(s => ['s14', 's12'].includes(s.id) ? { ...s, state: 'handled' as const } : s) : SENT), [done, setDone] = useState(''), [again, setAgain] = useState(0);
  const go = (href: string) => { location.hash = href; };
  window.onhashchange = () => setHash(location.hash);
  const [, area = '', a = ''] = hash.split('/'), route = area === '' ? routeOf('#/plugins/forms') : routeOf(hash); on = route?.stage ?? 'production';
  const fresh = barred ? 0 : SENT.filter(s => !s.stage && s.state === 'new').length, here = sent.filter(s => (s.stage ?? 'production') === on), forms = route?.plugin === 'forms', only = FORMS.length === 1;
  /** The server. It is read again after something was moved. */
  const now = useRef(sent); now.current = sent;
  const ask = (what: Asks) => new Promise<unknown>(ok => { if (look !== 'waiting') setTimeout(() => ok(answer(route!.plugin, what.stage, now.current)), look === 'slow' && what.stage !== 'production' ? 900 : 0); });
  const screen = (at: Route, place: Place | null) => at.plugin === 'bookings' ? at.settings ? <Calendar /> : <Bookings place={place!} />
    : at.settings ? place ? <OneForm key={at.thing} f={of(at.thing!)} /> : only ? <OneForm key="only" f={FORMS[0]!} only /> : <FormSettings />
    : <Submissions key={`${at.page} ${at.thing} ${on}`} {...{ sent: here, setDone, go }} place={place!} setSent={now => { setSent(sent.map(s => now.find(x => x.id === s.id) ?? s)); setAgain(again + 1); }} show={(at.tab ?? 'new') as State} open={at.open} />;
  /** What was done names people, so it is given to the menu, which lets it go with the right to see them. */
  const said = forms && !barred && (look === 'off' ? <Notices><Notice actions={<button type="button" className="wb-button">Turn it on</button>}><strong>Forms is off.</strong> Visitors can’t send anything. What they sent before is still here.</Notice></Notices>
      : look === 'some' ? <Notices><Notice actions={<button type="button" className="wb-button">Undo</button>}><strong>2 are handled, 1 isn’t.</strong> Kit changed the one from Wren Castellan just before, so it stayed as it was.</Notice></Notices>
      : look === 'stale' ? <Notices><OldList what={WHAT} changed={false} onAgain={() => {}} /></Notices> : look === 'changed' ? <Notices><OldList what={WHAT} changed onAgain={() => {}} /></Notices> : <Notices done={done} onClose={() => setDone('')} />);
  const visitors = { label: 'From visitors', items: [{ label: 'Forms', href: '#/plugins/forms', icon: 'extension' as const, count: fresh || undefined, current: forms }, ...(route?.plugin === 'bookings' ? [{ label: 'Bookings', href: '#/plugins/bookings', icon: 'extension' as const, count: 2, current: true }] : [])] };
  const pages = PLACES.map(g => ({ ...g, items: g.items.map(i => ({ ...i, current: area === 'pages' && i.label === 'Pages' })) }));
  return <Shell site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ role: 'jo@example.test' }} foot={area === 'settings' ? [] : FOOT}
    account={<button type="button" className="wb-button">Sign out</button>} status={<span>{area === 'settings' ? 'Settings' : fresh ? several(fresh, 'new submission', 'new submissions') : 'Nothing new'}</span>}
    sections={area === 'settings' ? settings(a) : [...pages, visitors, SITE]}>
    {area === 'settings' ? <Email /> : area === 'pages' ? <Pages /> : <WithMenu who="jo" ask={ask} again={again} at={route ?? routeOf('#/plugins/forms')!} name={route?.plugin === 'bookings' ? 'Bookings' : 'Forms'} onGo={go} start={asked.has('open')} notices={said}>{screen}</WithMenu>}</Shell>;
}

/** To the settings of the one that is looked at. Those of all are in the menu. */
const Gear = ({ plugin, place }: { plugin: string; place: Place }) => place.settings && FORMS.length > 1 ? <a className="wb-button" href={to(plugin, place.page, place.thing, { settings: true })} aria-label={`Settings of ${place.label}`}><Icon name="settings" /><span className="wb-wide">Settings</span></a> : null;
const Pages = () => <><PluginHead title="Pages" actions={<button type="button" className="wb-button" data-main="">New page</button>} /><div className="wb-body wb-entries"><Things label="Pages" name="Page" columns={[{ key: 'at', label: 'Address' }, { key: 'by', label: 'Changed by', spare: true }, { key: 'last', label: 'Last change', spare: true }]} lines={[['Visit', '/visit', 'Jo', 'Today'], ['About', '/about', 'Kit', 'Yesterday'], ['Shop', '/shop', 'Kit', 'Yesterday'], ['School visits', '/learn/schools', 'Jo', '20 Mar'], ['Hire', '/hire', 'Jo', '12 Mar']].map(([name, at, by, last]) => ({ id: at!, href: '#/pages', name: name!, cells: [at, by, last], state: at === '/shop' ? <Status tone="draft">Draft</Status> : <Status tone="ok">Live</Status> }))} /></div></>;
/** Another plugin, from the same pieces. Bookings isn’t built: this shows that nothing in them knows about forms. */
function Bookings({ place }: { place: Place }) {
  const one = place.thing, rows = [['b1', 'Theo Abara', 'office@fernhill.example', 'Clay for 28 children', 'The print studio', 'ask', 'Tue 30 Mar, 10:00'], ['b2', 'Marta Linden', 'marta@linden.example', 'Two hours at the small press', 'The print studio', 'ask', 'Wed 31 Mar, 14:00'], ['b3', 'Ines Vold', 'ines@voldandsons.example', 'Wedding lunch, forty people', 'The long hall', 'yes', 'Sat 12 Jun, 12:00']].filter(r => !one || place.label === r[4]);
  const lines = rows.map((r): RecordLine => ({ id: r[0]!, href: to('bookings', place.page, one), name: r[1]!, under: r[2]!, cells: one ? [r[3]!] : [r[3]!, r[4]!], state: r[5] === 'ask' ? <Status tone="busy">To confirm</Status> : <Status tone="ok">Confirmed</Status>, at: r[6]!.split(',')[0]!, when: r[6]!, fresh: r[5] === 'ask' }));
  return <><PluginHead title={place.label} state="" actions={<Gear plugin="bookings" place={place} />} />
    <div className="wb-sift"><Filters label="Which bookings" items={place.tabs.map((t, n) => ({ label: t.label, href: to('bookings', place.page, one, { tab: t.id }), count: [2, 1, 14, 0][n]!, current: n === 0 }))} /><span className="wb-find"><input type="search" className="wb-search" aria-label="Search bookings" placeholder="Search" /></span></div>
    <Under open={null}><Records label="Bookings" name="Who" time="When" columns={[{ key: 'what', label: 'What for', wide: true }, ...(one ? [] : [{ key: 'where', label: 'Calendar', spare: true }])]} lines={lines} order="newest" onOrder={() => {}} picked={new Set()} onPick={() => {}} /></Under></>;
}

function Submissions({ sent, setSent, setDone, go, place, show, open }: { sent: Sent[]; setSent(s: Sent[]): void; setDone(s: string): void; go(href: string): void; place: Place; show: State; open: string | null }) {
  const form = place.thing ?? 'all', view = (tab: string, open: string | null = null) => to('forms', place.page, place.thing, { tab, open });
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(look === 'picked' ? ['s14', 's12', 's11'] : [])), [text, setText] = useState(look === 'notfound' ? 'zebra' : ''), [order, setOrder] = useState<'newest' | 'oldest'>('newest'), [exporting, setExporting] = useState(look === 'export'), [more, setMore] = useState(false);
  // Which rows this list has is settled when it is opened, so one that is dealt with stays where it is.
  const here = sent.filter(s => form === 'all' || s.form === form), [kept, setKept] = useState({ show, ids: new Set(here.filter(s => s.state === show || (look === 'some' && ['s14', 's12'].includes(s.id))).map(s => s.id)) });
  if (kept.show !== show) setKept({ show, ids: new Set(here.filter(s => s.state === show).map(s => s.id)) });
  const rows = here.filter(s => kept.ids.has(s.id) && `${s.name} ${s.from} ${words(s)}`.toLowerCase().includes(text.trim().toLowerCase())), list = order === 'newest' ? rows : [...rows].reverse();
  const at = list.findIndex(s => s.id === open), now = sent.find(s => s.id === open), title = place.label;
  const move = (ids: string[], state: State, said: string) => { setSent(sent.map(s => ids.includes(s.id) ? { ...s, state } : s)); setPicked(new Set()); setDone(said); };
  const lines = list.map((s): RecordLine => ({ id: s.id, href: view(show, s.id), name: s.name ?? (partial ? 'Name not shown' : 'No name'), under: s.from ?? (partial ? 'You can’t see who sent it' : 'The form doesn’t ask'), cells: form === 'all' ? [words(s) || 'You can’t see the message', of(s.form).name] : [words(s) || 'You can’t see the message'], state: <Status tone={STATES[s.state].tone}>{STATES[s.state].label}</Status>, at: s.at, when: s.when, fresh: s.state === 'new', caution: s.like && 'Maybe the same as the one after it. Both are kept, because one could be real.' }));
  const count = (s: State) => here.filter(x => x.state === s).length;
  return <><PluginHead title={title} {...(look === 'off' ? { state: 'Off' } : {})} actions={<><Gear plugin="forms" place={place} /><Offers of={place.actions} onDo={() => setExporting(true)} /></>} />
    <div className="wb-sift"><Filters label="Which submissions" items={place.tabs.map(t => ({ label: t.label, href: view(t.id), current: t.id === show, ...(look === 'reading' || barred ? {} : { count: count(t.id as State) }) }))} />
      <span className="wb-find"><input type="search" className="wb-search" aria-label="Search submissions" placeholder="Search" value={text} onChange={e => setText(e.currentTarget.value)} /></span></div>
    <Under open={barred ? null : now ? <One key={now.id} s={now} reads={reads} close={() => { go(view(show)); }} previous={at > 0 ? lines[at - 1]!.href : undefined} next={at >= 0 && at < lines.length - 1 ? lines[at + 1]!.href : undefined} onMove={(to, said) => move([now.id], to, said)} />
      : <Picked count={picked.size} what={WHAT} onNone={() => setPicked(new Set())}><button type="button" className="wb-button" onClick={() => move([...picked], 'handled', `${several(picked.size, 'submission is', 'submissions are')} handled.`)}>Mark handled</button><button type="button" className="wb-button" onClick={() => move([...picked], 'spam', `${several(picked.size, 'submission', 'submissions')} moved to spam.`)}>Spam</button><Offers of={place.actions} onDo={() => setExporting(true)} /></Picked>}>
      {look === 'reading' ? <Waiting label="Reading the submissions…" rows={5} />
        : look === 'failed' ? <NoList why="failed" what={WHAT} onAgain={() => {}} /> : look === 'forbidden' ? <NoList why="forbidden" what={WHAT} />
        : lines.length ? <Records label={title} name="From" columns={form === 'all' ? COLUMNS : COLUMNS.slice(0, 1)} {...{ lines, order }} current={open ?? undefined} onOrder={setOrder} {...(reads ? {} : { picked, onPick: (ids: string[], on: boolean) => setPicked(was => { const next = new Set(was); for (const id of ids) on ? next.add(id) : next.delete(id); return next; }) })} />
        : text.trim() ? <NoList why="search" what={WHAT} text={text.trim()} onClear={() => setText('')} says="It looks through names and messages. Open one to see everything that was sent." />
        : sent.length ? <NoList why="filter" what={WHAT} text={STATES[show].label} other={{ label: 'See what was handled', href: view('handled') }} says="What visitors send next is under New." />
        : on !== 'production' && look !== 'empty' ? <NoList why="first" what={[`submission on ${STAGE_NAMES[on]}`, `submissions on ${STAGE_NAMES[on]}`]} says="Try a form there, and what you send is kept here. Visitors never see it." />
        : <NoList why="first" what={WHAT} says="What visitors send with a form on the site is kept here. You can try one yourself on the draft of the page." />}
      {(look === 'long' || look === 'many') && <ShowMore busy={more} onMore={() => { setMore(true); setTimeout(() => setMore(false), 400); }} />}</Under>
    {exporting && <Export title={title} count={picked.size || rows.length} chosen={picked.size > 0} show={show} onClose={() => setExporting(false)} />}</>;
}

function One({ s, reads, close, previous, next, onMove }: { s: Sent; reads: boolean; close(): void; previous?: string | undefined; next?: string | undefined; onMove(to: State, said: string): void }) {
  const [note, setNote] = useState(s.note ?? ''), name = s.name ?? (partial ? 'Name not shown' : 'No name'), handled = s.state === 'handled';
  return <Pane title={name} under={s.from ?? (partial ? 'An owner decides who can see who sent it' : 'This form doesn’t ask for an address')} {...{ previous, next }} onClose={close} state={<Status tone={STATES[s.state].tone}>{STATES[s.state].label}</Status>}
    actions={!reads && <>{s.from && <a className="wb-button" href={`mailto:${encodeURIComponent(s.from)}`}>Reply by email</a>}<button type="button" className="wb-button" data-main="" onClick={() => onMove(handled ? 'open' : 'handled', handled ? `${name} is open again.` : `${name} is handled.`)}><Words of={['Mark handled', 'Open it again']} show={handled ? 1 : 0} /></button>
      <More label={`the submission from ${name}`} items={[{ label: 'Leave it open', onSelect: () => onMove('open', `${name} is open.`), disabled: s.state === 'open' }, { label: 'Move to spam', onSelect: () => onMove('spam', `${name} was moved to spam.`) }, { label: 'Delete for good (not available yet)', disabled: true, onSelect: () => {} }]} /></>}>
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
  return <><PluginHead title="Settings" state={state} /><div className="wb-body"><div className="wb-column">
    <Card title="Each form" detail="Open one to close it, or to give it settings of its own."><Several of={list} what="forms" first={6}>{some => some.map(f =>
      <ThingRow key={f.id} href={to('forms', 'one', f.id, { settings: true })} name={f.name} detail={where(f)} differs={OWN[f.id] && `Differs in ${OWN[f.id]!.map(g => DOES[g]).join(', ').replace(/, ([^,]*)$/, ' and $1')}`} state={f.closed ? <Status tone="none">Closed</Status> : <Status tone="ok">Accepting</Status>} />)}</Several></Card>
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
  return <><PluginHead title="Settings" state={state} /><div className="wb-body"><div className="wb-column">
    <Card><SettingRow title="Takes submissions" detail="Closed, it says on the page that nothing can be sent now.">{ids => <Switch {...ids} words={['Closed', 'Accepting']} on={open} onTurn={on => { setOpen(on); saved(); }} />}</SettingRow>
      <ThingRow href={to('forms', 'one', f.id)} name="What was sent" detail={`${several(SENT.filter(s => s.form === f.id && s.state === 'new').length, 'is new', 'are new')}, ${several(SENT.filter(s => s.form === f.id && s.state === 'open').length, 'is open', 'are open')}`} /></Card>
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
  return <><PluginHead title="Settings" state="" /><div className="wb-body"><div className="wb-column">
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
      {ids => <select {...ids} value={mail[s]} onChange={e => { const how = e.currentTarget.value as Mail; if (how === 'send' && !ready) return setAsks(s); setMail(m => ({ ...m, [s]: how })); setState('Saved'); }}><option value="send">{ready ? 'Send with Resend' : 'Send with Resend…'}</option><option value="keep">Keep here, don’t send</option><option value="off">Off</option></select>}</StageRow>; })}</Card>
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
