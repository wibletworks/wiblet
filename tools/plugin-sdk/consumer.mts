// Standalone Node 24 consumer. No workspace files or Node declaration packages.
import { generate, planProject, reviewStage, checkRegistration, validatePlugins } from '@wiblet/plugin-kit';
import type { StageReview, Held } from '@wiblet/plugin-kit';
import { valid } from './inputs.mjs';
declare const process: { getBuiltinModule(name: string): { readFileSync(path: string): Uint8Array } };
const fs = process.getBuiltinModule('fs');
function check(value: unknown) { if (!value) throw Error('Unexpected author result'); }
async function denied(fn: () => unknown) {
  try { await fn(); } catch { return; }
  throw Error('Expected refusal');
}
const files = new Map(['plugin.json', 'admin.json', 'guides/use.md', 'guides/build.md']
  .map(path => [path, fs.readFileSync('guestbook/' + path)] as const));
const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const manifest = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
const { report } = generate(files);
check(JSON.stringify(report) === JSON.stringify(JSON.parse(new TextDecoder().decode(fs.readFileSync('report.json')))));
check(!report.mcp.tools.length && report.lifecycle.initial === 'off' && !report.lifecycle.activation);
check(report.mcp.candidates.map(op => op.permission.right).join() === 'read,handle' &&
  report.mcp.candidates.every(op => !op.registered && !op.agents));
check(valid('guestbook.browse', JSON.stringify({ columns: ['state'], offset: 0, limit: 10 })));
check(!valid('guestbook.browse', JSON.stringify({ columns: ['message'], offset: 0, limit: 10 })));
// @ts-expect-error Visitor submission has no generated agent operation.
check(!valid('guestbook.submit', '{}'));

const edit = (change: object) => new Map(files).set('plugin.json', json({ ...manifest, ...change }));
const local = edit({ id: 'journal', publisher: 'sample', name: 'Journal' });
const { pin } = generate(local).report;
const plan = planProject([local], []);
check(plan.prepare[0].state === 'off' && !plan.expected.services.length);
await denied(() => checkRegistration([local], [], plan.lock, { ...plan.expected, operations: [] }));
for (const key of ['code', 'enabled', 'grants', 'provider', '__proto__']) {
  await denied(() => generate(edit({ [key]: true })));
}
await denied(() => validatePlugins([new Map(local).set('guides/use.md', json('edited'))], [pin]));
const request: StageReview = { action: 'install-off', site: 'demo', stage: 'test', database: 'test_db',
  epoch: 1, generation: 2, policy: 'a'.repeat(64), sourcePin: 'b'.repeat(64), pin };
const absent: Held = { ...request, current: true, state: 'absent', history: [] };
const install = await reviewStage(local, request, async () => absent);
check(install.proposed === 'off' && !install.applied && !install.grants && !install.registered && !install.provider);
const activate: StageReview = { ...request, action: 'activate', generation: 3 };
const held: Held = { ...activate, current: true, state: 'off', history: [pin] };
check((await reviewStage(local, activate, async () => held)).proposed === 'enabled');
const withdraw: StageReview = { ...activate, action: 'withdraw', generation: 4 };
check((await reviewStage(local, withdraw, async () => ({ ...held, ...withdraw, state: 'enabled' }))).proposed === 'withdrawn');
for (const change of [{ action: 'withdraw' }, { stage: 'production' }, { site: 'other' }, { database: 'other' },
  { epoch: 2 }, { generation: 4 }, { policy: 'c'.repeat(64) }, { sourcePin: 'c'.repeat(64) },
  { current: false }, { state: 'withdrawn' }, { history: [] }, { grant: true }]) {
  let calls = 0;
  await denied(() => reviewStage(local, activate, async () => ++calls === 1 ? held : { ...held, ...change } as Held));
  check(calls === 2);
}
const service = edit({ settings: { office: { type: 'email', required: true } }, uses: [{
  service: 'email.transactional', major: 1, purpose: 'submission.notice', recipient: 'office', template: 'submission.notice.v1',
}] });
const servicePin = generate(service).report.pin;
await denied(() => reviewStage(service, { ...activate, pin: servicePin },
  async () => ({ ...held, pin: servicePin, history: [servicePin] })));

