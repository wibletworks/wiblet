import { createHash, randomBytes } from 'node:crypto';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import type { Session } from './identity.ts';
import { ownerLineage } from './owner-lineage.ts';

type Action = 'issue' | 'rotate' | 'revoke';
type Selection = Readonly<{ site: string; human: string; caller: string; action: Action; operationId: string; target?: string; command: string }>;
/** Installation-owned. Both methods run inside the existing transaction. Recheck
 * the authenticated generation, current client and task limits. Stage only private
 * custody with rollback, never an outbound delivery or a tool result. */
export interface AgentCustody {
  current(value: Value, selection: Selection): Promise<boolean>;
  stage(value: Value, selection: Selection & { target: string }, token: string): Promise<boolean>;
}
type Caller = { session: Pick<Session, 'id' | 'actor'> } |
  { agent: string; human: string; custody: AgentCustody };
type Request = Record<string, unknown>;
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/.test(v);
const exact = (r: Request, keys: string[]) => Object.keys(r).length === keys.length && keys.every(k => Object.hasOwn(r, k));
const plain = (v: unknown): v is Request => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
// Call once in each draft transaction after the queue, using the same credential
// already proved by the transport. The shared lock serializes with replacement.
export class RetiredProof extends Error {}
export function credentialHost(database: Host, agent: string, token: string): Host {
  if (!/^wiblet_agent_[\w-]{43}$/.test(token)) throw new RetiredProof();
  const proof = hash(token);
  return {
    transact: run => database.transact(async value => {
      if (await value('SELECT hold_agent_proof($1,$2)',[agent,proof]) !== 't') throw new RetiredProof();
      return run(value);
    }),
  };
}

class Refusal extends Error {
  constructor(status: 'denied' | 'repeated' = 'denied') { super(); this.status = status; }
  readonly status: 'denied' | 'repeated';
}

function issueInput(r: Request) {
  if (typeof r.client !== 'string' || !/^[^\p{C}\p{Zl}\p{Zp}]{1,100}$/u.test(r.client) ||
      !/[\p{L}\p{N}]/u.test(r.client)) return;
  const hours = r.hours === 'never' ? 0 :
    typeof r.hours === 'number' && Number.isInteger(r.hours) && r.hours >= 1 && r.hours <= 720 ? r.hours : null;
  if (hours === null) return;
  if (exact(r, ['client','operationId','hours','preset']) && r.preset === 'owner-v1')
    return { client: r.client, hours, scope: { preset: r.preset, whole: true, collections: [], entries: [],
      saves: true, adds: true, private: true, activity: true } };
  const reach = r.reach;
  if (!exact(r, ['client','operationId','hours','reach']) || !plain(reach) ||
      !exact(reach, ['whole','collections','entries','saves','adds','private']) ||
      ![reach.whole,reach.saves,reach.adds,reach.private].every(v => typeof v === 'boolean') ||
      ![reach.collections,reach.entries].every(a => Array.isArray(a) && a.length <= 500 &&
        a.every(x => typeof x === 'string' && x.length > 0 && x.length <= 200 && !/[\0\p{Surrogate}]/u.test(x)))) return;
  return { client: r.client, hours, scope: structuredClone(reach) };
}

export function credentialCommand(action: Action, raw: unknown) {
  if (!plain(raw) || !id(raw.operationId)) return;
  const issue = action === 'issue' ? issueInput(raw) : undefined;
  const target = action !== 'issue' && id(raw.target) ? raw.target : undefined;
  const generation = raw.generation;
  if (action === 'issue' ? !issue : !target || (action === 'revoke' ? !exact(raw,['target','operationId']) :
    !exact(raw,['target','operationId','generation']) || typeof generation !== 'string' ||
    !/^(0|[1-9][0-9]{0,18})$/.test(generation) || BigInt(generation) >= 9223372036854775807n))
    return;
  return { issue, target, generation, operationId: raw.operationId };
}

/** Bind only after ordinary admission. No actor, recipient or client routing comes
 * from the command. The human response is for the private one-time screen only. */
