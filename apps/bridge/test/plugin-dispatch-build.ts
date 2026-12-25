import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import type { CheckedForm } from '../../../internal/plugin/operations.mts';
import { fixture } from './plugin-operations-kit.ts';

const compiler = '4c23e35c72ecfbe92b0bff6035c9472d58bbb3ac';
const recovery = 'db9c3e36943c346f6876f9415003764c6e6709df';
const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

// Only the fixed local compiler modules execute. The package examples are declaration text.
export async function versionedForms(files: Map<string, Buffer>, old: Map<string, Buffer>,
    capture: (prefix: string, path: string, revision: string) => void, load: (path: string) => Promise<any>) {
  const [previous] = validatePlugins([old]);
  const [pin] = validatePlugins([files], [previous!]);
  assert.equal(pin!.digest, 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341');
  const requirements = hash(files.get('plugin.json')!);
  assert.equal(requirements, '29b08e3157f23c18b835f8c9bf6a82fdfd17e7a7239dfc407417fe7cad385e36');
  const historical = fixture(true, old);
  assert.throws(() => validatePlugins([files], [historical.scope.pin]));
  assert.deepEqual(JSON.parse(files.get('plugin.json')!.toString()), JSON.parse(historical.manifest));

  for (const path of ['internal/bridge/visit.ts', 'internal/publishing/delivery.ts', 'internal/publishing/build.ts',
    'internal/publishing/form.ts', 'internal/publishing/attempt.ts']) capture('compiler/', path, compiler);
  const forms = await load('compiler/internal/publishing/form.ts');
  const { candidate } = await load('compiler/internal/publishing/build.ts');
  const examples = ['enquiry', 'question'].map(id => {
    const text = files.get('site/' + id + '.ts.example')!.toString();
    const privacy = text.match(/^const privacy = '([^']+)'$/m)![1];
    const fields = Object.fromEntries(Array.from(text.matchAll(/^    (\w+): (line|long|email|date)\('([^']+)'\),$/gm),
      ([, key, type, label]) => [key, forms[type!](label)]));
    assert.ok(text.includes("form('" + id + "', {\n  to: 'forms.send',\n  privacy,"));
    return forms.form(id, { to: 'forms.send', privacy, fields });
  });
  const { snapshot, html } = forms.compileForms({ compiler: '1.0.0', draw: hash('draw'), pin, files }, examples);
  assert.equal(snapshot.digest, '7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842');
  const pages = { format: 1, content: hash(html.join('')),
    design: snapshot.build.draw, media: [], missing: hash('Missing'), pages: examples.map(({ id }, i) =>
      ({ path: '/' + id, label: id, file: hash(html[i]) })) };
  const preview = candidate(JSON.stringify(snapshot.build), pages, null);
  const question: CheckedForm = { id: 'question', to: 'forms.send', digest: snapshot.forms[1].digest,
    initial: 'new', answers: 'more', fields: Object.entries<CheckedForm['fields'][number]>(examples[1].fields)
      .map(([id, field]) => ({ ...field, id })) };
  assert.equal(question.digest, 'c96e3ad26931808ee6a50c962f1c2210327c938430865b0f24610e2ea13a2b4e');
  assert.equal(preview.digest, 'bfb5a8063e7e66f13811811f7b58d4f55ac2f9d9b66d9645028e03aaa328592d');
  const setup = fixture(false, files, { question, candidate: 'sha256:' + preview.digest });
  const prior = forms.compileForms({ compiler: '1.0.0', draw: hash('draw'), pin: previous, files: old }, examples);
  assert.notEqual(prior.snapshot.operations[0].digest, snapshot.operations[0].digest);
  const priorDigest = prior.snapshot.forms[1].digest;
  assert.notEqual(priorDigest, question.digest);
  assert.equal(setup.scope.schema, 'ddb1b29e3867e1cc5bc7cf7f842c4cf1fe7f7fefaa8206af27f2647199b17a29');
  assert.equal(hash(setup.manifest), requirements);
  assert.deepEqual(setup.scope.pin, pin);
  assert.notEqual(setup.digest, historical.digest);

  // The previous recovery boundary must remain closed even for a matching table schema.
  for (const path of ['apps/bridge/recovery/forms.ts', 'apps/bridge/src/replay-plan.ts',
    'apps/bridge/src/folder.ts', 'internal/bridge/link.ts', 'internal/bridge/private.ts',
    'internal/bridge/post.ts', 'internal/publishing/delivery.ts'])
    capture('recovery/', path, recovery);
  const { formsLayout } = await load('recovery/apps/bridge/recovery/forms.ts');
  const { site, stage, database, generation, layout, schema } = setup.scope;
  assert.throws(() => formsLayout(files, {
    site, stage, name: database, epoch: 1, generation, layout, candidate: setup.scope.candidate,
    source: hash('mock-source'), binding: setup.adapter.binding, form: question.id, formDigest: question.digest,
    review: { format: 1, ...pin, requirements, schema },
  }), /Forms recovery coverage refused/);
  assert.deepEqual(prior.html, html);
  const previousBuild = candidate(JSON.stringify(prior.snapshot.build), pages, null);
  const previousSetup = fixture(false, old, { question: { ...question, digest: priorDigest },
    candidate: 'sha256:' + previousBuild.digest, database, generation: generation - 1 });
  return { setup, previous: previousSetup };
}
