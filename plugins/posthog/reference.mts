import { fixture as create, panel as render, type Scope, type Attribution, type Host, type Result,
  type Provider } from '../../tools/analytics-fixture/provider.mts';
import { register } from '../../tools/analytics-fixture/mock.mts';
export type { Scope, Attribution, Source, Capture, Request, Result, Host } from '../../tools/analytics-fixture/provider.mts';

export const declaration = Object.freeze({
  id: 'posthog', publisher: 'wiblet-works', version: '0.1.0', status: 'fixture',
  provides: [{ service: 'analytics.events', major: 1 }],
  mappings: Object.freeze({ 'page.served': 'pageview', 'forms.submission.accepted': 'conversion' } as const),
  admin: { slot: 'page.insights', title: 'Analytics', read: 'inspect', controls: ['plan', 'configure'] },
  operations: Object.freeze({
    inspect: Object.freeze({ id: 'plugin.posthog.inspect', major: 1, kind: 'read', right: 'read' } as const),
    plan: Object.freeze({ id: 'plugin.posthog.plan', major: 1, kind: 'plan', right: 'handle' } as const),
    configure: Object.freeze({ id: 'plugin.posthog.configure', major: 1, kind: 'settings', right: 'handle' } as const),
  }),
} as const satisfies Provider);

export const fixture = (scope: Scope, page: Attribution, host: Host) => create(declaration, scope, page, host);
export const panel = (result: Result, permitted: ReturnType<ReturnType<typeof fixture>['discover']> = []) =>
  render(declaration, result, permitted);
export const mock = (scope: Scope, page: Attribution) => register(declaration, scope, page);

// Candidate metadata for the central catalogue. Only the host supplies a reviewed revision.
// No installer, transport registration or automatic selection for an existing key.
export function bindings(revision: string) {
  return Object.entries(declaration.operations).map(([operation, { id, kind, major, right }]) => {
    const write = kind === 'settings';
    return {
      owner: declaration.publisher + '/' + declaration.id, id, kind, major, revision,
      target: 'stage' as const, purpose: operation + ' local analytics for one page release',
      input: operation === 'inspect' ? 'inspect-v1' : 'capture-change-v1',
      output: 'analytics-result-v1', errors: 'analytics-status-v1',
      checks: ['current actor', 'page release', 'stage', 'read', ...(right === 'handle' ? ['handle'] : [])],
      preconditions: ['fixture only', 'current explicit grant', ...(write ? ['expected generation'] : [])],
      retry: write ? 'reconcile' as const : 'read' as const,
      retention: 'retain local decisions for the full synthetic stage replay window', jobs: 'none' as const,
      preview: write ? declaration.operations.plan.id : null,
      verify: declaration.operations.inspect.id, reverse: write ? 'configure off at current generation' : null,
      guide: 'plugins/posthog/README.md',
    };
  });
}
