import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ADDED, MadeUp, MOMENTS } from '../browser/first-launch-link.ts';
import type { State } from '../connected/first-launch/contract.ts';
import { Address, KeyStep, NotASite, Part, ServerStep } from '../connected/first-launch/git.tsx';
import { Check, Choose, Folder, Getting, Here, New, Where } from '../connected/first-launch/screens.tsx';
import type { Asking } from '../connected/first-launch/use-source.tsx';
import { folderFor, formIn, onlyOne, placeOf, shortOf, shut, STEPS, type Place } from '../connected/first-launch/where.ts';
import { SourceScreen } from '../connected/first-launch/source-screen.tsx';
import { Welcome } from '../connected/first-launch/welcome.tsx';

const at = (moment: string) => MOMENTS[moment]!, SCREENS = { choose: Choose, new: New, where: Where, folder: Folder, address: Address, server: ServerStep, key: KeyStep, part: Part, none: NotASite, getting: Getting, check: Check, here: Here };
const drawn = (moment: string, more: Partial<State> = {}) => {
  const state = { ...at(moment), ...more }, form = moment === 'new' ? 'new' : moment === 'address' ? 'git' : undefined, place = placeOf(state, form);
  const source: Asking = { state, lost: false, asked: null, busy: !!state.busy, trouble: state.trouble, ask: async () => null, read: async () => {}, mend() {}, held: null, wrong: undefined, drop() {} };
  assert.ok(place !== 'in');
  const Screen = SCREENS[place]; return renderToStaticMarkup(<Screen source={source} onBack={() => {}} />);
};
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const ALL = Object.keys(MOMENTS).filter(m => !['source', 'in'].includes(m));

test('what the server says is enough to know the screen, so a reload lands on the same one', () => {
  const is: { [moment: string]: Place } = { choose: 'choose', where: 'where', 'folder-gone': 'where', 'new-taken': 'new', 'address-wrong': 'address', server: 'server', 'other-server': 'server', key: 'key', 'key-made': 'key', 'key-refused': 'key', 'key-here': 'key', part: 'part', 'which-site': 'part', 'not-a-site': 'none', empty: 'none', getting: 'getting', check: 'check', 'check-newer': 'check', 'in-a-folder': 'here', here: 'here', example: 'here', in: 'in' };
  for (const [moment, place] of Object.entries(is)) assert.equal(placeOf(at(moment)), place, moment);
  assert.equal(placeOf(at('choose'), formIn('#/start/git')), 'address'); assert.equal(placeOf(at('choose'), formIn('#/start/new')), 'new'); assert.equal(formIn('#/pages'), undefined);
  assert.equal(placeOf(at('key'), 'new'), 'key', 'what was sent counts before the address of the page');
  assert.equal(placeOf({ ...at('key'), trouble: { code: 'ask-password', says: '' } }), 'key', 'a password is asked for over the step it is for');
  assert.equal(placeOf({ ...at('key'), trouble: undefined, repository: { ...at('key').repository!, unmet: true } } as State), 'address', 'nobody has said yes to its server, so nothing is known of a key'); assert.equal(placeOf({ ...at('here'), found: undefined, trouble: { code: 'too-large', says: '' } } as State), 'getting', 'there is no choice to make');
  for (const code of ['unavailable', 'too-long', 'busy'] as const) assert.equal(placeOf({ ...at('key'), trouble: { code, says: '' } }), 'address', `${code}: nothing says that it needs a key`);
  const { key: _, ...r } = at('key').repository!; assert.equal(placeOf({ ...at('key'), repository: { ...r, ssh: false }, trouble: { code: 'no-access', says: '' } }), 'address', 'no key helps an https address');
});

test('a branch is asked for only where there is a choice', () => {
  const { busy: _, ...idle } = at('getting'); assert.deepEqual(onlyOne(idle), { branch: 'main', folder: '' });
  for (const moment of ['part', 'which-site', 'getting', 'here', 'check', 'key', 'choose']) assert.equal(onlyOne(at(moment)), null, moment);
  assert.equal(onlyOne({ ...idle, trouble: { code: 'too-long', says: '' } }), null, 'nothing that failed is tried again by itself');
});

