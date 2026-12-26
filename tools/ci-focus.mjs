import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cleanTree, cleanSource, inventory, run } from './ci-shards.mjs';

const adminPaths = [
  /^apps\/admin\/src\/(dates|selection|choice-lists|text-merge|field-note|status|in-turn|page-writing|pages|draft-session)\.ts$/,
  /^apps\/admin\/src\/ui\/(admin\.css|(DateField|FieldSheet|ImageValue|LongText|MediaValue|RecordEditor|Shell|brand|icons|parts)\.tsx)$/,
  /^apps\/admin\/connected\/(connected\.css|entries\.css|pages\.css|tour\.css|home\.tsx?|pages\.tsx|tour\/(at|help|practice|progress|published|steps|tour)\.tsx?)$/,
  /^apps\/admin\/test\/(dates|selection|choice-lists|text-merge|field-note|status|in-turn|page-writing|pages|draft-session|looks|icons|home|home-screen|tour)\.test\.tsx?$/,
];

export function plan(paths) {
  assert.ok(paths.length, 'Empty change set');
  const result = { admin: false, worth: false, full: false };
  for (const path of paths) {
    if (/^(README|CONTRIBUTING|docs\/[\w./-]+|(?:apps|internal|starter|projects|tools)\/[\w./-]+)\.md$/.test(path)) continue;
    if (adminPaths.some(pattern => pattern.test(path))) result.admin = true;
    else if (/^apps\/server\/(src\/worth|test\/worth\.test)\.ts$/.test(path)) result.worth = true;
    else result.full = true;
  }
  return result;
}

export function links(path, text) {
  const prose = text.replace(/```[^]*?```|`[^`\n]*`/g, '');
  return [...prose.matchAll(/\]\(([^\s)#?]+)(?:[?#][^)]*)?\)/g)]
    .map(m => m[1]).filter(url => !/^(?:\w+:|\/)/.test(url))
    .map(url => join(dirname(path), decodeURIComponent(url)));
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
function check(base) {
  assert.equal(process.versions.node.split('.')[0], '24');
  const ci = process.env.GITHUB_ACTIONS === 'true';
  const sha = git('rev-parse', 'HEAD');
  if (ci) {
    assert.equal(sha, process.env.GITHUB_SHA);
    assert.equal(git('rev-parse', 'HEAD^1'), base);
    assert.equal(git('rev-parse', 'HEAD^2'), process.env.PR_HEAD);
  }
  assert.match(base, /^[0-9a-f]{40}$/);
  git('merge-base', '--is-ancestor', base, sha);
  const tree = ci ? cleanSource(sha) : cleanTree(git('write-tree'));
  console.log({ base, sha, tree });
  git('diff', '--check', base, tree, '--');
  const paths = git('diff', '--no-renames', '--name-only', '-z', base, tree, '--').split('\0').filter(Boolean);
  const { admin, worth, full } = plan(paths);
  console.log({ changed: paths.length, admin, worth, full });
  for (const path of paths.filter(p => p.endsWith('.md') && existsSync(p))) {
    const text = readFileSync(path, 'utf8');
    assert.ok(text.trim(), 'Empty guide');
    for (const target of links(path, text))
      assert.ok(!target.startsWith('../') && existsSync(target), 'Broken guide link in ' + path + ' to ' + target);
  }
  execFileSync('pnpm', ['typecheck'], { stdio: 'inherit' });
  const files = ['tools/ci-focus.test.mjs', 'apps/server/test/guides.test.ts',
    'internal/operations/catalogue.test.mts', 'internal/operations/registration.test.mts',
    'apps/server/test/mcp/dispatch.test.ts'];
  if (worth) files.push('apps/server/test/worth.test.ts');
  let tests = run(files);
  const suites = inventory();
  if (admin) tests += run(suites.admin, true);
  assert.equal(cleanTree(tree), tree);
  const scope = full ? 'full' : 'focused';
  const summary = tests + ' focused tests passed on ' + tree + '. ' +
    (full ? 'Full matrix REQUIRED before merge.' : 'Full matrix deferred to main.');
  console.log(summary);
  if (ci) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
    appendFileSync(process.env.GITHUB_OUTPUT, 'scope=' + scope + '\n');
  } else if (full) process.exitCode = 2;
}

if (process.argv[1] === import.meta.filename) check(process.argv[2]);
