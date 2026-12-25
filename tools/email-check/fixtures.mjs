import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { notice } from '../../internal/plugin/providers.mts';


function snapshot(pathname) {
  const root = fileURLToPath(new URL('../../' + pathname, import.meta.url));
  const files = new Map();
  for (const name of readdirSync(root, { recursive: true })) {
    const path = root + '/' + name;
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    assert.ok(stat.isFile());
    files.set(name, readFileSync(path));
  }
  return files;
}

const forms = snapshot('plugins/forms'), provider = snapshot('plugins/resend');
const original = validatePlugins([forms, provider]);
const { input } = JSON.parse(forms.get('checks/notice.json'));
assert.deepEqual(input, notice);
const cases = JSON.parse(forms.get('checks/availability.json'));
const offered = JSON.parse(provider.get('plugin.json'));
const consumer = JSON.parse(forms.get('plugin.json'));
assert.equal(consumer.uses, undefined);

// A proposed consumer with its own new version and pin. Never grant undeclared rights to the original.
const { uses: service, major, ...purpose } = input;
const capability = { service, major };
const proposal = { ...consumer, version: '1.1.0', settings: { office: { type: 'email', required: true } },
  uses: [{ ...capability, ...purpose }] };
const candidate = new Map(forms).set('plugin.json', Buffer.from(JSON.stringify(proposal)));
const [buyer, seller] = validatePlugins([candidate, provider], original);
assert.notEqual(buyer.digest, original[0].digest);
assert.equal(seller.digest, 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8');
// Only import the reviewed, pinned rehearsal after the package comparison succeeds.
const { prepare, classify } = await import('../../plugins/resend/adapter.ts');
const consumerPin = { ...buyer, contract: proposal.contract };
const providerPin = { ...seller, contract: offered.contract };
const [{ sender, secret }] = offered.provides;

function submission(id, stage = 'test', ready = true, generation = 1) {
  const scope = { site: 'example', stage };
  const event = { ...scope, event: id, job: ({ dev: '10000000', test: '20000000', production: '30000000' })[stage] + '-0000-4000-8000-' +
    id.charCodeAt(0).toString(16).padStart(12, '0'), consumer: consumerPin };
  const active = { ...scope, installed: true, enabled: true };
  const binding = { ...scope, ...capability, generation, provider: providerPin };
  const registry = { ...scope, generation,
    registrations: [
      { ...active, pin: consumerPin, uses: proposal.uses },
      { ...active, pin: providerPin, enabled: ready, provides: offered.provides },
    ],
    bindings: [binding],
    ownerGrants: [{ ...binding, ...purpose, sender, secret, consumer: consumerPin, right: 'notify' }],
  };
  return { registry, event, authenticated: true, fresh: true, enabled: true, input,
    render: selected => render(selected, 'desk@example.invalid') };
}

// Only this trusted test driver knows the vendor. No plugin loader, HTTP client or credentials.
function render(selected, office) {
  assert.deepEqual(selected.provider, providerPin);
  return JSON.stringify(prepare(selected.stage, selected.job, {
    stage: selected.stage, approvedStage: selected.stage, consumer: selected.consumer.id,
    generation: selected.generation, sender: 'sender@example.invalid', office,
  }, selected.notice));
}

// Trusted test driver only. No registration or dynamic package loading by the worker.
export const mockProvider = {
  pin: providerPin, classify,
  prepare: (selected, sender, office) => JSON.stringify(prepare(selected.stage, selected.job, {
    stage: selected.stage, approvedStage: selected.stage, consumer: selected.consumer.id,
    generation: selected.generation, sender, office,
  }, selected.notice)),
};
export { cases, consumer, input, original, render, submission, provider };
