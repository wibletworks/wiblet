import type { Unread } from '../git/address.ts';
import type { Problem } from '../git/fetch.ts';
import type { KeyProblem } from '../git/keys.ts';
import type { Trouble } from './state.ts';

// Each thing that can go wrong, in words for a screen and a terminal alike. What a server or Git said is never in them.

/** A folder’s name is someone else’s, and can be a page long. */
export const short = (name: string) => name.length > 80 ? `${name.slice(0, 80)}…` : name;
type Said = Omit<Trouble, 'code'> & { code?: Trouble['code'] };
const say = (code: Trouble['code'], says: string, fix?: string): Trouble => ({ code, says, ...(fix ? { fix } : {}) });

export const addressTrouble = (why: Unread): Trouble => say('address', ...(({
  password: ['There is a name or a password in that address.', 'Leave out what stands before the @. For a private repository use the address that starts with git@, and a key.'],
  kind: ['Only addresses that start with https://, git@ or ssh:// can be used.', 'Copy one of those from the repository’s own page.'],
  form: ['That isn’t the address of a repository.', 'Copy it from the repository’s own page, such as git@github.com:you/your-site.git.'],
} as { [why in Unread]: [string, string] })[why]));

/** `of` is the server, `ssh` how it was asked, `keyed` whether with a key. */
export function fetchTrouble(problem: Problem, { of, ssh, keyed, folder, which, node, here }: { of: string; ssh: boolean; keyed: boolean; folder?: string; which?: string | undefined; /** Wiblet runs with Node. */ node?: boolean; /** There is a site already, so nothing on the screen chooses another branch or folder. */ here?: boolean }): Trouble {
  switch (problem) {
    case 'address': return addressTrouble('form');
    case 'unreachable': return say('unreachable', `${of} doesn’t answer.`, 'Check the address, and that this computer is online. Then try again.');
    case 'certificate': return say('unreachable', `${of} can’t show that it is who it says.`, 'Its certificate isn’t one that this computer trusts. Whoever runs Wiblet can name one in WIBLET_GIT_CA.');
    case 'inside': return say('inside', `${of} is inside the network that Wiblet runs in, so it isn’t asked.`, node ? `If it is yours, stop Wiblet and start it with WIBLET_GIT_NEARBY=${of} before the command.` : `If it is yours, add WIBLET_GIT_NEARBY=${of} to the file .env in Wiblet’s folder, and run docker compose up -d there.`);
    case 'moved': return say('moved', `${of} says that this repository is somewhere else now.`, 'Copy the address again, from the repository’s own page.');
    case 'unknown-server': return say('unknown-server', `Wiblet hasn’t met ${of} before.`, 'Compare its fingerprints with what the people who run it give out.');
    case 'other-server': return say('other-server', `${of} isn’t the server you said yes to, or it has new keys.`, 'Nothing was sent to it. Ask the people who run it. If its keys are new, forget it, and look again.');
    case 'locked': return ssh ? say('needs-key', 'This repository is private, or isn’t there.', 'Add a key that may read it.') : say('no-access', 'This repository is private, or isn’t there.', 'If it is private, use the address that starts with git@ or ssh://, and a key.');
    case 'refused-key': return say('refused-key', `${of} doesn’t take this key.`, 'Check that its public half is there, and whole. A new key can take a moment.');
    case 'no-access': return say('no-access', keyed ? `${of} knows this key, but not for this repository. Or there is none at that address.` : 'There is no repository at that address.', keyed ? 'Add the key to this repository too, or use another.' : 'Check the address.');
    case 'no-branch': return say('no-branch', 'That branch isn’t there.', here ? MOVED : 'Choose another. A repository that nothing was pushed to yet has none.');
    case 'no-folder': return say('no-folder', folder ? `There is no site in the folder ${short(folder)} any more.` : 'There is no site at the top of this repository any more.', here ? MOVED : 'Look at the repository again.');
    case 'no-site': return say('no-site', 'This isn’t a Wiblet site.', which === 'HTML' ? 'It looks like a site of plain HTML files, and there is no wiblet.json in it.' : which ? `It looks like a ${which} project, which Wiblet can’t run. There is no wiblet.json in it.` : 'There is no wiblet.json in it, the file that every Wiblet site has.');
    case 'empty': return say('no-site', 'There is nothing in this repository yet.', 'Push your site to it first.');
    case 'old-git': return say('unavailable', 'The Git on this computer is too old to be used safely.', 'Wiblet needs 2.37 or newer for addresses that start with https://.');
    case 'too-large': return say('too-large', 'This repository is too large.', 'A site can have 2,000 files and 40 MB. Put it in a repository of its own, without what its pages don’t need.');
    case 'too-long': return say('too-long', `It took longer than two minutes, so it was stopped.`, 'Try again. If it stays so, the repository may be too large.');
    case 'busy': return BUSY;
    default: return say('unavailable', `It couldn’t be read from ${of}.`, 'Try again.');
  }
}
const MOVED = 'If it has another name now, run wiblet connect in a terminal with the address, the branch and the folder.';
export function keyTrouble(problem: KeyProblem): Trouble {
  switch (problem) {
    case 'bad-key': return say('bad-key', 'That isn’t a whole private key.', 'Paste all of it, from the line with BEGIN to the line with END. Only one key.');
    case 'bad-passphrase': return say('bad-passphrase', 'That passphrase doesn’t open the key.', 'Check it, and that the key is whole.');
    case 'putty': return say('key-kind', 'That is a key in PuTTY’s own form.', 'In PuTTYgen, open it and choose Conversions, Export OpenSSH key. Then add that file.');
    case 'public-half': return say('bad-key', 'That is the public half of a key.', 'Add the private half. Its file has the same name without .pub.');
    case 'key-kind': return say('key-kind', 'Wiblet can’t use a key of this kind.', 'Use an Ed25519, ECDSA or RSA key that needs no device, or make a new one here.');
    case 'lost-key': return say('lost-key', 'This key can’t be opened any more, because its secret isn’t here.', 'Add it again, or make a new one.');
    case 'busy': return BUSY;
    default: return say('unavailable', 'The key couldn’t be used.', 'Try again.');
  }
}
export const BUSY = say('busy', 'Something else is being done for this site right now.', 'Wait a moment, and try again.');
export const ASK_PASSWORD = say('ask-password', 'This needs your password once more.');
export const others = {
  password: say('password', 'That isn’t your password.'), passphrase: say('bad-passphrase', 'This key has a passphrase.', 'Type it too.'), wait: say('password', 'That was wrong too often.', 'Wait five minutes.'),
  name: say('name', 'Give it a name, on one line of up to 100 characters.'),
  absent: (what: 'fetch' | 'keys' | 'make') => say('unavailable', what === 'make' ? 'The part of Wiblet that makes folders doesn’t answer.' : 'The part of Wiblet that reads repositories doesn’t answer.', 'Start Wiblet again. If it stays so, look at its log.'),
  used: say('taken', 'The site comes in with this key.', 'Use another for it first. Then remove this one.'),
  changed: say('changed', 'It has changed since you looked, so nothing was brought in.', 'Look at what is new, then bring it in.'),
  unsure: say('unsure', 'The database stopped answering, so Wiblet can’t tell whether it came in.', 'Bring it in again, or look for changes. Nothing comes in twice.'),
  closed: say('closed', 'This Wiblet has a site already, and keeps it.'),
  prints: say('changed', 'The server showed something else in the meantime.', 'Compare again.'),
  gone: say('changed', 'That isn’t there any more.', 'Look again.'),
  another: say('changed', 'Another repository was chosen in the meantime, so nothing was done.', 'Look at which one it is now.'),
  /** One of the four whose keys Wiblet has with it. Nobody agreed to it, so there is nothing to forget. */
  imposter: (server: string) => say('unreachable', `What answers there isn’t ${server}, or it has new keys.`, 'Nothing was sent to it. Try from another network. If it stays so, look whether there is a newer Wiblet, which would know new keys.'),
  agreed: (server: string) => say('changed', `Someone agreed to ${server} already.`, 'If its keys are new, forget it first.'),
  heavy: say('too-large', 'Checking this site took too much time or memory, so it was stopped.', 'Look for very large files in it, or for many of them.'),
  taken: (folder: string, ours: boolean) => say('taken', `There is a folder called ${folder} already.`, ours ? 'Choose another name.' : 'Choose another name, or go back and use that folder.'),
  shut: say('cannot-write', 'Wiblet can’t write in the projects folder.', 'Let whoever starts Wiblet write there. The setup guide says how.'),
  late: (folder: string) => say('closed', `Someone brought in a site meanwhile. ${folder} is there, and Wiblet doesn’t use it.`),
  unmade: say('unavailable', 'The folder couldn’t be made.', 'Wiblet needs Git 2.28 or newer for it, and room on the disk.'),
  broken: (says: string) => say('broken', says),
} satisfies { [name: string]: Said | Trouble | ((said: never, more: never) => Trouble) };
