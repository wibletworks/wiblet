// A single committed winning add before any worker claim. No production reader or restore entry point.
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import { pinnedBlob } from './plugin-dispatch-pins.ts';
import type { DispatchSource } from './plugin-dispatch-stage.ts';

const recovery = '02225a1c38f603e220d6a1d38180272688165918';
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Unconfirmed versioned dispatch cut');
}

const labels = ['attempts', 'plugin_ops.attempts', 'plugin_ops.records', 'plugin_ops.journal',
  'forms.enquiry', 'notice_trial.decisions', 'job_trial.jobs', 'dispatch_trial.notice_dispatch'];
type Identity = { stage: 'test'; name: string; epoch: number };

// Use the pinned sender, receiver and owner unchanged. The generic owner verifies only the visitor subset.
export async function sealCut(identity: Identity, rows: string[]) {
  check(identity.stage === 'test' && rows.length === labels.length &&
    rows.every(row => typeof row === 'string' && Buffer.byteLength(row) <= 262144));
  const root = mkdtempSync(join(tmpdir(), 'dispatch-cut-'));
  try {
    for (const path of ['apps/bridge/recovery/owner.ts', 'apps/bridge/recovery/receiver.ts',
      'apps/bridge/recovery/forms.ts', 'apps/bridge/recovery/forms-upgrade.ts', 'apps/bridge/recovery/restore-sql.ts',
      'apps/bridge/src/folder.ts', 'apps/bridge/src/replay-plan.ts', 'internal/bridge/link.ts',
      'internal/bridge/private.ts', 'internal/bridge/post.ts', 'internal/publishing/delivery.ts']) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, pinnedBlob(path, recovery), { flag: 'wx' });
    }
    const load = (path: string) => import(pathToFileURL(join(root, path)).href);
    const { newPair } = await load('internal/bridge/link.ts');
    const { offerForOwner, ownerFingerprint, verifyOwnerCopy } = await load('apps/bridge/recovery/owner.ts');
    const { stageInterval, stagedPosition, sourceOf, retainedIntervals } = await load('apps/bridge/recovery/receiver.ts');
    const { describeCopy } = await load('apps/bridge/src/replay-plan.ts');
    const bridge = newPair(), admin = newPair(), generation = randomUUID();
    const self = { ...identity, generation, key: bridge, admin: admin.public };
    const peer = { ...identity, generation, key: admin, bridge: bridge.public };
    const reader = { ...peer, key: { public: admin.public } };
    const keys = generateKeyPairSync('rsa', { modulusLength: 3072 });
    const fingerprint = ownerFingerprint(keys.publicKey);
    const owner = { fingerprint, key: keys.privateKey };
    const retained = rows.map((row, i) => [labels[i]!, row]);
    for (const records of [retained.slice(0, 1), retained]) {
      const folder = mkdtempSync(join(root, 'retained-'));
      const id = randomUUID();
      const copy = describeCopy(sourceOf(bridge.public), { mark: { ...identity, id }, previous: null,
        records, bytes: Buffer.byteLength(records.flat().join('')) }, null);
      const packet = offerForOwner(self, { fingerprint, key: keys.publicKey }, copy, null);
      const tip = stageInterval(folder, peer, null, packet);
      check(stagedPosition(self, packet, tip).digest === copy.manifest.digest);
      const reopened = retainedIntervals(folder, reader, tip);
      check(reopened.length === 1 && isDeepStrictEqual(reopened[0].header.manifest, copy.manifest) &&
        reopened[0].sealed.equals(packet.sealed));
      if (records.length === 1) {
        const plan = verifyOwnerCopy(folder, reader, owner, id, tip);
        check(plan.rows === 1 && plan.dispatch === false && plan.intervals[0].digest === copy.manifest.digest);
      } else {
        // The existing generic planner must never interpret the outbox as visitor history.
        let refused = false;
        try { verifyOwnerCopy(folder, reader, owner, id, tip); }
        catch { refused = true; }
        check(refused);
      }
    }
    return { sealed: retained.length, verifiedVisitorRows: 1, restored: false, dispatch: false };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

