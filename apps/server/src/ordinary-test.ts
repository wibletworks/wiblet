// Ordinary plugins on one private Test stage, from the owner's decision to someone's use of it. It joins the signed record on Test to what
// the management database knows apart from it: how far that record goes, which plugins may run now, and who may use them.
// Trusted caller only. No route and no signing key: docs/plugins/ordinary-workflow.md.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import type { Pool } from 'pg';
import type { Answer, Who } from '../../bridge/src/ordinary/operate.ts';
import { Refusal } from '../../../internal/bridge/link.ts';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import { signedDecision, type Family } from '../../../internal/plugin/ordinary.mts';
import type { Fence } from '../../../internal/plugin/ordinary-fence.mts';
import { proveAgent } from './agents.ts';
import { draftsHost, sessionHost } from './database.ts';
import type { Session } from './identity.ts';
import { ordinaryLink, type Paired, type Witness } from './ordinary-link.ts';
import { ordinaryPackages, type Owner, type Review, type Sent } from './ordinary-packages.ts';
import type { OrdinarySigner } from './ordinary-signer.ts';
import { ordinaryLook, ordinaryUse } from './ordinary-use.ts';
import { ownerAdmission } from './test-off-supervisor.ts';

export interface OrdinaryTest extends Omit<Paired, 'witness'> {
  /** `draftsPool` of the management database, with ordinary-authority.sql in it. */
  drafts: Pool;
  /** From the enrolled signer, never from a request. */ ownerSpki: string;
}
export interface PluginGrant { id: string; plugin: string; actor: string; kind: Who['kind']; rights: Who['rights']; personal: boolean; sponsor: string; expires: string;
  /** False once the plugin was stopped or changed, or once this one or the owner who gave it lost their access. */ works: boolean }
export interface GrantRequest { plugin: string; actor: string; rights: Who['rights']; /** Whether answers may include what a visitor wrote about themselves. */ personal: boolean; /** 1 to 720. */ hours: number }

/** What one read is allowed under, while all of it is held. No record is in it. */
export type HeldLook = Awaited<ReturnType<typeof ordinaryLook>>['facts'] & {
  scope: Paired['scope']; who: Who;
  /** The person's session, or the agent's root person, client name and parent agent. */
  by: { session: string } | { sponsor: string; client: string; issuer: string | null };
  /** A changed grant always has another ID. */ grant: { id: string; expires: string };
  /** Who gave the grant and who allowed the plugin, with their credential epochs. Both are held too. */
  owners: { grant: { actor: string; epoch: string }; plugin: { actor: string; epoch: string } };
  /** The same transaction of the management database, which can only read here. It refuses once this step has ended. */ value: Value;
  /** Aborted after three seconds, or once the pairing is lost. */ signal: AbortSignal;
}
export type HeldRead = HeldLook & { once: string; page: Awaited<ReturnType<Awaited<ReturnType<typeof ordinaryLook>>['page']>> };
/** `request` asks for one page, in the exact text that `person` and `agent` take. A step must send nothing out itself: only what it gives back is safe
 *  to show, after everything was confirmed. */
export interface Reads {
  /** Reads no record and writes nothing down. */
  inspect<T>(id: string, request: string, use: (held: HeldLook) => Promise<T>): Promise<T>;
  read<T>(id: string, request: string, steps: {
    /** 24 characters of base64url. No other read can have it. */ once: string;
    /** Whether exactly this may be read. Asked before Test is asked for any record. Only `true` is a yes. */ approve(held: HeldLook): Promise<boolean>;
    use(held: HeldRead): Promise<T>;
  }): Promise<T>;
}

const no = () => new Refusal('plugin-owner', 'Only a current owner can change this, for someone who has access to this site and a plugin that is on.');
const yes = (answer: string | undefined) => { if (answer !== 't') throw no(); };

