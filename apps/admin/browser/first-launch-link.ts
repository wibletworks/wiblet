import type { Line } from '../connected/release-connection.ts';
import type { Ask, Key, SourceLink, State, Trouble } from '../connected/first-launch/contract.ts';

/** TRANSPORT DOUBLE. A made-up link for the first launch, and the moments it is looked at in. Everything is invented: no server, key or repository of this kind exists. */
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ninefold Yard</title><style>*{box-sizing:border-box}body{margin:0;background:#f3f0ea;color:#22201c;font:20px/1.55 Georgia,serif}header{display:flex;justify-content:space-between;padding:36px 72px;font:600 20px/1 Helvetica,Arial,sans-serif}nav{display:flex;gap:36px;font-weight:400}.big{display:grid;grid-template-columns:1.1fr 1fr;gap:64px;padding:48px 72px 72px;align-items:center}h1{font:400 92px/1 Georgia,serif;letter-spacing:-.03em;margin:0 0 28px}p{margin:0;max-width:26em}.art{height:460px;background:linear-gradient(160deg,#c96f4a 0 34%,#2f4a46 34% 62%,#e2b95b 62%);border-radius:4px}ul{display:grid;grid-template-columns:repeat(3,1fr);gap:40px;list-style:none;margin:0;padding:40px 72px;border-top:2px solid #22201c}b{display:block;font:600 22px/1.3 Helvetica,Arial,sans-serif}</style></head><body><header><span>Ninefold Yard</span><nav><span>Studios</span><span>What’s on</span><span>Visit</span></nav></header><section class="big"><div><h1>Nine workshops round one yard.</h1><p>Potters, printers and a bicycle maker, in an old tram depot. Open to visitors from Thursday to Sunday.</p></div><div class="art"></div></section><ul><li><b>Open studios</b>First Saturday of the month</li><li><b>Kiln day</b>14 March, from ten</li><li><b>Rent a bench</b>By the day or the month</li></ul></body></html>`;
const PRINT = 'Nn1fold0Yard2Example3Only4Not5A6Real7Key8abcdefg', at = '2026-12-24T18:02:00Z';
const PUBLIC = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEinventedForPicturesOnly0123456789abcdefghijk wiblet ninefold/yard';

export const MADE: Key = { id: 'k1', name: 'ninefold/yard', server: 'github.com', public: PUBLIC, fingerprint: PRINT, made: true, added: at, used: false };
export const ADDED: Key = { id: 'k2', name: 'My key for github.com', server: 'github.com', public: PUBLIC.replace('wiblet ninefold/yard', 'jo@example.test'), fingerprint: PRINT.replace('Nn1', 'Jo2'), made: false, added: '2026-11-02T09:00:00Z', lastUsed: '2026-12-20T09:00:00Z', used: false };
const none: State = { site: null, ways: ['new', 'git', 'folder', 'example'], projects: [{ folder: 'ninefold-yard', name: 'Ninefold Yard' }, { folder: 'alder-street-rooms', name: 'Alder Street Rooms' }], keys: [], servers: [] };
const repository = { address: 'git@github.com:ninefold/yard.git', host: 'github' as const, server: 'github.com', keysAt: 'https://github.com/ninefold/yard/settings/keys', ssh: true };
const git: State = { ...none, way: 'git', repository };
const found = { mark: 'm1', name: 'Ninefold Yard', commit: { id: '4f1c2ab9d0e3', at }, pages: ['/', '/studios', '/studios/kiln-room', '/whats-on', '/visit', '/visit/getting-here', '/rent-a-bench'], first: page, left: [], worth: [] };
const read = { ...repository, key: 'k1', branches: ['main'], branch: 'main', folders: [''], folder: '' }, used = { ...MADE, used: true, lastUsed: at };
const trouble = (code: Trouble['code'], says: string, fix?: string): Trouble => ({ code, says, ...(fix ? { fix } : {}) });
const path = '/home/you/wiblet/projects/ninefold-yard';

const PLAN = 'Pages      1 new: /kiln-day\nTemplates  Visit has a new version\nFields     Visit gets “Opening hours”\nKept       12 drafts, as they are';
export const MOMENTS = {
  choose: none,
  'choose-nothing-here': { ...none, projects: [] },
  new: none, 'new-taken': { ...none, way: 'new', trouble: trouble('taken', 'There is a folder called ninefold-yard already.', 'Choose another name, or go back and use that folder.') },
  where: { ...none, way: 'new', folder: { path, made: true } },
  'folder-gone': { ...none, way: 'new', folder: { path, made: false } },
  address: none, 'address-wrong': { ...none, way: 'git', repository: { ...repository, address: 'git@github.com:ninefold/yrad.git' }, trouble: trouble('unreachable', 'github.com didn’t answer.', 'Check that this computer is on the internet, then look again.') },
  server: { ...none, way: 'git', repository: { address: 'git@git.ninefold.example:site/yard.git', host: 'other', server: 'git.ninefold.example', ssh: true, fingerprints: [{ kind: 'ED25519', sha256: PRINT }, { kind: 'RSA', sha256: PRINT.replace('Nn1', 'Rs4') }] } },
  'other-server': { ...none, way: 'git', repository: { address: 'git@git.ninefold.example:site/yard.git', host: 'other', server: 'git.ninefold.example', ssh: true }, trouble: trouble('other-server', 'git.ninefold.example isn’t showing the key that was agreed to on 2 December.', 'Ask the people who run it if they changed it. If they did, forget it, and look again.') },
  key: { ...git, trouble: trouble('needs-key', 'It is private, or isn’t there.') },
  'key-made': { ...git, keys: [MADE], repository: { ...repository, key: 'k1' } },
  'key-refused': { ...git, keys: [MADE], repository: { ...repository, key: 'k1' }, trouble: trouble('refused-key', 'GitHub doesn’t know this key yet.', 'Check that the whole line is among the deploy keys of ninefold/yard, then try it again.') },
  'key-here': { ...git, keys: [ADDED], trouble: trouble('needs-key', 'It is private, or isn’t there.') },
  part: { ...git, keys: [used], repository: { ...read, branches: ['main', 'winter-programme', 'redesign'], branch: 'main' } },
  'which-site': { ...git, keys: [used], repository: { ...read, folders: ['sites/yard', 'sites/shop'], folder: 'sites/yard' }, trouble: undefined },
  'not-a-site': { ...git, keys: [used], repository: { ...read, branches: ['main', 'redesign'] }, trouble: trouble('no-site', 'This isn’t a Wiblet site.', 'It looks like a Next.js project, which Wiblet can’t run.') },
  empty: { ...git, keys: [used], repository: { ...read, branches: undefined, branch: undefined }, trouble: trouble('no-site', 'There is nothing in this repository yet.', 'Push your site to it first.') },
  'in-a-folder': { ...git, keys: [used], repository: { ...read, folder: 'sites/yard', folders: ['sites/yard'] }, found },
  'check-newer': { ...git, keys: [used], repository: read, version: 'This project was made with Wiblet 0.4, and this is 0.1, which is older. If something in it isn’t known here, bring Wiblet up to date first.', faults: [{ file: 'wiblet.json', line: 9, source: '  "seasons": [', says: 'The manifest can’t have “seasons”.', fix: 'Remove it, or use the Wiblet that this site was made with.' }] },
  getting: { ...git, keys: [used], repository: read, busy: 'fetching' },
  check: { ...git, keys: [used], repository: read, faults: [
    { file: 'template/pages/visit.tsx', line: 14, column: 9, source: '  <Text field="opening-hours" />', says: 'This page asks for a field that the site doesn’t have.', fix: 'Add opening-hours to the fields of Visit, or correct its name here.' },
    { file: 'wiblet.json', line: 22, source: '    "cover": "pictures/yard.jpg"', says: 'pictures/yard.jpg isn’t in the site.', fix: 'It is kept in Git LFS, which Wiblet can’t read. Put the picture itself in the repository.' }], left: [{ name: 'pictures/yard.jpg', why: 'lfs' }, { name: 'vendor/fonts', why: 'submodule' }] },
  here: { ...git, keys: [used], repository: read, found },
  'here-more': { ...git, keys: [used], repository: read, found: { ...found, examples: true, version: 'It was made for Wiblet 0.9, and this is 0.10. Nothing in it needs changing for that.', worth: [{ file: 'template/pages/visit.tsx', line: 31, says: 'A picture has no description.', fix: 'Say what it shows, for people who can’t see it.' }], left: [{ name: 'films/yard.mp4', why: 'large' }] } },
  example: { ...none, way: 'example', found: { ...found, examples: true, name: 'Alder Street Rooms', commit: undefined } },
  source: { ...none, site: { name: 'Ninefold Yard' }, way: 'git', repository: read, keys: [used, { ...ADDED, id: 'k3', name: 'Old laptop', lost: true }], servers: [{ server: 'git.ninefold.example', fingerprints: [{ kind: 'ED25519', sha256: PRINT }], since: '2026-12-02T10:00:00Z', by: 'Jo Example' }] },
  in: { ...none, site: { name: 'Ninefold Yard' }, repository: read, keys: [used] },
} as unknown as { [moment: string]: State };
/** The address that a form nothing was sent from yet has. */
export const FORMS: { [moment: string]: string } = { new: '#/start/new', address: '#/start/git' };

/** Goes on as a server would. `slow` is how long an answer takes. The page puts this on `window.wbLink`, so that a check can change what it says next. */
export class MadeUp implements SourceLink {
  state: State; slow = 0; asked: Ask[] = []; down = false; /** What the next ask answers, in place of what follows from it. */ next: State[] = [];
  /** Asks for the password before anything else. */ guarded = false;
  constructor(start: State) { this.state = structuredClone(start); }
  private async answer(): Promise<State> { const now = structuredClone(this.state); if (this.slow) await new Promise(ok => setTimeout(ok, this.slow)); if (this.down) throw new Error('no answer'); return now; }
  read() { return this.answer(); }
  ask(what: Ask) {
    this.asked.push(what); const s = this.state, { trouble: _, busy: __, ...calm } = s;
    if (this.next.length) this.state = this.next.shift()!;
    else if (what.do === 'password') { const right = what.password === 'synthetic words for jo'; if (right) this.guarded = false; this.state = right ? calm : { ...calm, trouble: trouble('password', 'That isn’t your password.') }; }
    else if (this.guarded && ['connect', 'make-key', 'add-key', 'trust', 'bring-in'].includes(what.do)) this.state = { ...calm, trouble: trouble('ask-password', 'Give your password again.') };
    else this.state = this.after(what, calm);
    return this.answer();
  }
  private after(what: Ask, s: State): State {
    switch (what.do) {
      case 'back': { const { way: _, found: __, faults: ___, folder: ____, ...rest } = s; return rest; }
      case 'new': return { ...s, way: 'new', folder: { path, made: true } };
      case 'folder': case 'example': return { ...s, way: what.do, found };
      case 'connect': return { ...s, way: 'git', repository: { ...repository, address: what.address }, trouble: trouble('needs-key', 'It is private, or isn’t there.') };
      case 'make-key': return { ...s, keys: [...s.keys, { ...MADE, name: what.name }], repository: { ...repository, key: 'k1' } };
      case 'add-key': return { ...s, keys: [...s.keys, { ...ADDED, name: what.name }], repository: { ...repository, key: 'k2', branches: ['main'], folders: [''] } };
      case 'use-key': return { ...s, repository: { ...repository, key: what.id, branches: ['main'], folders: [''] } };
      case 'remove-key': return { ...s, keys: s.keys.filter(k => k.id !== what.id) };
      case 'trust': { const { fingerprints: _, ...r } = s.repository!; return { ...s, repository: r, servers: [...s.servers, { server: what.server, fingerprints: [], since: at, by: 'Jo Example' }], trouble: trouble('needs-key', 'It is private, or isn’t there.') }; }
      case 'forget': return { ...s, servers: s.servers.filter(x => x.server !== what.server), ...(s.site || !s.repository ? {} : { repository: { ...s.repository, fingerprints: [{ kind: 'ED25519', sha256: PRINT }] } }) };
      case 'fetch': return { ...s, found };
      case 'look': return { ...s, found: s.site ? { ...found, mark: 'm2', plan: PLAN } : found };
      case 'bring-in': { const { found: was, ...rest } = s; return { ...rest, site: { name: was!.name } }; }
      default: return s;
    }
  }
}

const place = (id: string, label: string) => ({ id, label, url: `http://${id}.ninefold.example/`, may: ['prepare', 'approve', 'publish'], alone: true });
/** What publishing says beside it: where this person takes part, and how the drafts differ from what is served there. The page puts this on `window.wbLine`. */
export class MadeUpLine implements Line {
  places: object[] = [place('test', 'Test site')]; serving = 3; /** Entries that differ. An answer has what was true when it was asked for. */ differ: string[] = []; design = false; down = false; slow = 0; asked: string[] = [];
  stages() { this.places = [place('dev', 'Development'), place('test', 'Test site'), place('production', 'Production')].map(p => ({ ...p, private: p.id !== 'production' })); }
  async request(path: string, body: unknown): Promise<unknown> {
    const name = path.replace('/api/release/', ''); this.asked.push(name); const { serving, differ, design, places } = this; if (this.slow) await new Promise(ok => setTimeout(ok, this.slow)); if (this.down) throw new Error('no answer');
    if (name === 'destinations') return places;
    const destination = (places as { id: string }[]).find(p => p.id === (body as { destinationId: string }).destinationId);
    if (name !== 'compare' || !destination) throw new Error(`not asked for here: ${name}`);
    return { destination, serving: { releaseId: serving ? `t-${serving}` : '', generation: serving }, differences: differ.map(id => ({ recordId: id, recordTitle: id, fieldId: 'title' })), blockers: [], records: {}, ...(design ? { design: { live: 'd1', next: 'd2' } } : {}) };
  }
  keep() { return { load: () => null, store() {}, clear() {} }; }
  keptIn() { return []; }
}