export function installedCredentials(host: Host, site: string, caller: Caller) {
  const human = 'session' in caller ? caller.session.actor : caller.human;
  const actor = 'session' in caller ? human : caller.agent;
  const session = 'session' in caller ? caller.session.id : null;
  const custody = 'custody' in caller ? caller.custody : null;
  if ('session' in caller ? 'agent' in caller || 'custody' in caller || !session : !custody || !actor || actor === human)
    throw new Error('Missing or ambiguous credential admission');
  async function execute(action: Action, raw: unknown) {
    const parsed = credentialCommand(action,raw);
    if (!parsed) return { status: 'invalid' } as const;
    const { issue, target, generation, operationId } = parsed;
    const command = JSON.stringify(issue ?? (action === 'rotate' ? { target, generation } : { target }));
    const selection = Object.freeze({ site, human, caller: actor, action, command, operationId,
      ...(target ? { target } : {}) });
    try {
      return await host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '5s', true)", []);
        async function admitted() {
          if (!human || !site || await value('SELECT installation.site()', []) !== site) throw new Refusal();
          if (custody) {
            if (!actor || actor === human || !await ownerLineage(value, site, human, actor) ||
                await custody.current(value, selection) !== true) throw new Refusal();
          } else if (!session || await value('SELECT identity.hold_agent_session($1,$2)', [session,human]) !== 't') throw new Refusal();
          const epochs = await value('SELECT hold_credential_owner($1,$2)', [site,human]);
          if (!epochs || !/^[1-9]\d*:[1-9]\d*$/.test(epochs)) throw new Refusal();
          return epochs;
        }
        const initial = await admitted();
        const token = action === 'revoke' ? '' : 'wiblet_agent_' + randomBytes(32).toString('base64url');
        let grant = target;
        if (issue) {
          await value("SELECT set_config('wiblet.issuing_agent',$1,true)", [custody ? actor : '']);
          grant = await value('SELECT let_in($1,$2,$3,$4::jsonb,$5::int,$6)',
            [site,human,issue.client,JSON.stringify(issue.scope),String(issue.hours),hash(token)]);
          await value("SELECT set_config('wiblet.issuing_agent','',true)", []);
          if (!grant || grant === 'denied' || grant === 'invalid') throw new Refusal();
          if (await value('SELECT claim_issue($1,$2,$3,$4)', [site,actor,selection.operationId,grant]) !== 't')
            throw new Refusal('repeated');
        } else if (action === 'rotate') {
          const sponsor = await value('SELECT sponsor FROM delegations WHERE actor=$1 AND site=$2', [grant!,site]);
          if (sponsor !== human) throw new Refusal();
          const status = await value('SELECT replace_agent_token($1,$2,$3,$4,$5::bigint,$6,$7)',
            [site,human,actor,grant!,String(generation),selection.operationId,hash(token)]);
          if (status !== 'rotated') throw new Refusal(status === 'repeated' ? status : 'denied');
        } else if (await value('SELECT end_agent($1,$2,$3)', [site,human,grant!]) !== 'ended') throw new Refusal();
        if (!grant) throw new Refusal();
        if (await value('SELECT record_credential_event($1,$2,$3,$4,$5,$6)',
          [site,human,actor,selection.operationId,action,grant]) !== 't') throw new Refusal('repeated');
        if (issue && 'preset' in issue.scope) {
          const granted = await ownerLineage(value, site, human, grant);
          if (!granted || granted.links.at(-1)?.issuer !== (custody ? actor : null)) throw new Refusal();
        }
        if (custody && token && await custody.stage(value, { ...selection, target: grant }, token) !== true) throw new Refusal();
        if (initial !== await admitted()) throw new Refusal();
        if (!token) return { status: 'ended' } as const;
        const expiresAt = await value(`SELECT CASE WHEN isfinite(expires_at) THEN
          to_char(expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') ELSE 'never' END
          FROM delegations WHERE actor=$1 AND site=$2 AND sponsor=$3 AND expires_at>clock_timestamp()
          AND ($4='' OR issuer=$4)`, [grant,site,human,issue && custody ? actor : '']);
        if (!expiresAt || (expiresAt !== 'never' && !Number.isFinite(Date.parse(expiresAt)))) throw new Refusal();
        return { status: issue ? 'issued' : 'rotated', id: grant, expiresAt, ...(custody ? {} : { token }) } as const;
      });
    } catch (error) {
      if (error instanceof Refusal) return { status: error.status };
      throw error;
    }
  }
  return Object.freeze({
    issue: (raw: unknown) => execute('issue',raw),
    rotate: (raw: unknown) => execute('rotate',raw),
    revoke: (raw: unknown) => execute('revoke',raw),
  });
}
