// Trusted offline fixtures. Inspect package bytes without running site examples.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { sha256 } from '../../internal/publishing/delivery.ts';
import { compileForms, form, line, long, email, date } from '../../internal/publishing/form.ts';

function reviewed(root, digest) {
  const files = new Map();
  for (const path of readdirSync(root, { recursive: true })) {
    const stat = lstatSync(join(root, path));
    if (stat.isDirectory()) continue;
    assert.ok(stat.isFile());
    files.set(path, readFileSync(join(root, path)));
  }
  const [pin] = validatePlugins([files]);
  assert.equal(pin.digest, digest);
  const manifest = JSON.parse(files.get('plugin.json'));
  return { files, manifest, pin, identity: { ...pin, contract: manifest.contract } };
}

export function historicalForms() {
  return compile(reviewed(join(import.meta.dirname, 'history/forms-1.1.0'),
    'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341'),
    '7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842');
}

export function reviewedForms() {
  return compile(reviewed(join(import.meta.dirname, '../../plugins/forms-1.1.1'),
    '3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01'),
    '5d081d41e474641b587d91b055ffd97e32db48d7f1183b87fb68cb2d5b1789fb');
}

function compile(pkg, expected) {
  const { pin, files } = pkg;
  const declare = (id, fields) => form(id, { to: 'forms.send', fields,
    privacy: files.get('site/'+id+'.ts.example').toString().match(/^const privacy = '([^']+)'$/m)[1] });
  const inputs = [
    declare('enquiry', { name: line('Your name'), from: email('Email'), message: long('Message'), day: date('Which day?') }),
    declare('question', { from: email('Where can we reply?'), message: long('What would you like to know?') }),
  ];
  const build = compileForms({ pin, files, draw: sha256('draw'), compiler: '1.0.0' }, inputs, 'release');
  assert.equal(build.snapshot.digest, expected);
  const forms = inputs.map(({id, to, fields}, i) => ({ id, to, initial: 'new', answers: 'more',
    digest: build.snapshot.forms[i].digest, fields: Object.entries(fields).map(([id, field]) => ({ id, ...field })) }));
  return { ...pkg, forms };
}
