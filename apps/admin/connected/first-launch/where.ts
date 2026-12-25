import type { Fault, Found, Repository, State, Trouble } from './contract.ts';

/** Which screen of the first launch fits what the server says. Nothing here remembers a step, so a reload lands on the same one. */
export type Place = 'choose' | 'new' | 'where' | 'folder' | 'address' | 'server' | 'key' | 'part' | 'none' | 'getting' | 'check' | 'here' | 'in';
/** A form that nothing was sent from yet. The address of the page names it, so that a reload and the browser’s own Back work there too. */
export type Form = 'new' | 'git' | 'folder';
export const START = '#/start';
export const formIn = (hash: string): Form | undefined => (['new', 'git', 'folder'] as const).find(form => hash === `${START}/${form}`);

const ABOUT_ADDRESS: Trouble['code'][] = ['address', 'unreachable', 'inside', 'moved'];
/** Nothing is known of the repository yet, and no key would help. */
const NO_ANSWER: Trouble['code'][] = ['unavailable', 'too-long', 'too-large', 'busy'];
const ABOUT_KEY: Trouble['code'][] = ['needs-key', 'refused-key', 'no-access', 'bad-key', 'bad-passphrase', 'key-kind', 'lost-key'];

export function placeOf(given: State, form?: Form): Place {
  // Asking for a password is over the step that it is for.
  const { trouble, ...rest } = given, s: State = trouble && !['ask-password', 'password'].includes(trouble.code) ? given : rest;
  if (s.site) return 'in'; // Then it is over, and they are led to Home.
  if (s.found) return 'here';
  if (s.faults?.length) return 'check';
  if (s.busy === 'fetching' || s.busy === 'checking') return 'getting';
  switch (s.way ?? form) {
    case 'new': return s.folder ? 'where' : 'new';
    case 'folder': return 'folder';
    case 'git': return s.way ? gitPlace(s) : 'address';
    default: return 'choose';
  }
}
function gitPlace({ repository: r, trouble, busy }: State): Place {
  if (!r || (trouble && ABOUT_ADDRESS.includes(trouble.code))) return 'address';
  if (r.fingerprints?.length || trouble?.code === 'unknown-server' || trouble?.code === 'other-server') return 'server';
  // Over https there is no key to add. The address is what has to change.
  if (trouble && ABOUT_KEY.includes(trouble.code)) return r.ssh ? 'key' : 'address';
  // Nothing in it that could come in. That is no fault of theirs to mend here, so it isn’t a list of errors.
  if (trouble?.code === 'no-site') return 'none';
  if (r.branches) return choiceIn(r) ? 'part' : 'getting';
  if (trouble && NO_ANSWER.includes(trouble.code)) return 'address';
  return r.ssh && !r.unmet && !(busy && !r.key) ? 'key' : 'address';
}
/** Whether there is more than one thing that could be meant. */
export const choiceIn = (r: Repository) => (r.branches?.length ?? 0) > 1 || (r.folders?.length ?? 0) > 1;
/** What can be fetched without asking, because there is only one thing that it could be. */
export function onlyOne(s: State): { branch: string; folder?: string } | null {
  const r = s.repository;
  if (s.site || s.way !== 'git' || s.busy || s.trouble || s.found || s.faults?.length || !r?.branches?.length || choiceIn(r) || placeOf(s) !== 'getting') return null;
  return { branch: r.branches[0]!, ...(r.folders?.length ? { folder: r.folders[0]! } : {}) };
}

/** What the folder of a new site will be called, by the rule of `asId` in the server’s site-id.ts. The server decides, and says it in `folder.path`. */
export const folderFor = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 50).replace(/-+$/, '') || (name.trim() ? 'site' : 'your-site');

/** As ssh-keygen and the hosts’ own pages print one. */
export const print = (sha256: string) => `SHA256:${sha256}`;
/** The part of an address that someone knows a repository by, such as `ninefold/yard`. */
export const shortOf = (address: string) => /[:/]([^:/]+\/[^/]+?)(?:\.git)?\/?$/.exec(address)?.[1] ?? address;

/** How a public half gets into a repository, in the words that each host has on its own pages. */
export const STEPS: { [host in Repository['host']]: { where: string; then: string[] } } = {
  github: { where: 'Deploy keys', then: ['Press “Add deploy key”, paste the line and give it a name.', 'Leave “Allow write access” off, then press “Add key”.'] },
  gitlab: { where: 'Settings, Repository, Deploy keys', then: ['Press “Add new key”, paste the line and give it a name.', 'Leave “Grant write permissions” off, then press “Add key”.'] },
  bitbucket: { where: 'Repository settings, Access keys', then: ['Press “Add key”, paste the line and give it a name.', 'These can only read, so there is nothing to turn off.'] },
  codeberg: { where: 'Settings, Deploy keys', then: ['Press “Add deploy key”, paste the line and give it a name.', 'Leave “Enable write access” off, then press “Add deploy key”.'] },
  other: { where: 'the repository’s deploy keys', then: ['Paste the line there, for reading only.', 'If you can’t, send it to whoever looks after that server.'] },
};
export const HOSTS: { [host in Repository['host']]: string } = { github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket', codeberg: 'Codeberg', other: 'the server' };

const WHY: { [why in Found['left'][number]['why']]: string } = { link: 'a link to another file', submodule: 'another repository inside it', lfs: 'kept in Git LFS', large: 'over 5 MB', name: 'a name that Wiblet can’t use' };
export const leftSays = (l: Found['left'][number]) => WHY[l.why];
export const placeIn = (f: Fault) => [f.file, f.line, f.line && f.column].filter(Boolean).join(':');
export const howMany = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';img-src data: blob:;font-src data:">`;
/** A stranger’s page for a frame with an empty `sandbox`. That stops its scripts. This stops it from asking anyone for anything, which would tell them that someone looks. */
export const shut = (html: string) => html.replace(/^\s*(?:<!doctype[^>]*>)?/i, start => start + POLICY);
