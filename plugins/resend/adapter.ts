// Offline conformance model. No plugin loader, secret lookup, timer or HTTP implementation.
export type Stage = 'dev' | 'test' | 'production';

export type Notice = {
  uses: 'email.transactional';
  major: 1;
  purpose: 'submission.notice';
  recipient: 'office';
  template: 'submission.notice.v1';
};

// Trusted fixture inputs from the host, never merged with visitor or plugin input.
export type Binding = Readonly<{
  stage: Stage;
  generation: number;
  sender?: string;
  office?: string;
  consumer: string;
  approvedStage?: Stage;
}>;

const route = Object.freeze({
  method: 'POST', url: 'https://api.resend.com/emails', redirect: 'error', bearer: 'mail.key',
} as const);

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function mailbox(value: unknown) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const [local, ...domain] = value.split('@');
  return local.length <= 64 && /^[a-zA-Z0-9_+-]+(?:\.[a-zA-Z0-9_+-]+)*$/.test(local)
    && domain.length === 1 && domain[0].includes('.')
    && domain[0].split('.').every(label => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label));
}

function allowed(input: unknown): input is Notice {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const n = input as Record<string, unknown>;
  const keys = Object.keys(n);
  return keys.length === 5 && ['uses', 'major', 'purpose', 'recipient', 'template'].every(k => keys.includes(k))
    && n.uses === 'email.transactional' && n.major === 1 && n.purpose === 'submission.notice'
    && n.recipient === 'office' && n.template === 'submission.notice.v1';
}

function validEvent(stage: Stage, job: string, binding: Binding, input: unknown) {
  return (stage === 'dev' || stage === 'test' || stage === 'production')
    && typeof job === 'string' && uuid.test(job) && allowed(input)
    && binding.stage === stage && binding.consumer === 'forms'
    && Number.isSafeInteger(binding.generation) && binding.generation > 0;
}

export function prepare(stage: Stage, job: string, binding: Binding, input: unknown) {
  if (!validEvent(stage, job, binding, input) || binding.approvedStage !== stage
    || !mailbox(binding.sender) || !mailbox(binding.office)) return;

  // Fixed ASCII copy and two bounded mailboxes keep the entire JSON body under 1 KiB.
  const label = stage === 'production' ? '' : '[' + stage + '] ';
  return Object.freeze({
    ...route, stage, generation: binding.generation,
    headers: Object.freeze({
      'Content-Type': 'application/json',
      'User-Agent': 'Wiblet-Resend/0.1.0',
      'Idempotency-Key': 'wiblet/' + stage + '/' + job,
    }),
    body: JSON.stringify({
      from: binding.sender, to: [binding.office], subject: label + 'New enquiry',
      text: label + 'A new enquiry is ready to read in Wiblet.',
    }),
  });
}

export type Prepared = NonNullable<ReturnType<typeof prepare>>;
export type Reply = { status: number; body: unknown; retryAfter?: string };
type Decision = 'accepted' | 'unknown' | 'conflict' | 'failed' | 'quota' | 'rate-held'
  | { waitSeconds: number };

export function classify({ status, body, retryAfter }: Reply): Decision {
  const data = body && typeof body === 'object' && !Array.isArray(body)
    ? body as Record<string, unknown> : {};
  if (status === 200 && Object.keys(data).length === 1 && Object.hasOwn(data, 'id')
    && typeof data.id === 'string' && uuid.test(data.id)) return 'accepted';
  if (!Number.isInteger(status) || status < 400 || status >= 500 || status === 408) return 'unknown';
  if (status === 409) return data.name === 'invalid_idempotent_request' ? 'conflict' : 'unknown';
  if (status !== 429) return 'failed';
  if (data.name === 'daily_quota_exceeded' || data.name === 'monthly_quota_exceeded') return 'quota';
  if (data.name !== 'rate_limit_exceeded') return 'rate-held';
  if (retryAfter === undefined) return { waitSeconds: 5 };
  if (typeof retryAfter !== 'string' || !/^\d{1,3}$/.test(retryAfter) || Number(retryAfter) > 300)
    return 'rate-held';
  return { waitSeconds: Math.max(1, Number(retryAfter)) };
}

type State = Exclude<Decision, object> | 'pending' | 'waiting' | 'exhausted';
type RecordOfJob = { request: Prepared; expires: number; attempts: number; due: number; state: State };
const windowMs = 24 * 60 * 60 * 1000;

// One instance per synthetic site and stage. A real worker needs durable, atomic reservations.
export function rehearsal(stage: Stage, fake: (request: Prepared) => Promise<Reply>, clock: () => number) {
  const jobs = new Map<string, RecordOfJob | 'suppressed'>();
  return async function attempt(job: string, binding: Binding, input: unknown) {
    // Only the host can admit a committed event. An absent approval is Off or local capture.
    if (!validEvent(stage, job, binding, input)
      || (binding.approvedStage !== undefined && binding.approvedStage !== stage)) return 'denied';
    let row = jobs.get(job);
    if (row === 'suppressed') return row;
    if (binding.approvedStage === undefined) {
      if (row) return 'denied'; // A temporary suspension cannot replace an earlier decision.
      jobs.set(job, 'suppressed');
      return 'suppressed';
    }

    const now = clock();
    const request = prepare(stage, job, binding, input);
    if (!request || !Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - windowMs)
      return 'denied';
    if (!row) {
      row = { request, expires: now + windowMs, attempts: 0, due: now, state: 'waiting' };
      jobs.set(job, row);
    }
    if (request.body !== row.request.body || request.generation !== row.request.generation) return 'conflict';
    if (row.state !== 'waiting') return row.state;
    if (now >= row.expires) return row.state = 'unknown';
    if (now < row.due) return { retryAt: row.due };

    row.state = 'pending';
    row.attempts++;
    try {
      const result = classify(await fake(row.request));
      if (typeof result === 'string') return row.state = result;
      if (row.attempts >= 3) return row.state = 'exhausted';
      const received = clock();
      if (!Number.isSafeInteger(received) || received < now) return row.state = 'unknown';
      row.due = received + result.waitSeconds * 1000;
      if (row.due >= row.expires) return row.state = 'unknown';
      row.state = 'waiting';
      return { retryAt: row.due };
    } catch {
      return row.state = 'unknown';
    }
  };
}
