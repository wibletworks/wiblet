import { isDeepStrictEqual } from 'node:util';
import { canonical, sha256 } from '../publishing/delivery.ts';
import { checkPersonalPlan, personalId, validPersonalRequest } from './personal-plan.ts';
import { scopeOf, type Proposal } from './personal-review.ts';
import type { personalHost } from './personal-host.ts';

type Manifest = Extract<ReturnType<ReturnType<typeof personalHost>['request']>, { ok: true }>['manifest'];
type Action = 'start' | 'status' | 'stop' | 'reconnect';
export type PersonalCommand = { action: Action; stage: 'dev'; environment: string };
const environmentId = (id: unknown): id is string => typeof id === 'string' && /^dev-[a-f0-9]{4,32}$/.test(id);
const digest = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s) && !/^0+$/.test(s);

// The CLI owns "dev". Pass its remaining arguments here. Never inherit a current shared stage.
export function personalCommand(argv: readonly string[]): PersonalCommand | null {
  const [action, ...args] = argv;
  if (action !== 'start' && action !== 'status' && action !== 'stop' && action !== 'reconnect') return null;
  if (action === 'start' && args.shift() !== '--bridge') return null;
  const [stageFlag, stage, envFlag, environment] = args;
  return args.length === 4 && stageFlag === '--stage' && stage === 'dev' && envFlag === '--environment' && environmentId(environment)
    ? { action, stage, environment } : null;
}

export interface PersonalTarget {
  readonly stage: 'dev'; readonly environment: string; readonly decision: string;
  readonly build: string; readonly epoch: number; readonly expiresAt: number;
  readonly runtime: string; readonly volume: string; readonly credentials: string;
  readonly fixtures: 'synthetic'; readonly effects: 'capture'; readonly listen: '127.0.0.1';
}
export type PersonalSession = {
  database: string; // opaque digest of the private database identity, never a connection string
  port: number;
  healthy(): Promise<boolean>;
  close(): Promise<void>;
};
export interface PersonalDriver {
  // The installed host must independently authenticate both endpoints, check current owner,
  // developer, device, versions, package digests and private storage. Never trust CLI JSON.
  admitted(target: PersonalTarget): boolean;
  pair(target: PersonalTarget): Promise<string>;
  open(target: PersonalTarget, existingDatabase: string, current: () => boolean): Promise<PersonalSession>;
}
type Failure = 'wrong_target' | 'busy' | 'denied' | 'cleanup_required' | 'invalid_transition';
export type PersonalResult = { ok: false; error: Failure } | {
  ok: true; state: 'new' | 'stopped' | 'running'; environment: string; stage: 'dev';
  build: string; expiresAt: number; fixtures: 'synthetic'; preview?: string;
};
const fail = (error: Failure): PersonalResult => ({ ok: false, error });

