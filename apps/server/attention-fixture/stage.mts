// One invented Test stage for the review queue, made by the Bridge's own SQL, admission and recorder. No mail leaves it:
// the provider is a capture that either answers or stays silent, and silence is what makes a job unknown.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Client } from 'pg';
import { forms111, storeFormsReceiptIn } from '../../bridge/src/forms-receipt.ts';
import { noticeLinkIn, providerRecorder } from '../../../internal/plugin/provider-journal.mts';
import type { NoticePin } from '../src/attention-host/bridge.ts';

// Loaded by address: neither is written for this workspace's stricter types.
const load = (path: string) => import(new URL('../../../' + path, import.meta.url).href);
const { example } = await load('tools/provider-stage/fixture.mjs'), { resendTestCapture } = await load('internal/plugin/resend-test-capture.mts');
const sql = (path: string) => readFileSync(new URL('../../bridge/' + path, import.meta.url), 'utf8');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const generation = 9;

/** Gives a new, empty `wiblet_test` its Bridge tables, then what the stage's operator would have approved.
 * `db` is the stage's administrator. */
export async function openStage(db: Client) {
  const world = example(true), { scope, booking, target, authorize, state, value } = world, { source } = scope;
  const binding = hash('binding'), layout = hash('layout'), now = Date.now();
  const area = 'p_test_' + hash(source.name + ':' + forms111.digest).slice(0, 40);
  for (const file of ['src/live.sql', 'recovery/jobs.sql', 'recovery/provider-stage.sql', 'recovery/provider-journal.sql',
    'src/plugin-operations.sql', 'recovery/forms-receipt.sql']) await db.query(sql(file));
  await db.query(`CREATE SCHEMA ${area}; CREATE TABLE ${area}.enquiry(_number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    _version bigint NOT NULL DEFAULT 1, form text NOT NULL, state text NOT NULL, "from" text NOT NULL, message text NOT NULL)`);
  await db.query("INSERT INTO live.bridge(stage,name) VALUES('test',$1)", [source.name]);
  // Keeper makes this one while it prepares a package. Only these two columns are read here.
  await db.query('CREATE SCHEMA plugin_control; CREATE TABLE plugin_control.prepared(plugin text PRIMARY KEY, layout text NOT NULL)');
  await db.query(sql('src/installed-visitor.sql'));
  await db.query("INSERT INTO job_trial.binding(stage,name,epoch) VALUES('test',$1,$2)", [source.name, source.epoch]);
  await db.query("INSERT INTO notice_trial.policy(installation,site,stage,name,epoch) VALUES($1,$2,'test',$3,$4)",
    [scope.installation, scope.site, source.name, source.epoch]);
  await db.query('INSERT INTO live.policy(number,fresh,wall,up,boot,open) VALUES($1,300,$2,1000,$3,$4)',
    [booking.policy, now, 'fixture', { question: { to: 'forms.send' } }]);
  await db.query(`INSERT INTO plugin_ops.current_release(plugin,site,stage,database_id,generation,candidate,package,schema_digest,layout,binding,enabled)
    VALUES('forms',$1,'test',$2,$3,$4,$5,$6,$7,$8,true)`,
  [scope.site, source.name, generation, booking.release, forms111.digest, hash('schema'), layout, binding]);
  await db.query("INSERT INTO plugin_control.prepared VALUES('forms',$1)", [layout]);
  await db.query("INSERT INTO plugin_ops.grants VALUES('forms',$1,'visitor',now()+interval '1 hour',true)", [generation]);
  await db.query(`INSERT INTO form_receipts.intake(plugin,generation,decision,candidate,policy,build,nonce,expires)
    VALUES('forms',$1,$2,$3,$4,$5,$6,$7)`,
  [generation, { scope: { installation: scope.installation, epoch: source.epoch, site: scope.site, database: source.name, stage: 'test', owner: booking.owner } },
    booking.release, booking.policy, hash('build'), randomUUID(), booking.expires]);

  async function within<T>(run: () => Promise<T>) {
    await db.query('BEGIN');
    try { const result = await run(); assert.equal((await db.query('COMMIT')).command, 'COMMIT'); return result; }
    catch (error) { await db.query('ROLLBACK'); throw error; }
  }
  const settings = (action: string, expected?: string) => within<{ revision: string }>(() => world.operation(db, action, expected));
  const ready = await settings('configure', (await settings('status')).revision);
  await settings('select', ready.revision);
  const clock = () => ({ wall: Date.now(), up: 1000 + Date.now() - now, boot: 'fixture' });

  /** A visitor's message, as the Forms writer stores it. The job is waiting. */
  async function receive(message = 'Synthetic question') {
    const receipt = randomUUID(), key = randomUUID(), ref = randomUUID(), { form, digest, revision, policy, release, expires } = booking;
    const fields = { from: 'visitor@example.invalid', message };
    const saved = await within(async () => {
      const at = (await db.query(`INSERT INTO live.attempts(form,key,receipt,seal,sealed_by,act,rush) VALUES($1,$2,$3,$4,'fixture','forms.send',false)
        RETURNING at`, [form, key, receipt, randomBytes(32)])).rows[0].at;
      const stored = await storeFormsReceiptIn(db as never, { form, digest, key, from: null, fields } as never,
        { form, receipt, rush: false, at: at.toISOString() } as never, { kind: 'add', target: 'enquiry', cells: { form, state: 'new', ...fields } },
        { scope, release, activation: generation, policy, revision, form, digest, expires, notification: { value, target, authorize },
          withdrawn: state.controller.signal, current: () => state.valid, clock: Date.now,
          reopenIn: async () => ({ management: state.stage, stage: state.stage }),
          async insertIn() {
            const { rows } = await db.query(`INSERT INTO ${area}.enquiry(form,state,"from",message) VALUES($1,'new',$2,$3) RETURNING _number::text AS number`, [form, fields.from, message]);
            await db.query("INSERT INTO plugin_ops.records VALUES('forms','enquiry',$1,$2,$3,'forms.send','new',$4,$5)", [rows[0].number, ref, digest, hash('comparison'), Date.now()]);
            return { ref, number: rows[0].number };
          } });
      const link = await noticeLinkIn(db as never, stored);
      await db.query(`INSERT INTO plugin_ops.journal(receipt,visitor_receipt,plugin,binding,generation,candidate,authority,actor,operation,ref,notice,job,notice_generation)
        VALUES($1,$1,'forms',$2,$3,$4,'visitor','visitor','forms.send',$5,$6,$7,$8)`, [receipt, binding, generation, release, ref, stored.status, link.job, link.noticeGeneration]);
      return { ...stored, job: link.job! };
    });
    assert.equal(saved.status, 'queued');
    return saved;
  }
  const claim = (job: string) => { const at = clock(); return within(async () => {
    assert.equal((await db.query("UPDATE job_trial.jobs SET state='claimed',revision=2,tries=1,due=NULL,wall=$2,up=$3,boot=$4 WHERE key=$1 AND state='waiting'", [job, at.wall, at.up, at.boot])).rowCount, 1);
    return { stage: 'test' as const, name: source.name, key: job, revision: 2, tries: 1, kind: 'external' as const, state: 'claimed' as const, since: at };
  }); };
  /** `answers` false is a provider that took the message and said nothing. */
  async function send(job: string, answers: boolean) {
    const held = await claim(job);
    const { capture, requests } = resendTestCapture(scope.site, booking.generation, booking.route, answers ? [{ status: 200, body: { id: randomUUID() } }] : []);
    const run = providerRecorder(scope, { capture, transport: 'test-recorder', clock,
      transact: (_key, use) => within(() => use({ db: db as never, authorize, target: { ...target, action: 'pending' }, value, current: async () => state.valid } as never)) });
    assert.equal(await run(held as never), answers ? 'recorded' : 'unknown');
    assert.equal(requests().length, 1);
  }
  /** What a trusted pairing host would hold for one receipt. No visitor or client supplies any of it. */
  const pin = (saved: { receipt: string; ref: string }): NoticePin => ({
    target: { installation: scope.installation, workspace: 'local', site: scope.site, stage: 'test', destination: hash('destination'), resource: randomUUID() },
    name: source.name, epoch: String(source.epoch), receipt: saved.receipt, ref: saved.ref, releaseAlias: randomUUID(), bindingAlias: randomUUID(),
    releaseDigest: hash(booking.release), bindingDigest: hash(binding), providerDigest: world.provider.digest, handler: 1, authorityEpoch: '1', expires: Date.now() + 3_600_000,
  });
  return { receive, claim, send, pin };
}
