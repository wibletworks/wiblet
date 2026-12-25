// Host-only trial. The caller owns one READ COMMITTED transaction and must roll it
// back on any error. Host callbacks lock and authenticate evidence on that client.
type Db = { query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
type Definition = { form: string; digest: string; fields: string[] };
type Release = { site: string; stage: 'dev'|'test'|'production'; database: string; epoch: number;
  plugin: string; pin: string; generation: number; candidate: string; binding: string };
type Edit = Definition & { revision: number; alerts: boolean };
type Approval = { generation: number; approval: string };
type Grant = { route?: Approval; actor: string; expires: number; release: Release; edit: Edit };
type Host = {
  // Re-derive definitions from authenticated, validated build bytes, never UI input.
  reviewed(db: Db, release: Release): Promise<Definition[]>;
  owner(db: Db, release: Release, edit: Edit): Promise<Grant>;
  reader(db: Db, release: Release, form: string, digest: string):
    Promise<{ actor: string; release: Release; expires: number; form: string; digest: string }>;
  // Return only a locked, current, owner-approved opaque mapping for this exact request.
  route(db: Db, release: Release, form: string, digest: string): Promise<
    (Approval & { release: Release; form: string; digest: string }) | undefined>;
};
type Row = Edit & { retired: boolean; routeGeneration: number; approval: string | null };
type Event = { receipt: string; form: string; digest: string; eligible: boolean };
const hash = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
const id = (v: unknown) => typeof v === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(v) && !['constructor','prototype'].includes(v);
const positive = (v: number) => Number.isSafeInteger(v) && v > 0;
function check(ok: unknown): asserts ok { if (!ok) throw Error('Stage form policy unavailable or changed.'); }
function exact(o: object, keys: string) {
  const names = keys.split(' ');
  check(o && Object.keys(o).length === names.length && names.every(k => Object.hasOwn(o,k)));
}
function selection(keys: string[], allowed?: string[]) {
  check(Array.isArray(keys) && keys.length <= 50 && keys.length === new Set(keys).size);
  for (const k of keys) check(id(k) && k.length <= 60 && k !== 'wiblet-key' && (!allowed || allowed.includes(k)));
  return [...keys];
}
function definitions(items: Definition[]) {
  check(Array.isArray(items) && items.length <= 128 && new Set(items.map(d => d.form)).size === items.length &&
    new Set(items.map(d => d.digest)).size === items.length);
  return items.map(d => {
    exact(d, 'form digest fields');
    check(id(d.form) && hash(d.digest) && d.fields.length);
    return { form: d.form, digest: d.digest, fields: selection(d.fields) };
  });
}
function same(a: Release, b: Release) {
  return (Object.keys(a) as (keyof Release)[]).every(k => a[k] === b[k]);
}
async function one(db: Db, sql: string, args: unknown[]) {
  const { rows } = await db.query(sql, args);
  check(rows.length === 1);
  return rows[0]!;
}

export function stageFormPolicy(input: Release, host: Host) {
  const r = Object.freeze({ ...input });
  exact(r, 'site stage database epoch plugin pin generation candidate binding');
  check(id(r.site) && id(r.plugin) && ['dev','test','production'].includes(r.stage) && uuid(r.database)
    && hash(r.pin) && hash(r.binding) && /^sha256:[a-f0-9]{64}$/.test(r.candidate) && positive(r.generation) && positive(r.epoch));
  const identity = [r.plugin, r.generation, r.site, r.stage, r.database, r.epoch, r.pin, r.candidate, r.binding];

  async function lock(db: Db) {
    await one(db, `SELECT 1 FROM plugin_ops.current_release c
      JOIN live.bridge l ON l.stage=c.stage AND l.name=c.database_id
      JOIN job_trial.binding b ON b.stage=l.stage AND b.name=l.name
      WHERE c.plugin=$1 AND c.generation=$2 AND c.site=$3 AND c.stage=$4 AND c.database_id=$5
        AND b.epoch=$6 AND b.restored_from IS NULL AND c.package=$7 AND c.candidate=$8 AND c.binding=$9
        AND c.enabled AND c.high_water<=floor(extract(epoch FROM clock_timestamp())*1000)
        AND current_database()='wiblet_'||c.stage
      FOR UPDATE OF c FOR SHARE OF l,b`, [...identity]);
    return definitions(await host.reviewed(db, r));
  }
  async function latest(db: Db) {
    const { rows } = await db.query(`SELECT DISTINCT ON (form) form,digest,fields,revision,retired,alerts,route_generation,approval
      FROM form_policy_trial.history WHERE plugin=$1 ORDER BY form,revision DESC`, [r.plugin]);
    const map = new Map<string, Row>();
    for (const row of rows) {
      const revision = Number(row.revision), routeGeneration = Number(row.route_generation);
      check(positive(revision) && Number.isSafeInteger(routeGeneration) && routeGeneration >= 0 && id(row.form) && hash(row.digest));
      map.set(row.form as string, { form: row.form as string, digest: row.digest as string, fields: selection(row.fields as string[]),
        revision, retired: row.retired as boolean, alerts: row.alerts as boolean, routeGeneration, approval: row.approval as string | null });
    }
    return map;
  }
  async function append(db: Db, item: Row, actor: string | null, expires: number | null) {
    check(positive(item.revision));
    await one(db, `INSERT INTO form_policy_trial.history
      (plugin,generation,form,revision,digest,retired,fields,alerts,route_generation,approval,actor)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11
      WHERE ($12::bigint IS NULL OR $12>floor(extract(epoch FROM clock_timestamp())*1000))
        AND $4::bigint=1+COALESCE((SELECT max(revision) FROM form_policy_trial.history WHERE plugin=$1 AND form=$3),0)
      RETURNING revision`, [r.plugin,r.generation,item.form,item.revision,item.digest,item.retired,item.fields,item.alerts,
        item.routeGeneration,item.approval,actor,expires]);
  }
  // Run in the release change transaction. No receipt, record or job is rewritten.
  async function migrateIn(db: Db, previous: number) {
    const forms = await lock(db);
    check(Number.isSafeInteger(previous) && previous >= 0 && r.generation > previous);
    const before = await latest(db);
    if (previous) {
      const last = await one(db,`SELECT definitions FROM form_policy_trial.catalogue
        WHERE plugin=$1 AND generation=$2`,[r.plugin,previous]);
      for (const form of definitions(last.definitions as Definition[])) {
        const row = before.get(form.form);
        check(row && !row.retired && row.digest === form.digest);
        const next = forms.find(f => f.digest === form.digest);
        if (next) check(next.form === form.form && JSON.stringify(next.fields) === JSON.stringify(form.fields));
      }
    } else check(!before.size);
    await one(db, `INSERT INTO form_policy_trial.catalogue
      (plugin,generation,site,stage,database_id,epoch,package,candidate,binding,definitions)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb
      WHERE NOT EXISTS (SELECT FROM form_policy_trial.catalogue WHERE plugin=$1 AND
        (site<>$3 OR stage<>$4 OR database_id<>$5 OR epoch<>$6))
      AND $11::bigint=COALESCE((SELECT max(generation) FROM form_policy_trial.catalogue WHERE plugin=$1),0)
      RETURNING generation`, [...identity,JSON.stringify(forms),previous]);
    for (const item of forms) {
      const old = before.get(item.form);
      if (old?.digest === item.digest && !old.retired) {
        // Carry only the field ceiling. Alerts need fresh approval for the new release.
        selection(old.fields, item.fields);
      }
      await append(db, { ...item, fields: old && !old.retired && old.digest === item.digest ? old.fields : [],
        retired: false, alerts: false, revision: (old?.revision ?? 0)+1, routeGeneration: old?.routeGeneration ?? 0,
        approval: null }, null, null);
      before.delete(item.form);
    }
    for (const old of before.values()) if (!old.retired) await append(db, { ...old, fields: [], retired: true,
      revision: old.revision+1, alerts: false, approval: null }, null, null);
  }
  async function current(db: Db, form: string, digest: string) {
    const forms = await lock(db);
    const definition = forms.find(d => d.form === form && d.digest === digest);
    check(definition);
    await one(db, `SELECT 1 FROM form_policy_trial.catalogue WHERE plugin=$1 AND generation=$2 AND site=$3
      AND stage=$4 AND database_id=$5 AND epoch=$6 AND package=$7 AND candidate=$8 AND binding=$9
      AND definitions=$10::jsonb AND generation=(SELECT max(generation) FROM form_policy_trial.catalogue WHERE plugin=$1)
      AND EXISTS(SELECT FROM form_policy_trial.history WHERE plugin=$1 AND generation=$2 AND form=$11)`,
      [...identity,JSON.stringify(forms),form]);
    const item = (await latest(db)).get(form);
    check(item && !item.retired && item.digest === digest);
    selection(item.fields,definition.fields);
    return { item, definition };
  }
  async function route(db: Db, item: Row) {
    const result = await host.route(db,r,item.form,item.digest);
    if (result && same(r,result.release) && item.form === result.form && item.digest === result.digest &&
      positive(result.generation) && hash(result.approval)) return { generation: result.generation, approval: result.approval };
  }
  async function saveIn(db: Db, input: Edit) {
    const edit = structuredClone(input);
    exact(edit,'form digest revision alerts fields');
    const { item, definition } = await current(db,edit.form,edit.digest);
    check(item.revision === edit.revision && typeof edit.alerts === 'boolean');
    const fields = selection(edit.fields,definition.fields);
    const grant = structuredClone(await host.owner(db,r,structuredClone(edit)));
    check(uuid(grant.actor) && same(r,grant.release) && positive(grant.expires) &&
      grant.edit.form === edit.form && grant.edit.digest === edit.digest && grant.edit.revision === edit.revision &&
      grant.edit.alerts === edit.alerts && JSON.stringify(grant.edit.fields) === JSON.stringify(fields));
    const mapping = edit.alerts ? await route(db,item) : undefined;
    if (edit.alerts) check(mapping && mapping.generation > item.routeGeneration &&
      grant.route?.approval === mapping.approval && grant.route.generation === mapping.generation);
    const revision = item.revision+1;
    await append(db, { ...edit, fields, revision, retired:false, routeGeneration:mapping?.generation ?? item.routeGeneration,
      approval:mapping?.approval ?? null },grant.actor,grant.expires);
    return { ...edit, fields, revision };
  }
  async function readIn(db: Db, form: string, digest: string) {
    const { item } = await current(db,form,digest);
    const owner = await host.reader(db,r,form,digest);
    check(uuid(owner.actor) && same(r,owner.release) && owner.form === form && owner.digest === digest && positive(owner.expires));
    await one(db,'SELECT 1 WHERE $1::bigint>floor(extract(epoch FROM clock_timestamp())*1000)',[owner.expires]);
    return { form,digest,revision:item.revision,alerts:item.alerts,fields:item.fields };
  }
  async function projectionIn(db: Db, form: string, digest: string, revision: number, allowed: string[]) {
    const ceiling = selection(allowed);
    const { item } = await current(db,form,digest);
    check(item.revision === revision);
    return item.fields.filter(key => ceiling.includes(key));
  }
  async function permitted(db: Db, item: Row) {
    const mapping = await route(db,item);
    return !!mapping && mapping.approval === item.approval && mapping.generation === item.routeGeneration;
  }
  // The host's winning writer stores the row, journal and optional job on this same client.
  // A false gate must never be upgraded by that writer. An unavailable registry may downgrade it.
  async function admitIn(db: Db, input: Event,
    write: (db: Db, gate: Readonly<{ status: 'off'|'unavailable'|'eligible'; revision: number; route?: Readonly<Approval> }>) => Promise<void>) {
    const { receipt,form,digest,eligible } = input;
    check(uuid(receipt) && typeof eligible === 'boolean');
    const { item } = await current(db,form,digest);
    const fresh = await one(db,`SELECT rush FROM live.attempts v WHERE receipt=$1 AND form=$2
      AND v.xmin=pg_current_xact_id()::xid AND NOT EXISTS(SELECT FROM plugin_ops.journal WHERE receipt=$1)
      AND NOT EXISTS(SELECT FROM form_policy_trial.receipts WHERE receipt=$1)`,[receipt,form]);
    const status = !eligible || fresh.rush !== false || !item.alerts ? 'off' :
      await permitted(db,item) ? 'eligible' : 'unavailable';
    const approved = status === 'eligible'
      ? Object.freeze({ generation:item.routeGeneration, approval:item.approval! }) : undefined;
    await write(db,Object.freeze({ status, revision:item.revision, route:approved }));
    const result = await one(db,`INSERT INTO form_policy_trial.receipts(receipt,plugin,form,revision,status,job)
      SELECT j.receipt,j.plugin,$2,$3,j.notice,j.job FROM plugin_ops.journal j
      JOIN plugin_ops.records a ON a.ref=j.ref AND a.plugin=j.plugin
      WHERE j.receipt=$1 AND j.visitor_receipt=$1 AND j.writer=pg_current_xact_id()
        AND j.actor='visitor' AND j.operation=a.operation
        AND j.plugin=$4 AND j.generation=$5 AND j.binding=$6 AND j.candidate=$7 AND a.digest=$8
        AND (j.notice=$9 OR ($9='eligible' AND j.notice IN ('off','unavailable','queued')))
      RETURNING status`,[receipt,form,item.revision,r.plugin,r.generation,r.binding,r.candidate,digest,status]);
    check(result.status==='off' || result.status==='unavailable' || result.status==='queued');
    return result.status;
  }
  async function pendingIn(db: Db, receipt: string, job: string) {
    check(uuid(receipt) && typeof job === 'string' && job.length > 0);
    const { rows } = await db.query(`SELECT h.form,h.digest,h.revision FROM form_policy_trial.receipts a
      JOIN form_policy_trial.history h USING(plugin,form,revision)
      WHERE a.receipt=$1 AND a.job=$2 AND a.status='queued' AND a.plugin=$3 AND h.generation=$4`,
      [receipt,job,r.plugin,r.generation]);
    if (rows.length !== 1) return false;
    const row = rows[0]!;
    const { item } = await current(db,String(row.form),String(row.digest));
    return item.alerts && Number(row.revision) === item.revision && await permitted(db,item);
  }
  return { migrateIn, readIn, saveIn, projectionIn, admitIn, pendingIn };
}