// One local instance per trusted host binding. This controller never issues a grant.
// The host must call disconnect on loss of authority and enforce leases in the worker.
export function personalLifecycle(proposal: Proposal, manifest: Manifest, decision: string, driver: PersonalDriver,
  clock = Date.now) {
  const { request, owner, expiresAt } = proposal;
  let high = clock();
  const plan = checkPersonalPlan({ format: 1, request, review: { request, owner, expiresAt, decision: 'approved' } }, high);
  const pins = manifest.tls.spkiSha256;
  if (!plan.ok || high < 0 || !validPersonalRequest(request) || !digest(manifest.binding) ||
      !digest(pins.bridge) || !digest(pins.management) || new Set([pins.bridge, pins.management, request.deviceSha256,
        proposal.ownerSha256, proposal.developerSha256]).size !== 5 ||
      proposal.format !== 1 || !digest(proposal.ownerSha256) || !digest(proposal.developerSha256) ||
      !isDeepStrictEqual(manifest, { format: 1, active: false, canPair: false, purpose: 'stage-private-preview',
        binding: manifest.binding, receipt: sha256(canonical(proposal)), expiresAt, scope: scopeOf(request),
        tls: { version: 'TLSv1.3', mutual: true, spkiSha256: { bridge: pins.bridge, management: pins.management } } }) ||
      decision !== sha256(canonical(manifest))) throw Error('Invalid private target');
  const { environment, epoch, buildSha256: build } = request;
  const target: PersonalTarget = Object.freeze({ stage: 'dev', environment, decision, build, epoch, expiresAt,
    runtime: plan.runtime, volume: plan.volume, credentials: plan.credentials,
    fixtures: 'synthetic', effects: 'capture', listen: '127.0.0.1' });
  let database: string | undefined, session: PersonalSession | undefined;
  let previewPort: number | undefined;
  let busy = false, closing = false, generation = 0, attempted = false;
  async function close() {
    if (!session) return true;
    closing = true;
    try { await session.close(); } catch { return false; }
    session = undefined;
    previewPort = undefined;
    closing = false;
    return true;
  }
  const status = (port?: number): PersonalResult => ({
    ok: true, environment, stage: 'dev', build, expiresAt, fixtures: 'synthetic',
    state: port ? 'running' : database ? 'stopped' : 'new',
    ...(port ? { preview: 'http://127.0.0.1:' + port } : {}),
  });
  async function run(command: PersonalCommand): Promise<PersonalResult> {
    if (!command || Object.keys(command).sort().join(',') !== 'action,environment,stage' ||
        command.stage !== 'dev' || command.environment !== environment) return fail('wrong_target');
    const { action } = command;
    if (action === 'stop') generation++;
    if (busy) return fail('busy');
    busy = true;
    const turn = generation;
    function current() {
      if (turn !== generation) return false;
      const now = clock();
      if (!Number.isSafeInteger(now) || now < 0) return false;
      high = Math.max(now, high);
      return high < expiresAt && driver.admitted(target) === true && turn === generation;
    }
    try {
      if (action === 'stop') return await close() ? status() : fail('cleanup_required');
      if (closing) return fail('cleanup_required');
      if (!current()) throw Error();
      if (action === 'status') {
        if (!session) return attempted && !database ? fail('denied') : status();
      } else {
        if (session || (action !== 'start' && action !== 'reconnect') ||
            (action === 'start' ? attempted : !database)) return fail('invalid_transition');
        if (action === 'start') {
          attempted = true; // an uncertain pair must be reconciled, never retried as a new database
          const identity = await driver.pair(target);
          if (!digest(identity)) throw Error();
          database = identity;
        }
        if (!database || !current()) throw Error();
        session = await driver.open(target, database, current);
        previewPort = session.port;
      }
      const { port } = session;
      if (port !== previewPort || session.database !== database || !Number.isInteger(port) || port < 1024 || port > 65535 ||
          await session.healthy() !== true || session.database !== database || session.port !== port || !current()) throw Error();
      return status(port);
    } catch {
      generation++;
      return fail(await close() ? 'denied' : 'cleanup_required');
    } finally { busy = false; }
  }
  async function cli(argv: readonly string[]) {
    const command = personalCommand(argv);
    return command ? run(command) : fail('wrong_target');
  }
  return { run, cli, disconnect: () => run({ action: 'stop', stage: 'dev', environment }) };
}

// Display-only preflight for shared connections. No key, implicit lookup, copy or write.
// Only the installed service can authenticate the owner and destination and seal new input.
export function externalKeyWarning(stage: 'dev' | 'test', connection: string, owner: boolean) {
  if (owner !== true || (stage !== 'dev' && stage !== 'test') || !personalId(connection)) return null;
  return { stage, connection, requiresConfirmation: true, supplyAgain: true,
    warning: 'Reusing this external service key can change real Production orders or consume its quota.' } as const;
}

// Describe the owner's explicit choice to the shared credential editor. The returned
// value is a plan, never authorization or a secret reference.
export function externalKeyPlan(stage: 'dev' | 'test', connection: string, owner: boolean, confirmation?: unknown) {
  const prompt = externalKeyWarning(stage, connection, owner);
  if (!prompt) return null;
  if (confirmation === undefined) return { stage, connection, mode: 'separate' } as const;
  if (!isDeepStrictEqual(confirmation, { ...prompt, acceptProductionEffects: true })) return null;
  return { stage, connection, mode: 'resupply', sealFor: stage } as const;
}
