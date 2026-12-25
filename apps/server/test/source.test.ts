import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Stop } from '../src/installation.ts';
import { commitAt, sourceOf, UPSTREAM } from '../src/source.ts';

const work = mkdtempSync(join(tmpdir(), 'wiblet-source-'));
after(() => { rmSync(work, { recursive: true, force: true }); });
const git = (at: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Jo Example', '-c', 'user.email=jo@example.test', '-c', 'commit.gpgsign=false', '-C', at, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
/** A checkout with one commit, and a remote that has it if `remote` is given. */
function checkout(name: string, remote?: string): string {
  const at = join(work, name);
  mkdirSync(at); git(at, 'init', '-q'); writeFileSync(join(at, 'wiblet.ts'), 'one\n'); git(at, 'add', '-A'); git(at, 'commit', '-qm', 'One');
  if (remote) { git(at, 'remote', 'add', 'origin', remote); git(at, 'update-ref', 'refs/remotes/origin/main', 'HEAD'); }
  return at;
}
const none = () => null;

test('an address that whoever runs it gave is the one people get, and nothing is asked of Git', () => {
  const asked = () => { throw new Error('asked'); };
  assert.deepEqual(sourceOf('https://code.example.test/our-wiblet/tree/v7', asked), { is: 'given', address: 'https://code.example.test/our-wiblet/tree/v7' });
  assert.equal(sourceOf('http://git.example.test:3000/a?b=c&d#e', asked).address, 'http://git.example.test:3000/a?b=c&d#e');
  assert.equal(sourceOf('https://example.test/"><script>', asked).address, 'https://example.test/%22%3E%3Cscript%3E');
});

test('what isn’t a web address stops the start, and isn’t repeated in what it says', () => {
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', ' https://example.test/', 'https://example.test/ a', 'java\nscript:alert(1)', 'https://exa\tmple.test/', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://example.test/', '//example.test/', 'example.test/code',
    'https://', 'https:example.test', 'https://jo:secret@example.test/', 'https://token@example.test/', `https://example.test/${'a'.repeat(2000)}`, ' ', 'https://example.test/\u202e'])
    assert.throws(() => sourceOf(bad, none), (e: Error) => e instanceof Stop && /^WIBLET_SOURCE /.test(e.message) && !e.message.includes('secret') && !e.message.includes('token'), JSON.stringify(bad));
});

test('without one it is this repository, at the version that runs if that is known', () => {
  const commit = 'a'.repeat(40);
  for (const left of [undefined, '']) {
    assert.deepEqual(sourceOf(left, () => commit), { is: 'version', address: `${UPSTREAM}/tree/${commit}`, version: 'aaaaaaa' });
    assert.deepEqual(sourceOf(left, none), { is: 'unknown', address: UPSTREAM });
  }
});

test('a version is known only for an unchanged checkout of a commit that this repository has', () => {
  for (const [name, remote] of [['https', UPSTREAM], ['dot-git', `${UPSTREAM}.git`], ['ssh', 'git@github.com:wibletworks/wiblet.git'], ['ssh-url', 'ssh://git@github.com/wibletworks/wiblet.git'], ['signed-in', 'https://x-access-token:abc@github.com/wibletworks/wiblet']] as const) {
    const at = checkout(name, remote);
    assert.equal(commitAt(at), git(at, 'rev-parse', 'HEAD'), name);
  }
  assert.equal(commitAt(checkout('fork', 'https://github.com/someone/wiblet')), null, 'another repository');
  assert.equal(commitAt(checkout('alike', 'https://github.com.example.test/wibletworks/wiblet')), null, 'a name that only looks like it');
  assert.equal(commitAt(checkout('alone')), null, 'no remote');

  const edited = checkout('edited', UPSTREAM); writeFileSync(join(edited, 'wiblet.ts'), 'two\n');
  assert.equal(commitAt(edited), null, 'a changed file');
  const added = checkout('added', UPSTREAM); writeFileSync(join(added, 'more.ts'), 'more\n');
  assert.equal(commitAt(added), null, 'a new file');
  const ahead = checkout('ahead', UPSTREAM); writeFileSync(join(ahead, 'wiblet.ts'), 'two\n'); git(ahead, 'commit', '-qam', 'Two');
  assert.equal(commitAt(ahead), null, 'a commit that is only here');
});