test('every step has one heading, one filled button at most, and a way back', () => {
  for (const moment of ALL) {
    const html = drawn(moment);
    assert.equal(html.match(/<h1/g)?.length, 1, moment); assert.equal(html.match(/data-main/g)?.length ?? 0, moment.startsWith('choose') ? 0 : 1, moment);
    assert.equal(/>Back</.test(html), !moment.startsWith('choose'), moment);
    // An installation of today speaks of itself in the words of its guides, and of a key by what it does.
    assert.doesNotMatch(words(html).replace(/ssh-ed25519|ED25519/g, ''), /bridge|ed25519|ssh key|oops|sorry/i, moment);
    // Every control that is described points at something that is there.
    for (const [, ids] of html.matchAll(/aria-describedby="([^"]+)"/g)) for (const id of ids!.split(' ')) assert.ok(html.includes(`id="${id}"`), `${moment}: ${id}`);
  }
});

test('a worker is where it is calm, and nowhere near a key, a server or something wrong', () => {
  const who = (moment: string) => { const html = drawn(moment), name = /crew\/(\w+)-day/.exec(html)?.[1]; return name && !/data-off/.test(/<img[^>]*wb-worker[^>]*>/.exec(html)![0]) ? name : undefined; };
  assert.deepEqual(Object.fromEntries(ALL.map(m => [m, who(m)]).filter(([, w]) => w)), { new: 'compositor', where: 'compositor', address: 'runner', part: 'runner', 'which-site': 'runner', getting: 'runner' });
});

test('trouble is said where it is, with what to do, and the field that it is about points at it', () => {
  for (const [moment, field] of [['new-taken', 'site'], ['address-wrong', 'address']] as const) {
    const html = drawn(moment), input = new RegExp(`<input[^>]*name="${field}"[^>]*>`).exec(html)![0]; assert.match(input, /aria-invalid="true"/);
    const [, ids] = /aria-describedby="([^"]*)"/.exec(input)!; assert.ok(ids!.split(' ').some(id => new RegExp(`id="${id}"[^>]*role="alert"`).test(html)), moment);
  }
  assert.match(words(drawn('key-refused')), /GitHub doesn’t know this key yet\. *Check that the whole line/);
  assert.match(words(drawn('check')), /2 things to put right first.*template\/pages\/visit\.tsx:14:9.*Left out of it.*pictures\/yard\.jpg.*Git LFS/);
});

test('both ways to a key say what they reach, and one that is here comes first only for its own server', () => {
  const both = words(drawn('key')); assert.match(both, /Add a key you have.*whatever that key reaches.*Make a new key.*one repository.*safer choice/); assert.doesNotMatch(both, /Use one that is here/);
  assert.match(drawn('key'), /checked="" value="add"/, 'the owner wanted the key they have first'); assert.match(drawn('key-here'), /checked="" value="use"/);
  assert.match(words(drawn('key-here')), /Use one that is here.*My key for github\.com.*Last used 20 Dec 2026/);
  assert.doesNotMatch(words(drawn('key', { keys: [{ ...ADDED, server: 'gitlab.com' }] })), /Use one that is here/);
  const made = drawn('key-made'); assert.match(made, /ssh-ed25519 AAAA/); assert.match(made, /href="https:\/\/github\.com\/ninefold\/yard\/settings\/keys"/); assert.match(words(made), /Leave “Allow write access” off/);
  assert.doesNotMatch(words(made), /Use one that is here/, 'one that was just made isn’t offered twice');
  for (const { then } of Object.values(STEPS)) assert.equal(then.length, 2, 'as tall for every host');
});

test('a way that this computer can’t do isn’t offered, and the example says what it is for', () => {
  assert.doesNotMatch(words(drawn('choose', { ways: ['folder', 'example'] })), /Git|Start a new/);
  assert.match(words(drawn('choose')), /2 sites in the projects folder/); assert.match(words(drawn('choose-nothing-here')), /There is none in it now/);
  assert.match(words(drawn('example')), /is for trying things out/);
});

test('a repository that isn’t a site is said so in one sentence, with the ways on, and never as a list of errors', () => {
  const said = words(drawn('not-a-site')); assert.match(said, /This isn’t a Wiblet site/); assert.match(said, /ninefold\/yard *, on the branch main *\. *It looks like a Next\.js project/); assert.match(said, /start a new site/i); assert.doesNotMatch(drawn('not-a-site'), /wb-faults/);
  assert.match(drawn('not-a-site'), /<select aria-label="Branch"/); assert.match(words(drawn('empty')), /There is nothing in this repository yet/); assert.doesNotMatch(drawn('empty'), /<select/);
  assert.match(words(drawn('check-newer')), /made with Wiblet 0\.4, and this is 0\.1/); assert.match(words(drawn('in-a-folder')), /Folder *sites\/yard/);
});

