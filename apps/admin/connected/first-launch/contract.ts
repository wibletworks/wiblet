// What the server says of where an installation’s site comes from, and what an owner can ask of it.
// Every answer is the whole state, so a screen never has to put two of them together. docs/architecture/22a-first-launch.md

/** One of the ways to a first site. */
export type Way = 'new' | 'git' | 'folder' | 'example';

/** Said by the server in words that a command prints as well. `code` is for a screen that has more to offer than the words. */
export interface Trouble {
  code: 'address' | 'unreachable' | 'inside' | 'moved' | 'unknown-server' | 'other-server' | 'needs-key' | 'refused-key' | 'no-access' | 'no-branch' | 'no-folder' | 'no-site' | 'too-large' | 'too-long' | 'busy'
    | 'bad-key' | 'bad-passphrase' | 'key-kind' | 'lost-key' | 'name' | 'taken' | 'cannot-write' | 'broken' | 'changed' | 'closed' | 'password' | 'ask-password' | 'unavailable' | 'unsure';
  says: string;
  /** What to do about it. */
  fix?: string;
}
/** What is wrong in a project, or worth a look, as `wiblet check` says it. */
export interface Fault { file: string; line?: number; column?: number; source?: string; says: string; fix: string }

export interface Key {
  id: string; name: string;
  /** Where it can be used, as `host` or `host:port`. */
  server: string;
  /** The public half on one line, to copy. */
  public: string; fingerprint: string;
  made: boolean;
  added: string; lastUsed?: string;
  /** The site comes in with this one. It can’t be removed until another is used, or none. */
  used: boolean;
  /** Its secret is gone, as when only the database was put back. */
  lost?: true;
}
export interface Server { server: string; fingerprints: { kind: string; sha256: string }[]; since: string; by: string }

export interface Repository {
  /** As someone would copy it, without a name or password: `git@github.com:ninefold/yard.git`. */
  address: string;
  /** `github`, `gitlab`, `bitbucket` and `codeberg` have steps of their own. */
  host: 'github' | 'gitlab' | 'bitbucket' | 'codeberg' | 'other';
  server: string;
  /** Where its deploy keys are, where that is known. */
  keysAt?: string;
  ssh: boolean;
  /** One of `keys`. */
  key?: string;
  /** Set once it could be read. The first is the one that the server names. */
  branches?: string[]; branch?: string;
  /** Folders with a `wiblet.json`, once they were looked for, 100 at the most. '' is the top. Whether there is a site in one that fits this Wiblet is only known once it was checked. */
  folders?: string[]; folder?: string;
  /** Nobody has said yes to its server yet. */
  unmet?: true;
  /** What such a server showed, to compare. */
  fingerprints?: { kind: string; sha256: string }[];
}

/** What is about to come in, looked at whole. */
export interface Found {
  /** Goes back with `bring-in`, so that what comes in is what was shown. */
  mark: string;
  name: string;
  commit?: { id: string; at: string };
  /** Addresses of its pages, as visitors would have them. */
  pages: string[];
  /** Some of them are drawn with the project’s example entries, which stay in its folder. */
  examples?: true;
  /** The first page, drawn. It is a stranger’s HTML: only for a frame with an empty `sandbox`. */
  first: string;
  /** What a repository has and a site can’t use. */
  left: { name: string; why: 'link' | 'submodule' | 'lfs' | 'large' | 'name' }[];
  worth: Fault[];
  /** One sentence on the Wiblet version that it was made for, if that matters. */
  version?: string;
  /** For a site that is here already: what `wiblet update` would do, in its words. Empty if nothing changed. */
  plan?: string;
}

export interface State {
  /** Null until there is a site. From then on the first launch is over. */
  site: { name: string } | null;
  /** What this computer can do. A way that it can’t isn’t offered. */
  ways: Way[];
  /** Sites in `projects/`, for `folder`. */
  projects: { folder: string; name: string }[];
  /** What was chosen. It is kept on the server, so closing the browser loses nothing. */
  way?: Way;
  /** For `new` and `folder`: the folder, as it is on this computer, and whether it is still there. */
  folder?: { path: string; made: boolean };
  repository?: Repository;
  /** With a site here: where it came from until someone named another repository, branch or folder. It is kept until something came in from there, or what is there turned out to be the same. */
  before?: string;
  /** Null when it was looked for and has faults, which `faults` lists. */
  found?: Found;
  faults?: Fault[];
  /** Beside `faults`: what a repository has and a site can’t use, because that is often why a file is missing. */
  left?: Found['left'];
  /** Beside `faults` too: made for a newer Wiblet is often why something in it isn’t known here. */
  version?: string;
  keys: Key[];
  servers: Server[];
  trouble?: Trouble;
  /** Something slow is under way: ask again in a second. */
  busy?: 'reading' | 'fetching' | 'checking' | 'bringing-in' | 'making';
}

export type Ask =
  | { do: 'back' }                                        // To the four ways. Nothing that was made is taken away. With a site here: to `before`.
  | { do: 'new'; name: string }
  | { do: 'folder'; folder: string }
  | { do: 'example' }
  | { do: 'connect'; address: string }                    // Reads its branches.
  | { do: 'trust'; server: string; fingerprints: string[] }
  | { do: 'forget'; server: string }
  // These three, and `fetch`, say which repository was on the screen. If another one was chosen in the meantime, nothing is done.
  | { do: 'make-key'; address: string; name: string }
  | { do: 'add-key'; address: string; name: string; key: string; passphrase: string }
  | { do: 'use-key'; address: string; id: string }        // Tries it at once.
  | { do: 'remove-key'; id: string }
  | { do: 'fetch'; address: string; branch: string; folder?: string } // Then checks and draws it.
  | { do: 'look' }                                        // The same again.
  | { do: 'bring-in'; mark: string }
  | { do: 'password'; password: string };                 // After `ask-password`. Then the same ask again.

/** What the screens need of the server. The pictures and tests give one of their own. */
export interface SourceLink { read(): Promise<State>; ask(what: Ask): Promise<State> }