export async function readCut(db: PoolClient, { pins, key, receipt, job, generation }: DispatchSource) {
  const { scope, setup, source } = pins;
  const { name, stage, site, epoch } = scope;
  const { pin, candidate, schema } = setup.scope;
  check(stage === 'test' && pin.digest === 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341');
  const namespace = 'p_test_' + hash(name + ':' + pin.digest).slice(0, 40);
  check(namespace === setup.adapter.namespace);
  const relation = namespace + '.enquiry';
  const tables = labels.map(label => label === 'attempts' ? 'live.attempts' : label === 'forms.enquiry' ? relation : label);
  // Refuse contention. No writes may race either the join or the separate singleton checks.
  await db.query('LOCK TABLE provider_trial.policy, notice_trial.policy, live.bridge, job_trial.binding, ' +
    'plugin_ops.current_release, ' + tables.join(', ') + ' IN SHARE MODE NOWAIT');
  for (const table of tables) check((await db.query('SELECT FROM ' + table + ' LIMIT 2')).rowCount === 1);
  const result = await db.query(`SELECT row_to_json(a)::text AS visit, row_to_json(p)::text AS storage,
      row_to_json(r)::text AS mapping, row_to_json(j)::text AS audit, row_to_json(e)::text AS enquiry,
      row_to_json(n)::text AS notice, row_to_json(q)::text AS payload, row_to_json(d)::text AS ticket,
      n.decision, q.request
    FROM live.attempts a JOIN plugin_ops.attempts p ON p.receipt=a.receipt
      JOIN plugin_ops.journal j ON j.receipt=a.receipt AND j.visitor_receipt=a.receipt AND j.plugin=p.plugin
      JOIN plugin_ops.records r ON r.ref=j.ref AND r.plugin=j.plugin AND r.operation=j.operation
      JOIN ${relation} e ON e._number=r.number AND e.form=a.form
      JOIN plugin_ops.current_release c ON c.plugin=r.plugin AND c.binding=j.binding
        AND c.generation=j.generation AND c.candidate=j.candidate
      JOIN notice_trial.decisions n ON n.receipt=a.receipt AND n.job=j.job AND n.status=j.notice
      JOIN job_trial.jobs q ON q.key=n.job JOIN dispatch_trial.notice_dispatch d ON d.job=q.key AND d.receipt=a.receipt::text
      JOIN notice_trial.policy w ON w.site=c.site AND w.generation=j.notice_generation AND w.external
    WHERE a.key=$1 AND a.receipt=$2 AND j.job=$3 AND j.notice_generation=$4 AND c.site=$5 AND c.stage='test'
      AND c.database_id=$6 AND c.package=$7 AND c.candidate=$8 AND c.schema_digest=$9 AND c.generation=$10
      AND c.binding=$11 AND r.digest=$12 AND d.source=$13 AND c.enabled AND c.plugin='forms'
      AND j.actor='visitor' AND j.operation='forms.send' AND a.act=j.operation AND NOT a.rush
      AND p.result='added' AND r.target='enquiry' AND e.form='question' AND e._version=1
      AND n.status='queued' AND q.state='waiting' AND q.kind='external' AND q.tries=0
      AND d.state='ready' AND d.revision=1 AND d.attempts=0 AND d.created=q.scheduled
      AND a.xmin=j.writer::xid AND p.xmin=a.xmin AND r.xmin=a.xmin AND j.xmin=a.xmin
      AND e.xmin=a.xmin AND n.xmin=a.xmin AND q.xmin=a.xmin AND d.xmin=a.xmin`,
  [key, receipt, job, generation, site, name, pin.digest, candidate, schema, setup.scope.generation,
    setup.adapter.binding, setup.digest, JSON.stringify([site, stage, name, epoch])]);
  check(result.rowCount === 1);
  const row = result.rows[0];
  const event = { site, stage, consumer: { ...pin, contract: 1 }, event: receipt, job };
  const selected = await pins.api.recheckIn(db, event, true, row.decision);
  check(selected && selected.generation === generation && source.database === name &&
    pins.mockProvider.prepare(selected, 'sender@example.invalid', 'desk@example.invalid') === row.request);
  return [row.visit, row.storage, row.mapping, row.audit, row.enquiry, row.notice, row.payload, row.ticket] as string[];
}