test('a stranger’s page is drawn in a frame that runs nothing and asks nobody', () => {
  assert.match(drawn('here'), /<iframe[^>]* sandbox=""/); assert.match(drawn('here'), /default-src &#x27;none&#x27;/);
  for (const page of ['<!DOCTYPE html><html><img src="https://x.example">', '<img src="https://x.example">', '  <!doctype html>\n<p>']) { const out = shut(page); assert.ok(out.indexOf('Content-Security-Policy') < (out.indexOf('<img') + 1 || out.length)); assert.equal(/^\s*<!doctype/i.test(out), /doctype/i.test(page)); }
});

test('no name in its style sheet means something else on another screen', async () => {
  const { readFileSync, readdirSync } = await import('node:fs'), dir = new URL('../connected/', import.meta.url), names = (file: string) => new Set(readFileSync(new URL(file, dir), 'utf8').match(/\.wb-[a-z0-9-]+/g));
  const mine = names('first-launch.css'), shared = new Set(['.wb-app', '.wb-button', '.wb-icon', '.wb-lockup', '.wb-said', '.wb-source', '.wb-worker']);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.css') && f !== 'first-launch.css')) for (const name of names(file)) assert.ok(!mine.has(name) || shared.has(name), `${name} is in ${file} too`);
});

test('names are read as people know them', () => {
  assert.equal(shortOf('git@github.com:ninefold/yard.git'), 'ninefold/yard'); assert.equal(shortOf('https://git.example/a/b/yard'), 'b/yard'); assert.equal(shortOf('yard'), 'yard');
  assert.equal(folderFor('  Ninefold Yard! '), 'ninefold-yard'); assert.equal(folderFor('Café Łódź'), 'cafe-odz'); assert.equal(folderFor('…'), 'site'); assert.equal(folderFor('1871 Lighthouse'), 'lighthouse'); assert.equal(folderFor(''), 'your-site');
});

test('the welcome asks for the code first, names the installation, and shows the press', () => {
  const html = renderToStaticMarkup(<Welcome command="wiblet claim" installation="7d41c0aa" onIn={() => {}} onClosed={() => {}} />);
  assert.match(words(html), /Welcome to Wiblet.*wiblet claim.*Code.*installation 7d41c0aa/); assert.match(html, /press-day\.svg" media="\(min-width:544px\)/); assert.match(html, /<img class="wb-press"[^>]*runner-day/); assert.doesNotMatch(html, /name="password"/);
});

test('the made-up link goes from nothing to a site as a server would', async () => {
  const link = new MadeUp(at('choose')), asks = [{ do: 'connect', address: 'git@github.com:ninefold/yard.git' }, { do: 'make-key', address: 'git@github.com:ninefold/yard.git', name: 'ninefold/yard' }, { do: 'use-key', address: 'git@github.com:ninefold/yard.git', id: 'k1' }, { do: 'fetch', address: 'git@github.com:ninefold/yard.git', branch: 'main', folder: '' }, { do: 'bring-in', mark: 'm1' }] as const, seen: Place[] = [];
  for (const ask of asks) seen.push(placeOf(await link.ask(ask)));
  assert.deepEqual(seen, ['key', 'key', 'getting', 'here', 'in']);
});

test('a folder with a wiblet.json isn’t called a site before it was checked, and a long list says that it is cut', () => {
  assert.match(words(drawn('which-site')), /more than one folder with a wiblet\.json.*checked next/); assert.doesNotMatch(words(drawn('which-site')), /first 100/);
  const r = at('which-site').repository!; assert.match(words(drawn('which-site', { repository: { ...r, folders: Array.from({ length: 100 }, (_, n) => `sites/${n}`) } })), /These are the first 100.*wiblet connect/);
});

test('Source says nothing about a site before the server has', () => {
  const html = words(renderToStaticMarkup(<SourceScreen link={new MadeUp(at('source'))} />)); assert.match(html, /Source.*Reading where this site comes from…/); assert.doesNotMatch(html, /Look for changes|None yet|Bring/);
});
