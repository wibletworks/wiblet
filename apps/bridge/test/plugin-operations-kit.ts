import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { postgresOperations, type OperationDecision } from '../src/plugin-operations.ts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import type { CheckedForm } from '../../../internal/plugin/operations.mts';

export function fixture(consumer = false, source?: Map<string, Buffer>,
    compiled?: { question: CheckedForm; candidate: string; database?: string; generation?: number }) {
  const guide = readFileSync(new URL('../../../docs/architecture/02a-plugin-system.md', import.meta.url), 'utf8');
  const example = source?.get('plugin.json')?.toString() ?? guide.split('```json\n')[1]!.split('```')[0]!;
  const manifest = consumer ? JSON.stringify({
    ...JSON.parse(example), version: '1.1.0', settings: { office: { type: 'email', required: true } },
    uses: [{ service: 'email.transactional', major: 1, purpose: 'submission.notice', recipient: 'office',
      template: 'submission.notice.v1' }],
  }) : example;
  const packages = [source ? new Map(source).set('plugin.json', Buffer.from(manifest)) : new Map([
    ['plugin.json', Buffer.from(manifest)], ['site/example.js', Buffer.from('throw Error()')],
    ['guides/use.md', Buffer.from('Use')], ['guides/build.md', Buffer.from('Build')],
  ])];
  const scope = {
    site: source ? 'example' : 'workshop', stage: 'test' as const,
    database: compiled?.database ?? randomUUID(), pin: validatePlugins(packages)[0]!,
    schema: createHash('sha256').update(JSON.stringify(JSON.parse(manifest).tables)).digest('hex'),
    candidate: compiled?.candidate ?? 'sha256:' + 'a'.repeat(64), generation: compiled?.generation ?? 4, layout: 'b'.repeat(64),
  };
  const digest = compiled?.question.digest ?? 'd'.repeat(64);
  const form: CheckedForm = compiled?.question ?? { id: 'question', digest, initial: 'new', answers: 'more', to: 'forms.send',
    fields: [
      { id: 'message', label: 'Question', kind: 'long', required: true },
      { id: 'day', label: 'When?', kind: 'date', required: true },
      { id: 'private', label: 'Private', kind: 'line', required: true },
    ],
  };
  const adapter = postgresOperations(scope, randomBytes(32), packages, [form]);
  const issued = Date.now() - 60000;
  const visitor: OperationDecision = { ...scope, enabled: true, kind: 'visitor', key: 'visitor-attempt-1',
    operation: 'forms.send', digest, trapped: false, issued };
  const person: OperationDecision = { ...scope, enabled: true, kind: 'person', actor: 'reader', table: 'enquiry',
    rows: 'all', columns: ['state', 'message', 'more', 'note'], rights: ['read', 'handle', 'export', 'delete'],
    operation: 'forms.read', view: 'standard', issued, projection: ['state', 'message'] };
  const send: { form: string; digest: string; fields: Record<string, string> & { message: string } } = compiled
    ? { form: form.id, digest, fields: { from: 'example@example.invalid', message: 'When?' } }
    : { form: form.id, digest, fields: { message: "What's next?", day: '2028-02-29', private: 'Hidden' } };
  const page = { limit: 20, offset: 0, columns: ['state', 'message'] };
  return { adapter, form, scope, visitor, person, send, page, digest, manifest };
}
export const wire = (d: OperationDecision, input: unknown) => JSON.stringify({ operation: d.operation, input });
