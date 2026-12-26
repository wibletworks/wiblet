// Trusted offline fixtures. Inspect package bytes without running site examples.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { sha256 } from '../../internal/publishing/delivery.ts';
import { compileForms, form, line, long, email, date } from '../../internal/publishing/form.ts';

export function reviewed(folder, digest) {
  const root = join(import.meta.dirname, '../../plugins', folder);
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

export function reviewedForms() {
  const pkg = reviewed('forms-1.1.0', 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341');
  const { pin, files } = pkg;
  const declare = (id, fields) => form(id, { to: 'forms.send', fields,
    privacy: files.get('site/'+id+'.ts.example').toString().match(/^const privacy = '([^']+)'$/m)[1] });
  const inputs = [
    declare('enquiry', { name: line('Your name'), from: email('Email'), message: long('Message'), day: date('Which day?') }),
    declare('question', { from: email('Where can we reply?'), message: long('What would you like to know?') }),
  ];
  const build = compileForms({ pin, files, draw: sha256('draw'), compiler: '1.0.0' }, inputs, 'release');
  assert.equal(build.snapshot.digest, '7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842');
  const forms = inputs.map(({id, to, fields}, i) => ({ id, to, initial: 'new', answers: 'more',
    digest: build.snapshot.forms[i].digest, fields: Object.entries(fields).map(([id, field]) => ({ id, ...field })) }));
  return { ...pkg, forms };
}
