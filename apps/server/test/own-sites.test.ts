import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// A site can be a real business’s. Its folder has to be in projects/, where the container reads it, and never in a commit here.
const root = fileURLToPath(new URL('../../..', import.meta.url));
const ignored = (file: string) => { const { status } = spawnSync('git', ['check-ignore', '--quiet', '--no-index', file], { cwd: root }); assert.ok(status === 0 || status === 1, 'git check-ignore ran'); return status === 0; };

test('Git leaves out a site of someone’s own, and what is beside it', () => {
  for (const file of ['projects/my-site/wiblet.json', 'projects/my-site/content/pictures/hall.jpg', 'projects/content.json']) assert.ok(ignored(file), file);
});

test('This repository adds no other folder there, and keeps the two examples whole', () => {
  // Git writes over an ignored file without asking. A folder that came with a pull would replace a site of that name.
  const kept = execFileSync('git', ['ls-files', 'projects'], { cwd: root, encoding: 'utf8' }).trim().split('\n'), examples = new Set(kept.map(f => f.split('/')[1]!));
  assert.deepEqual([...examples], ['gallery', 'quarry-steps'], 'put a new example outside projects/');
  for (const name of examples) assert.ok(!ignored(`projects/${name}/template/new.ts`), name);
});
