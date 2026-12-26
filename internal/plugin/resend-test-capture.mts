// Trusted host composition only. Fixed synthetic profile. No HTTP or plugin loader.
import { isDeepStrictEqual } from 'node:util';
import { classify, prepare, type Reply } from '../../plugins/resend/adapter.ts';
import type { TestCapture } from './form-notice-worker.mts';

const provider = Object.freeze({ id: 'resend', publisher: 'wiblet-works', version: '0.2.1', contract: 1,
  digest: 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8' } as const);

export function resendTestCapture(site: string, generation: number, route: string, script: readonly Reply[]) {
  const replies = structuredClone([...script]);
  const requests: NonNullable<ReturnType<typeof prepare>>[] = [];
  const capture: TestCapture = { provider, prepare(intent, approval) {
    if (!site || site !== intent.site || intent.stage !== 'test' || generation !== intent.generation ||
        !isDeepStrictEqual(intent.provider, provider) || intent.status !== 'queued' ||
        approval !== route || !/^[0-9a-f]{64}$/.test(route)) return;
    const request = prepare('test', intent.job, { stage: 'test', approvedStage: 'test', generation,
      consumer: intent.consumer.id, sender: 'hello@example.invalid', office: 'desk@example.invalid' }, intent.notice);
    if (!request) return;
    return { start() {
      requests.push(request);
      const reply = replies.shift();
      return reply ? classify(reply) : 'unknown';
    } };
  } };
  return { capture: Object.freeze(capture), requests: () => [...requests] };
}