export function ordinaryTest({ drafts, ownerSpki, ...paired }: OrdinaryTest) {
  const place = JSON.stringify(paired.scope), { site } = paired.scope;
  const alone = async (statement: string, values: string[] = []) => (await drafts.query({ text: statement, values: [place, ...values], rowMode: 'array' })).rows[0]?.[0] as string | null | undefined;
  const witness: Witness = {
    async read() {
      const found = await alone('SELECT installation.read_plugin_witness($1)');
      if (!found) return null;
      const { turn, ...fence } = JSON.parse(found) as Fence & { turn: number };
      return { fence, turn };
    },
    keep: async fence => await alone('SELECT installation.keep_plugin_witness($1, $2)', [JSON.stringify(fence)]) === 't',
  };
  const all = { ...paired, witness }, link = ordinaryLink(all);

  // Each of these holds one of the pool's five connections while it asks for others, so no more than three run at once.
  // They go in rounds: the next three begin once all of these are done. PostgreSQL lets a new reader pass someone who waits to change that row,
  // so without a moment in which nobody holds it, signing out or ending an agent could wait for ever.
  const waiting: (() => void)[] = []; let running = 0, begun = 0;
  async function seat<T>(run: () => Promise<T>): Promise<T> {
    if (begun < 3 && !waiting.length) { begun++; running++; } else await new Promise<void>(next => waiting.push(next));
    try { return await run(); } finally {
      if (!--running) { const next = waiting.splice(0, 3); begun = running = next.length; for (const one of next) one(); }
    }
  }

  type Granted = Pick<HeldLook, 'who' | 'by' | 'owners'> & { grant: string; expires: string; /** The grant's end, or that of the session or agent if it is sooner. */ until: string };
  async function granted(value: Value, id: string, who: string, session: string | null, proof: string | null) {
    const found = await value('SELECT installation.hold_plugin_grant($1, $2, $3, $4, $5)', [place, id, who, session, proof] as string[]);
    if (!found) throw new Refusal('plugin-grant', 'You can’t use this plugin.');
    return JSON.parse(found) as Granted;
  }
  const over = () => new Refusal('plugin-grant', 'Your access ended meanwhile.');
  /** Everything here happens in the one transaction that holds the access, and what it gives leaves only after the commit. */
  function reading(host: Host, who: string, session: string | null, proof: string | null): Reads {
    type Held = { value: Value; look: Awaited<ReturnType<typeof ordinaryLook>>; grant: string; /** One step of the program, which can't take long or outlive its turn. */
      step<S, T>(run: (held: HeldLook & S) => Promise<T>, more: S): Promise<T> };
    const holding = <T>(id: string, request: string, run: (held: Held) => Promise<T>) => seat(() => host.transact(async value => {
      await value("SELECT set_config('transaction_timeout', '12s', true)", []);
      const { grant, expires, until, ...known } = await granted(value, id, who, session, proof), system = await value('SELECT (pg_control_system()).system_identifier', []);
      const look = await ordinaryLook({ ...all, ownerSpki, system: system! }, id, known.who, request);
      const got = await run({ value, look, grant, async step(run, more) {
        const late = new AbortController(), signal = AbortSignal.any([paired.signal, late.signal]), timer = setTimeout(() => late.abort(), 3000); let open = true;
        try {
          signal.throwIfAborted();
          const ended = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Refusal('plugin-closed', 'This read took too long, or the pairing with Test ended.')), { once: true }));
          return await Promise.race([run({ ...structuredClone({ ...look.facts, ...known, scope: paired.scope, grant: { id: grant, expires } }), ...more, signal,
            value: async (statement: string, values: string[]) => { if (!open) throw over(); return value(statement, values); } }), ended]);
        } finally { open = false; clearTimeout(timer); }
      } });
      if (await value('SELECT clock_timestamp() < $1::timestamptz', [until]) !== 't') throw over();
      paired.signal.throwIfAborted();
      return got;
    }));
    return {
      inspect: (id, request, use) => holding(id, request, async ({ value, step }) => { await value('SET TRANSACTION READ ONLY', []); return step(use, {}); }),
      read: (id, request, { once, approve, use }) => holding(id, request, async ({ value, look, grant, step }) => {
        if (typeof once !== 'string') throw over();
        await value('SAVEPOINT approving', []); await value('SET TRANSACTION READ ONLY', []);
        if (await step(approve, {}) !== true) throw new Refusal('plugin-closed', 'This read wasn’t approved.');
        await value('ROLLBACK TO SAVEPOINT approving', []); // It can write again, for the one line that has to be there before anything is shown.
        if (await value('SELECT installation.record_plugin_use($1, $2, $3)', [grant, look.facts.operation, once]) !== 't') throw over();
        await value('SET TRANSACTION READ ONLY', []);
        return step(use, { once, page: await look.page() });
      }),
    };
  }

  /** `admit` holds the session or the key, and the grant is held with it until Test has answered. */
  const using = (host: Host, who: string, session: string | null, proof: string | null) => (id: string, request: string): Promise<Answer> => seat(() =>
    ordinaryUse(all, use => host.transact(async value => {
      const held = await granted(value, id, who, session, proof), got = await use(held.who);
      const { operation } = JSON.parse(request) as { operation: string };
      if (await value('SELECT installation.record_plugin_use($1, $2)', [held.grant, operation]) !== 't') throw over();
      return got;
    }))(id, request));

  /** One owner, as their approval was authenticated. `signal` is also aborted when the signer or the session is lost. */
  function joined(session: Session, epoch: string, signal: AbortSignal = paired.signal, enrolled: Pick<Owner, 'until' | 'still'> = {}) {
    const owner = { ...all, signal: AbortSignal.any([paired.signal, signal]), drafts, ownerSpki, session, epoch, ...enrolled };
    const packages = ordinaryPackages(owner), { held } = ownerAdmission(owner, site), who = [session.actor, session.id];
    /** Looks first, because a change must not hide that the management database went back. And after, so that this folder knows of the change. */
    async function change<T>(run: (value: Value) => Promise<T>): Promise<T> {
      await link.steady();
      const got = await held.transact(run);
      await link.steady();
      return got;
    }
    const stop = (plugin: string) => change(async value => yes(await value('SELECT installation.stop_plugin($1, $2, $3, $4)', [place, ...who, plugin])));
    return { packages, held, who, change, stop };
  }
  function access(session: Session, epoch: string, signal?: AbortSignal) {
    const { packages, held, who, change, stop } = joined(session, epoch, signal);
    return {
      list: () => seat(packages.list),
      /** Closes a plugin at once, without the signing key. To use it again, turn it off and on. */
      stop: (plugin: string) => seat(() => stop(plugin)),
      grants: () => seat(() => held.transact(async value => {
        const found = await value('SELECT installation.read_plugin_grants($1, $2, $3)', [place, ...who]);
        if (!found) throw no();
        return JSON.parse(found) as PluginGrant[];
      })),
      /** Replaces what this one had for this plugin. */
      grant: (asked: GrantRequest) => seat(() => change(async value => {
        const made = await value('SELECT installation.grant_plugin($1, $2, $3, $4)', [place, ...who, JSON.stringify(asked)]);
        if (!made) throw no();
        return made;
      })),
      end: (grant: string) => seat(() => change(async value => yes(await value('SELECT installation.end_plugin_grant($1, $2, $3, $4)', [place, ...who, grant])))),
      /** After `plugin-paused`. It ends every permission, because nobody can tell which ones had ended. Turn each plugin off and on, and give access again. */
      renew: () => seat(async () => {
        await held.transact(async value => yes(await value('SELECT installation.renew_plugins($1, $2, $3, $4)', [place, ...who, String(link.turn())])));
        await link.inTurn(() => held.transact(() => link.seen(true)));
      }),
    };
  }

  async function keyed(header: string | undefined): Promise<[Host, string, null, string]> {
    const known = await proveAgent(drafts, header, site);
    if (!known?.live) throw new Refusal('plugin-grant', 'You can’t use this plugin.');
    return [draftsHost(drafts, async () => {}), known.agent, null, createHash('sha256').update(header!.slice('Bearer '.length)).digest('hex')];
  }

  return {
    /** For the Bridge's `on.allows`. True only while an owner's own yes to exactly this package and list of operations stands. */
    allows: async (plugin: Family): Promise<boolean> => !paired.signal.aborted && await alone('SELECT installation.plugin_allowed($1, $2)', [JSON.stringify(plugin)]) === 't',

    /** Who may use what, for an owner in a session that passed the authenticator. It needs no signature. */
    owner: (session: Session, epoch: string, signal?: AbortSignal) => access(session, epoch, signal),

    /** Every signed step, for an owner whose key is enrolled now. `signer` is that enrolment's own `ordinary(…)`. */
    signing(signer: OrdinarySigner) {
      if (signer.spki !== ownerSpki || !same(signer.scope, paired.scope)) throw no();
      const { change, stop, who, packages } = joined(signer.session, signer.epoch, signer.signal, { until: signer.expires, still: signer.approved });
      return {
        /** Show the owner what comes back. `approve` takes their signature on `message` once, and gives what `send` needs. */
        review: (wanted: Parameters<typeof packages.review>[0]) => seat(async () => {
          const review = await packages.review(wanted), { approve } = await signer.review(review.message);
          return { ...review, approve };
        }),
        /** Only what this enrolment approved. If the answer is lost, send the same two again. Every step but turning on first stops the plugin, so it is closed even if Test never hears of it. */
        send: ({ message, files }: Pick<Review, 'message' | 'files'>, signature: string): Promise<Sent> => seat(async () => {
          if (!await signer.approved(message, signature)) throw new Refusal('plugin-owner', 'That isn’t the last thing the owner approved for this plugin.');
          const d = signedDecision(message, signature, ownerSpki), on = d.action === 'turn-on';
          if (on) {
            const here = (await packages.list()).find(plugin => plugin.id === d.id);
            if (here?.digest !== d.digest || here.state === 'on' && here.revision !== d.revision + 1) throw new Refusal('plugin-owner', 'This isn’t the package that is installed and off.');
            const { publisher, id, version, digest, allows } = d;
            // Once it is on, its yes was given. If that was taken away since, an old approval doesn't give it back.
            if (here.state !== 'on') await change(async value => yes(await value('SELECT installation.allow_plugin($1, $2, $3, $4)', [place, ...who, JSON.stringify({ publisher, id, version, digest, instance: here.instance, allows })])));
          } else if (d.revision > 0) await stop(d.id);
          let sent: Sent;
          try { sent = await packages.send({ message, files }, signature); } catch (error) { if (on) await stop(d.id); throw error; }
          // An old review answers as it did then. It turns nothing on again.
          if (on && sent.is === 'done') {
            const { receipt } = sent, now = (await packages.list()).find(plugin => plugin.id === d.id);
            if (now?.state !== 'on' || now.revision !== receipt.revision) await stop(d.id);
          }
          return sent;
        }),
      };
    },

    /** The one way in, for a page. The same text `{"operation":"…","input":{…}}` as an agent sends. */
    person: (session: Session) => using(sessionHost(drafts, session), session.actor, session.id, null),
    /** The same for an agent, from its own key. */
    agent: async (header: string | undefined) => using(...await keyed(header)),
    /** Held pages, for a program on this side that draws them: docs/plugins/ordinary-workflow.md. A person and an agent get the same. */
    personReads: (session: Session) => reading(sessionHost(drafts, session), session.actor, session.id, null),
    agentReads: async (header: string | undefined) => reading(...await keyed(header)),
  };
}