for (const change of [{ state: 'withdrawn' }, { state: 'enabled' }, { current: false },
  { sourcePin: 'd'.repeat(64) }, { pin: servicePin }, { history: [] }, { stage: 'dev' }, { action: 'install-off' }]) {
  await denied(() => reviewStage(local, activate, async () => ({ ...held, ...change } as Held)));
}
await denied(() => reviewStage(local, activate, async () => { throw Error('lost channel'); }));
await denied(() => reviewStage(local, request, async () => ({ ...absent, history: [pin] })));
await denied(() => reviewStage(local, withdraw, async () => ({ ...held, ...withdraw, state: 'withdrawn' })));
const changed = new Map(local);
let reads = 0;
await denied(() => reviewStage(changed, activate, async () => {
  if (++reads === 2) changed.set('guides/use.md', json('changed between reads'));
  return held;
}));
check(reads === 2);
const hidden = structuredClone(manifest.tables);
hidden.entry.personal.push('state');
hidden.entry.list = ['form'];
await denied(() => generate(edit({ tables: hidden })));
await denied(() => generate(new Map(local).set('../outside', json('no'))));
await denied(() => generate(new Map(local).set('plugin.json', new TextEncoder().encode(
  JSON.stringify(manifest).replace('{', '{"contract":1,')))));

import { previewRegistration } from '@wiblet/plugin-kit';
import type { Registration, NativePage, ProjectPages } from '@wiblet/plugin-kit';
const page: NativePage = { version: 1, id: 'journal.entries', title: 'Entries', read: 'browse', right: 'read',
  blocks: [{ kind: 'heading', words: 'Entries' }, { kind: 'text', words: 'Check the form name' },
    { kind: 'table', size: 8, columns: [{ field: 'form', label: 'Form' }] }],
  move: { operation: 'mark', right: 'handle' } };
const descriptor: Registration = { version: 1, pin, table: 'entry', exports: ['browse'], pages: [page] };
const preview = (value: unknown) => previewRegistration(local, [pin], JSON.stringify(value));
const proposal = preview(descriptor);
check(!proposal.registered && !proposal.provider && !proposal.grants && proposal.state === 'off');
check(proposal.reference[0].operations[1].effect === 'write' && !proposal.reference[0].operations[1].exported);
for (const change of [{ pin: report.pin }, { version: 2 }, { table: 'missing' }, { exports: ['submit'] },
  { exports: ['browse', 'browse'] }, { pages: [page, page] }, { pages: [] }, { grants: true }]) {
  await denied(() => preview({ ...descriptor, ...change }));
}
for (const change of [{ id: 'site.journal.entries' }, { read: 'mark' }, { right: 'handle' },
  { move: { right: 'read', operation: 'mark' } }, { html: '<input>' }, { custom: { element: 'badge', tokens: 2 } },
  { blocks: [{ kind: 'list', size: 31, columns: [{ field: 'form', label: 'Form' }] }] },
  ...['state', 'message', 'more'].map(field => ({ blocks: [{ kind: 'table', size: 1, columns: [{ field, label: 'No' }] }] }))]) {
  await denied(() => preview({ ...descriptor, pages: [{ ...page, ...change }] }));
}
await denied(() => previewRegistration(local, [], JSON.stringify(descriptor).replace('{', '{"table":"entry",')));
const view: ProjectPages = { version: 1, plugin: 'journal', pages: [{ ...page, id: 'site.journal.entries' }] };
declare const cryptoModule: { hash(name: string, text: string): string };
const digest = (text: string) => (process.getBuiltinModule('crypto') as unknown as typeof cryptoModule).hash('sha256', text);
function extend(value: ProjectPages, change = {}) {
  const file = JSON.stringify(value);
  return previewRegistration(local, [pin], JSON.stringify(descriptor), {
    file, digest: digest(file), registration: proposal.registration, revision: '1'.repeat(40), ...change,
  });
}
await denied(() => extend(view)); // The project cannot use the package-private move.
delete view.pages[0].move;
check(extend(view).reference[1].operations.length === 1);
for (const change of [{ digest: '2'.repeat(64) }, { registration: '3'.repeat(64) }, { revision: 'latest' }]) {
  await denied(() => extend(view, change));
}
await denied(() => extend({ ...view, plugin: 'other' }));

// A standalone provider is discoverable as an OFF offer only.
const analytics = new Map([
  ['plugin.json', json({ id: 'counter', publisher: 'example', version: '1.0.0', contract: 1,
    name: 'Counter', says: 'Count eligible events.', guides: ['use.md', 'build.md'], needs: [],
    provides: [{ service: 'analytics.events', major: 1 }] })],
  ['use.md', json('Keep off')], ['build.md', json('Review both copies')],
]);
const offer = planProject([analytics], []);
const [analyticsOffer] = offer.expected.services;
check(analyticsOffer.service === "analytics.events" && analyticsOffer.role === "provider" && analyticsOffer.status === 'off');
check(offer.expected.operations.length === 0 && !generate(analytics).report.mcp.candidates.length);
check(!checkRegistration([analytics], [], offer.lock, offer.expected).registered);