test('what Git was told not to mention still counts as changed', () => {
  for (const flag of ['--skip-worktree', '--assume-unchanged']) {
    const at = checkout(`hidden${flag}`, UPSTREAM); git(at, 'update-index', flag, 'wiblet.ts'); writeFileSync(join(at, 'wiblet.ts'), 'two\n');
    assert.equal(commitAt(at), null, flag);
  }
  const quiet = checkout('quiet', UPSTREAM); git(quiet, 'config', 'status.showUntrackedFiles', 'no'); writeFileSync(join(quiet, 'more.ts'), 'more\n');
  assert.equal(commitAt(quiet), null, 'a new file, with those left out of the status');
  const excluded = checkout('excluded', UPSTREAM); writeFileSync(join(excluded, '.git/info/exclude'), 'more.ts\n'); writeFileSync(join(excluded, 'more.ts'), 'more\n');
  assert.equal(commitAt(excluded), null, 'a new file that only this checkout ignores');
  const replaced = checkout('replaced', UPSTREAM), first = git(replaced, 'rev-parse', 'HEAD');
  writeFileSync(join(replaced, 'wiblet.ts'), 'two\n'); git(replaced, 'commit', '-qam', 'Two'); const second = git(replaced, 'rev-parse', 'HEAD');
  git(replaced, 'reset', '-q', '--hard', first); git(replaced, 'replace', first, second); git(replaced, 'reset', '-q', '--hard', first);
  assert.equal(commitAt(replaced), null, 'other content under the same name');
  // What the repository itself says to ignore is no part of Wiblet, such as someone’s own site.
  const own = checkout('own', UPSTREAM); writeFileSync(join(own, '.gitignore'), 'mine/\n'); git(own, 'add', '-A'); git(own, 'commit', '-qm', 'Ignore'); git(own, 'update-ref', 'refs/remotes/origin/main', 'HEAD'); mkdirSync(join(own, 'mine')); writeFileSync(join(own, 'mine/site.ts'), 'mine\n');
  assert.equal(commitAt(own), git(own, 'rev-parse', 'HEAD'));
});

test('a remote counts only if nothing in it can come from elsewhere', () => {
  const two = checkout('two', 'https://github.com/someone/wiblet'); git(two, 'remote', 'set-url', '--add', 'origin', UPSTREAM);
  assert.equal(commitAt(two), null, 'the second address is only pushed to');
  const elsewhere = checkout('elsewhere', UPSTREAM); git(elsewhere, 'config', 'url.https://code.example.test/.insteadOf', 'https://github.com/');
  assert.equal(commitAt(elsewhere), null, 'Git is told to fetch it somewhere else');
  // Pushing somewhere else moves the same names on as fetching does.
  const pushed = checkout('pushed', UPSTREAM); git(pushed, 'remote', 'set-url', '--push', 'origin', 'https://github.com/someone/wiblet');
  assert.equal(commitAt(pushed), null, 'its work goes to a fork');
  const instead = checkout('instead', UPSTREAM); git(instead, 'config', 'url.https://code.example.test/.pushInsteadOf', 'https://github.com/');
  assert.equal(commitAt(instead), null, 'the same, by a rule');
  const also = checkout('also', UPSTREAM); git(also, 'remote', 'set-url', '--add', 'origin', 'https://github.com/someone/wiblet');
  assert.equal(commitAt(also), null, 'it goes to both');
  const branch = checkout('branch', UPSTREAM); git(branch, 'update-ref', 'refs/remotes/origin/theirs', 'HEAD'); git(branch, 'update-ref', '-d', 'refs/remotes/origin/main');
  assert.equal(commitAt(branch), null, 'only on a branch, which can be left from another remote');
});

test('a copy without Git is not taken for the repository around it', () => {
  const around = checkout('around', UPSTREAM), inside = join(around, 'copy');
  mkdirSync(inside);
  assert.equal(commitAt(inside), null);
  const bare = mkdtempSync(join(work, 'bare-'));
  assert.equal(commitAt(bare), null, 'no repository at all');
  assert.equal(commitAt(join(work, 'nowhere')), null);
});
