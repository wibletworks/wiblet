import { createHash } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { isDeepStrictEqual } from 'node:util';

export interface PersonalRequest {
  installation: string;
  site: string;
  developer: string;
  stage: 'dev';
  environment: string;
  deviceSha256: string;
  epoch: number;
  buildSha256: string;
  capability: 'preview-synthetic';
  privateBridgeOrigin: string;
}

export interface PersonalPlan {
  format: 1;
  request: PersonalRequest;
  review: null | {
    owner: string;
    decision: 'approved' | 'revoked';
    expiresAt: number;
    request: PersonalRequest;
  };
}

type Problem = 'invalid_plan' | 'owner_required' | 'revoked' | 'expired' | 'changed_request';
export type PersonalStatus = { format: 1; canPair: false } & (
  | { ok: false; error: Problem }
  | { ok: true; status: 'review_matches'; stage: 'dev'; environment: string; expiresAt: number;
      runtime: string; volume: string; credentials: string; transport: 'private-mtls'; preview: '127.0.0.1' }
);

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
export const personalId = (value: unknown) => typeof value === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(value);
const digest = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// Only a literal RFC 1918 HTTPS origin on port 443 in this rehearsal. No URL normalization or DNS.
function privateOrigin(value: unknown): boolean {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false;
  const host = value.slice(8);
  return isIPv4(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
}

export type PersonalScope = Omit<PersonalRequest, 'buildSha256' | 'privateBridgeOrigin'>;

export function validPersonalScope(value: unknown): value is PersonalScope {
  return exact(value, ['installation', 'site', 'developer', 'stage', 'environment', 'deviceSha256',
    'epoch', 'capability'])
    && personalId(value.installation) && personalId(value.site) && personalId(value.developer)
    && value.stage === 'dev' && typeof value.environment === 'string' && /^dev-[0-9a-f]{4,32}$/.test(value.environment)
    && digest(value.deviceSha256)
    && typeof value.epoch === 'number' && Number.isSafeInteger(value.epoch) && value.epoch > 0
    && value.capability === 'preview-synthetic';
}

export function validPersonalRequest(value: unknown): value is PersonalRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { buildSha256, privateBridgeOrigin, ...scope } = value as Record<string, unknown>;
  return Object.hasOwn(value, 'buildSha256') && Object.hasOwn(value, 'privateBridgeOrigin')
    && digest(buildSha256) && privateOrigin(privateBridgeOrigin) && validPersonalScope(scope);
}

/** Compare synthetic records supplied by the caller. Neither record proves authority. */
export function checkPersonalPlan(input: unknown, now = Date.now()): PersonalStatus {
  const fail = (error: Problem): PersonalStatus => ({ format: 1, ok: false, canPair: false, error });
  if (!exact(input, ['format', 'request', 'review']) || input.format !== 1 || !validPersonalRequest(input.request)) return fail('invalid_plan');
  const { request, review } = input;
  if (review === null) return fail('owner_required');
  if (!exact(review, ['owner', 'decision', 'expiresAt', 'request']) || !personalId(review.owner)
    || !validPersonalRequest(review.request) || typeof review.expiresAt !== 'number' || !Number.isSafeInteger(review.expiresAt)
    || !Number.isSafeInteger(now)) return fail('invalid_plan');
  if (review.decision === 'revoked') return fail('revoked');
  if (review.decision !== 'approved' || review.owner === request.developer) return fail('owner_required');
  if (review.expiresAt <= now) return fail('expired');
  if (!isDeepStrictEqual(request, review.request)) return fail('changed_request');

  // Preserve data across builds. Rotate the credential namespace on each pairing epoch.
  const { installation, site, developer, environment, deviceSha256, epoch } = request;
  const scope = createHash('sha256').update(JSON.stringify([installation, site, developer, 'dev', environment, deviceSha256])).digest('hex');
  // Keep even the longest key name below PostgreSQL's 63-byte identifier limit.
  const name = 'pdev_' + scope.slice(0, 32);
  return { format: 1, ok: true, status: 'review_matches', canPair: false, stage: 'dev', environment,
    expiresAt: review.expiresAt, runtime: name, volume: name + '_data', credentials: name + '_keys_' + epoch,
    transport: 'private-mtls', preview: '127.0.0.1' };
}
