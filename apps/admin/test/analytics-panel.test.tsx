import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AnalyticsPanel } from '../src/ui/AnalyticsPanel.tsx';
import { DatabaseSync } from 'node:sqlite';
import { store } from '../../../tools/analytics-fixture/store.mts';
import { declaration, mock } from '../../../plugins/posthog/reference.mts';

test('native page insights use shared labelled stage controls and distinguish missing reports from zero', () => {
  const id = (n: number) => String(n).repeat(32);
  const stage = mock({ installation: id(1), site: id(2), stage: 'test', instance: id(3) },
    { page: id(4), release: id(5), templateVersion: id(6), contentRevision: id(7) });
  const editor = stage.grant('editor', ['inspect', 'plan', 'configure'], 10);
  const reader = stage.grant('reader', ['inspect'], 10);
  const inspect = { operation: 'inspect' } as const;
  const render = ({ model }: ReturnType<typeof editor.admin>) => renderToStaticMarkup(
    <AnalyticsPanel view={model} onChange={request => editor.admin(request)} />);
  const off = render(editor.admin(inspect));
  assert.match(off, /wb-set/);
  assert.match(off, /wb-stage/);
  assert.match(off, /role="group" aria-labelledby="[^"]+" aria-describedby="[^"]+"/);
  assert.match(off, /role="status">unavailable. Capture is off/);
  assert.match(off, /Start capture/);
  assert.doesNotMatch(off, /Conversions/);
  const change = { mode: 'capture', expected: 1 } as const;
  assert.match(render(editor.admin({ operation: 'plan', change })), /Preview only. Proposed mode capture at generation 2. Current generation 1. No change applied/);
  const enabled = render(editor.admin({ operation: 'configure', change }));
  assert.match(enabled, /Stop capture/);
  assert.doesNotMatch(enabled, /Preview only/);
  assert.match(render(editor.admin({ operation: 'plan', change: { expected: 2, mode: 'off' } })),
    /Proposed mode off at generation 3. Current generation 2/);
  assert.match(enabled, /<dt>Conversions<\/dt><dd>0<\/dd>/);
  stage.navigation(id(8), stage.consent().ticket)();
  const readonly = render(reader.admin(inspect));
  assert.match(readonly, /<dt>Page views<\/dt><dd>1<\/dd>/);
  assert.doesNotMatch(readonly, /<button|88888888/);
  stage.reportHealth('offline');
  assert.match(render(reader.admin(inspect)), /stale/);
  stage.revoke('reader');
  assert.equal(render(reader.admin(inspect)), '');
});

test('native read-only panel and MCP inspect agree after a queued conversion, then both close', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const id = (n: number) => n.toString(16).padStart(32, '0');
  const scope = { installation: id(1), site: id(2), stage: 'test' as const, instance: id(3) };
  const page = { page: id(4), release: id(5), templateVersion: id(6), contentRevision: id(7) };
  const consumer = { publisher: 'example', id: 'forms', version: '1.0.0', contract: 1 as const, digest: 'a'.repeat(64) };
  const revision = 'b'.repeat(64);
  const stage = store(db, declaration, scope, page, consumer, revision, () => 1);
  const editor = stage.session(stage.grant(id(8), ['inspect', 'configure'], 100));
  const collector = stage.grant(id(9), ['collect'], 100);
  const epoch = stage.consent();
  editor.api({ operation: 'configure', change: { expected: 1, mode: 'capture' } });
  db.exec('BEGIN IMMEDIATE');
  const receipt = stage.intake({ record: () => ({ ref: id(10), fresh: true }) },
    { ...scope, event: id(11), kind: 'forms.submission.accepted', major: 1, record: 'example', revision: 'one', consumer },
    epoch, collector);
  db.exec('COMMIT');
  assert.equal(receipt.queue, 'queued');
  assert.equal(stage.next(collector), 'captured');
  const ticket = stage.grant(id(12), ['inspect', 'configure'], 100);
  const selected = { grantId: id(13), descriptors: [{
    owner: 'wiblet-works/posthog', id: declaration.operations.inspect.id,
    major: 1, fingerprint: 'c'.repeat(64), revision,
  }] };
  const reader = stage.registeredSession(ticket, selected, () => selected);
  const inspect = () => reader.admin({ operation: 'inspect' });
  const query = () => JSON.parse(reader.mcp(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'plugin_posthog_inspect_v1', arguments: {} } }))!);
  const render = () => renderToStaticMarkup(<AnalyticsPanel view={inspect().model} onChange={() => assert.fail()} />);
  assert.deepEqual(query().result.structuredContent, inspect().result);
  const html = render();
  assert.match(html, /<dt>Conversions<\/dt><dd>1<\/dd>/);
  assert.match(html, /<dt>Page views<\/dt><dd>0<\/dd>/);
  assert.doesNotMatch(html, /<button/);
  for (const privateValue of [id(11), epoch, ticket.grant, collector.grant]) assert.ok(!html.includes(privateValue));
  stage.revoke(ticket);
  assert.equal(render(), '');
  assert.equal(query().error.code, -32602);
});
