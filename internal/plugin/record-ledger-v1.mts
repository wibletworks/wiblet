// Executable relational rehearsal only. A private, dedicated fixture database.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeRecordRequestV1, syntheticRecordViewV1, type RecordSourceV1, type ReviewV1 } from './record-view-v1.mts';
import { freezeReceipt, type Release } from './record-ledger-policy.mts';

// Independent authenticated evidence is host input, never part of the request.
export type OwnerReview = { owner: true; current: boolean; actor: string; scope: RecordSourceV1['scope']; ceiling: ReviewV1 };
type Authority = ReviewV1 | OwnerReview;
function current(input: Authority): ReviewV1 {
  if (!('owner' in input)) return input;
  const a = input.ceiling;
  check(input.current === true && input.owner === true && input.actor === a.actor && bind(input.scope) === bind(a.scope));
  return { ...a, forms: a.forms.map(p => ({ ...p, rights: ['read'], operations: ['forms.read'] })) };
}
type Admission = { ref: string; receipt: string; release: Release; sourcePath?: string };
type Placement = { form: string; digest: string; path: string };
function page(path: string) {
  return typeof path === 'string' && path.length <= 256 && /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/.test(path);
}
type Permission = ReviewV1['forms'][number];
type Row = RecordSourceV1['rows'][number];
type Question = RecordSourceV1['schemas'][number]['questions'][number];
type Selector = Pick<Row, 'ref' | 'version'>;
const columns = { name: 'name', address: 'from', longText: 'message', answer: 'more' } as const;
const bind = (...args: unknown[]) => createHash('sha256').update(JSON.stringify(args)).digest('hex');
const fold = (s: string) => s.normalize('NFC').toLowerCase().trim();
const ttl = 300000;
function check(value: unknown): asserts value {
  if (!value) throw Error('Unavailable');
}
function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = work();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

// Bootstrap synthetic first admissions and exact host reviews. No replacement or import of changed rows.
export function seedLedger(db: DatabaseSync, source: RecordSourceV1, entries: Admission[], reviews: Authority[], placements: Placement[] = []) {
  const validate = syntheticRecordViewV1(source);
  check(entries.length === source.rows.length && reviews.length <= 64);
  transaction(db, () => {
    db.exec(readFileSync(new URL('./record-ledger-v1.sql', import.meta.url), 'utf8'));
    const run = (sql: string, ...values: SQLInputValue[]) => db.prepare(sql).run(...values);
    run('INSERT INTO origin VALUES (1,?,?)', bind(source.scope), Math.max(1,...source.rows.map(r => r.received)));
    for (const a of reviews) {
      check(['empty','ok'].includes(validate(current(a), '{"v":1,"action":"directory"}', 1).status));
      run('INSERT INTO reviews VALUES (?,1)', bind(a));
    }
    check(placements.length <= 512);
    for (const x of placements) check(page(x.path) &&
      source.directory.some(d => d.form === x.form && d.digest === x.digest));
    for (const d of source.directory) {
      const paths = [...new Set([d.address,...placements.filter(x => x.form === d.form).map(x => x.path)])];
      run('INSERT INTO directory VALUES (?,?)',d.form,JSON.stringify({...d,placements:paths}));
    }
    const policies = new Map<string,string>();
    for (const r of source.rows) {
      const entry = entries.find(x => x.ref === r.ref);
      check(entry);
      const original = freezeReceipt(source.scope, r, entry.receipt, entry.release);
      check(!policies.has(r.digest) || policies.get(r.digest) === original.policyDigest);
      policies.set(r.digest,original.policyDigest);
      if (entry.sourcePath !== undefined) {
        const d = source.directory.find(d => d.form === r.form && d.digest === r.digest);
        check(d && (d.address === entry.sourcePath || placements.some(x => x.form === r.form && x.path === entry.sourcePath)));
      }
      run('INSERT INTO receipts VALUES (?,?,?,?,?,?,?,?,?,?,?)', r.ref, original.receipt, r.form, r.digest,
        r.received, original.deadline, original.policyDigest, JSON.stringify(entry.release.policy), r.state, r.duplicate,entry.sourcePath ?? null);
      run('INSERT INTO records VALUES (?,?,?,?)', r.ref, r.version, r.state, r.note);
      const schema = source.schemas.find(x => x.digest === r.digest)!;
      schema.questions.forEach((q,i) => run('INSERT INTO answers VALUES (?,?,?,?,?,?)',
        r.ref, i, q.id, q.role, JSON.stringify(q), r.values[i]!));
    }
  });
}

// Exact references come only from the installed host review. No unprojected answers cross this boundary.
const visible = `WITH permitted AS (
  SELECT r.ref,r.version,r.state,s.form,s.received,s.digest FROM receipts s JOIN records r ON r.ref=s.ref
  JOIN json_each(?) allowed ON allowed.value=r.ref WHERE s.form=?
)`;
function permitted(db: DatabaseSync, p: Permission) {
  const args = [JSON.stringify(p.rows), p.form];
  function rows(ref: string | null) {
    return db.prepare(visible + ` SELECT * FROM permitted WHERE (? IS NULL OR ref=?)
      ORDER BY received DESC,ref ASC LIMIT 1000`).all(...args,ref,ref) as unknown as
        Pick<Row,'ref'|'version'|'state'|'form'|'received'|'digest'>[];
  }
  function fields(detail: string | null) {
    const roles = (Object.keys(columns) as Question['role'][]).filter(role =>
      (detail || role === 'name' || role === 'longText') && p.columns.includes(columns[role]));
    const data = db.prepare(visible + ` SELECT a.ref,a.question,a.value FROM permitted v
      JOIN answers a ON a.ref=v.ref JOIN json_each(?) ceiling ON ceiling.value ->> 'digest'=v.digest
      JOIN json_each(ceiling.value,'$.fields') f ON f.value=a.field
      WHERE a.role IN (SELECT value FROM json_each(?)) AND (? IS NULL OR a.ref=?) ORDER BY a.ref,a.ordinal`)
      .all(...args,JSON.stringify(p.answers),JSON.stringify(roles),detail,detail);
    const byRef = new Map<string,(Question & {value: string})[]>();
    for (const x of data) {
      const ref = String(x.ref);
      const items = byRef.get(ref) ?? [];
      items.push({ ...JSON.parse(String(x.question)), value: x.value });
      byRef.set(ref,items);
    }
    return byRef;
  }
  function counts() {
    return db.prepare(visible + ` SELECT state,count(*) AS n,max(received) AS last FROM permitted GROUP BY state`).all(...args);
  }
  return { rows, fields, counts };
}

const fail = (status: string) => ({v: 1, status});
function ok(body: object) {
  const result = {v: 1, status: 'ok', ...body};
  return Buffer.byteLength(JSON.stringify(result)) <= 131072 ? result : fail('too-large');
}
function readable(p: Permission) {
  return p.rights.includes('read') && p.operations.includes('forms.read') &&
    p.columns.includes('form') && p.columns.includes('state') && p.metadata.includes('received');
}
type Ticket = { snapshot: string | null; ref: string; version: number; prior: Row['state'] | null; binding: string; expires: number };
function tickets(db: DatabaseSync, review: string, now: number, expires: number) {
  function issue(binding: string, row: Selector, prior: Row['state'] | null, snapshot: string | null = null) {
    const token = randomUUID(), kind = prior ? 'undo' : 'cursor';
    db.prepare('INSERT INTO tickets VALUES (?,?,?,?,?,?,?,?,?)')
      .run(review,kind,token,binding,row.ref,row.version,prior,snapshot,Math.min(now + ttl, expires));
    db.prepare(`DELETE FROM tickets WHERE rowid IN (SELECT rowid FROM tickets WHERE review=? AND kind=?
      ORDER BY rowid DESC LIMIT -1 OFFSET 32)`).run(review,kind);
    return token;
  }
  function lookup(kind: string, token: string) {
    return db.prepare('SELECT * FROM tickets WHERE review=? AND kind=? AND token=? AND expires>?')
      .get(review,kind,token,now) as Ticket | undefined;
  }
  return { issue, lookup };
}

function decode(wire: string) {
  check(typeof wire === 'string' && Buffer.byteLength(wire) <= 32768);
  const q = JSON.parse(wire);
  check(JSON.stringify(q) === wire);
  if (q.action === 'union') {
    const { forms, ...rest } = q;
    check(!Object.hasOwn(q,'form') && Array.isArray(forms) && forms.length > 0 && forms.length <= 128 &&
      new Set(forms).size === forms.length);
    for (const form of forms) decodeRecordRequestV1(JSON.stringify({...rest,action:'list',form}));
    return q as {v:1; action:'union'; forms:string[]; state:Row['state']|null; query:string; limit:number; cursor:string|null};
  }
  if (q.action === 'open') {
    check(q.v === 1 && Object.keys(q).length === 3 && Object.hasOwn(q,'ref'));
    decodeRecordRequestV1(JSON.stringify({v:1,action:'detail',form:'check',row:{ref:q.ref,version:1}}));
    return q as {v:1; action:'open'; ref:string};
  }
  return decodeRecordRequestV1(wire);
}

// Only wire is browser JSON. Host supplies fresh identity, trusted clock and stable mutation attempt.
export function ledgerRequest(db: DatabaseSync, review: Authority | null, wire: string, now: number, attempt?: string) {
  if (!review || ('mode' in review && review.mode === 'off')) return fail('off');

  let q;
  try { q = decode(wire); } catch { return fail('invalid'); }
  const request = q;
  try {
    return transaction(db, () => {
      const identity = structuredClone(review), key = bind(identity);
      const a = current(identity);
      check(a.mode === 'synthetic');
      check(Number.isSafeInteger(now) && now > 0);
      check(db.prepare('UPDATE origin SET clock=? WHERE singleton=1 AND scope=? AND clock<=?')
        .run(now,bind(a.scope),now).changes === 1);
      if (!db.prepare('SELECT 1 FROM reviews WHERE id=? AND enabled=1').get(key)) return fail('forbidden');
      if (now >= a.expires) return fail('expired');
      const q = request;
      if (q.action === 'directory') {
        const forms = a.forms.filter(readable).map(p => {
          const d = JSON.parse(String(db.prepare('SELECT entry FROM directory WHERE form=?').get(p.form)!.entry));
          if (!p.metadata.includes('counts')) return d;
          const states = { new: 0, open: 0, handled: 0, spam: 0 };
          let total = 0, last = 0;
          for (const x of permitted(db,p).counts()) {
            states[x.state as Row['state']] = Number(x.n);
            total += Number(x.n);
            last = Math.max(last,Number(x.last));
          }
          return { ...d, total, last: last || null, states };
        });
        return forms.length ? ok({forms}) : fail('empty');
      }
      const pool = tickets(db,key,now,a.expires);
      if (q.action === 'list' || q.action === 'union') {
        const forms = q.action === 'list' ? [q.form] : q.forms;
        const selected = forms.map(form => a.forms.find(p => p.form === form && readable(p)));
        if (selected.some(p => !p)) return fail('forbidden');
        const t = q.cursor ? pool.lookup('cursor',q.cursor) : undefined;
        if (q.cursor && !t) return fail('expired');
        const snapshot = t ? new Set<string>(JSON.parse(t.snapshot!)) : null;
        const query = fold(q.query);
        const rows = selected.flatMap(permission => {
          const p = permission!;
          const view = permitted(db,snapshot ? {...p,rows:p.rows.filter(ref => snapshot.has(ref))} : p);
          const fields = view.fields(null);
          return view.rows(null).map(({digest,...r}) => ({
            ...r,summary:Object.fromEntries((fields.get(r.ref) ?? []).map(x => [x.role,x.value]))
          }));
        }).sort((a,b) => b.received-a.received || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
        check(rows.length <= 1000);
        const matches = rows.filter(r => (!q.state || q.state === r.state) &&
          (!query || Object.values(r.summary).some(x => fold(x).includes(query))));
        const binding = bind(key,q.action,forms,query,q.state,q.limit,matches.map(r => bind(r)));
        let start = 0;
        if (t) {
          if (t.binding !== binding) return fail('stale');
          start = matches.findIndex(r => r.ref === t.ref && r.version === t.version) + 1;
          if (!start) return fail('stale');
        }
        const page = matches.slice(start,start+q.limit);
        if (!page.length) return fail('empty');
        return ok({rows:page,cursor:start+page.length < matches.length ?
          pool.issue(binding,page.at(-1)!,null,JSON.stringify(rows.map(r => r.ref))) : null});
      }
      const p = q.action === 'open' ? a.forms.find(x => readable(x) && x.metadata.includes('detail') &&
        x.rows.includes(q.ref) && permitted(db,x).rows(q.ref).length) : a.forms.find(x => x.form === q.form);
      if (!p || !readable(p)) return fail(q.action === 'open' ? 'unavailable' : 'forbidden');
      if (q.action === 'export' || q.action === 'delete') {
        return fail(p.rights.includes(q.action) && p.operations.includes(`forms.${q.action}`) ? 'off' : 'forbidden');
      }
      const view = permitted(db,p);
      if (q.action === 'detail' || q.action === 'open') {
        if (!p.metadata.includes('detail')) return fail('forbidden');
        const ref = q.action === 'open' ? q.ref : q.row.ref;
        const r = view.rows(ref)[0];
        if (!r) return fail('unavailable');
        if (q.action === 'detail' && r.version !== q.row.version) return fail('stale');
        const fields = view.fields(ref);
        const summary = Object.fromEntries((fields.get(ref) ?? []).filter(x => x.role !== 'answer').map(x => [x.role,x.value]));
        const meta = db.prepare(`SELECT digest,source_path,CASE WHEN ? THEN note END note,
          CASE WHEN ? THEN duplicate END duplicate,CASE WHEN ? THEN deadline END deadline,
          CASE WHEN ? THEN policy_digest END policyDigest,CASE WHEN ? THEN policy ->> 'notice' END notice
          FROM receipts JOIN records USING(ref) WHERE ref=?`).get(+p.columns.includes('note'),+p.columns.includes('like'),
          ...Array(3).fill(+p.metadata.includes('retention')),r.ref)!;
        const history = p.metadata.includes('history') ? db.prepare(`SELECT at,action FROM audit WHERE ref=?
          AND (action!='note' OR ?) ORDER BY version DESC LIMIT 50`).all(r.ref,+p.columns.includes('note')).reverse().map(({at,action}) => ({at,action})) : undefined;
        return ok({row:{ ...r, summary, digest: meta.digest, sourcePath: meta.source_path, answers: fields.get(r.ref) ?? [],
          ...(meta.note !== null && {note: meta.note}), ...(history && {history}),
          ...(meta.duplicate && view.rows(String(meta.duplicate)).length ? {duplicate: meta.duplicate} : {}),
          ...(meta.deadline && {original:{deadline:meta.deadline,policyDigest:meta.policyDigest,notice:meta.notice},
            reviewTransition: !!db.prepare("SELECT 1 FROM audit WHERE ref=? AND action!='note' LIMIT 1").get(r.ref)}) }});
      }
      if (!p.rights.includes('handle')) return fail('forbidden');
      if (q.action === 'note') {
        if (!p.operations.includes('forms.note') || !p.columns.includes('note') || !p.metadata.includes('detail'))
          return fail('forbidden');
      } else if (!p.operations.includes('forms.sort')) return fail('forbidden');
      if (q.action !== 'note' && q.action !== 'move' && q.action !== 'undo') return fail('off');
      check(typeof attempt === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(attempt));
      const proof = bind(key,wire);
      const prior = db.prepare('SELECT proof,result FROM attempts WHERE id=?').get(attempt);
      if (prior) return prior.proof === proof ? JSON.parse(String(prior.result)) : fail('stale');
      const binding = bind(key,p.form);
      const undo = q.action === 'undo' ? pool.lookup('undo',q.token) : undefined;
      if (q.action === 'undo') {
        if (!undo) return fail('expired');
        if (undo.binding !== binding || undo.ref !== q.row.ref || undo.version !== q.row.version || !undo.prior)
          return fail('stale');
      }
      db.prepare("INSERT INTO attempts VALUES (?,?,?,'{}')").run(attempt,key,proof);
      const results = (q.action === 'move' ? q.rows : [q.row]).map(({ref,version}) => {
        const r = view.rows(ref)[0];
        if (!r) return {ref,result:'unavailable'};
        // External writers can advance this record beyond the host clock. Check only
        // the authorized ref, under the same write lock, without returning audit data.
        if (version !== r.version || !Number.isSafeInteger(version+1) || now < r.received ||
          db.prepare('SELECT 1 FROM audit WHERE ref=? AND at>? LIMIT 1').get(ref,now))
          return {ref,result:'stale'};
        const note = q.action === 'note';
        const value = q.action === 'note' ? q.value : q.action === 'move' ? q.to : undo!.prior!;
        const current = note ? db.prepare('SELECT note FROM records WHERE ref=?').get(ref)!.note : r.state;
        if (current === value) return {ref,version,result:'unchanged'};
        const sql = note ? 'UPDATE records SET note=?,version=version+1 WHERE ref=? AND version=?'
          : 'UPDATE records SET state=?,version=version+1 WHERE ref=? AND version=?';
        check(db.prepare(sql).run(value,ref,version).changes === 1);
        db.prepare('INSERT INTO audit VALUES (?,?,?,?,?,?,?)').run(attempt,ref,a.actor,now,q.action,version,version+1);
        if (q.action === 'undo') check(db.prepare(
          "DELETE FROM tickets WHERE review=? AND kind='undo' AND token=?").run(key,q.token).changes === 1);
        const changed = {ref,version:version+1};
        return {...changed,result:'changed',...(q.action === 'move' && {undo:pool.issue(binding,changed,r.state)})};
      });
      const result = ok({results});
      check(db.prepare('UPDATE attempts SET result=? WHERE id=?').run(JSON.stringify(result),attempt).changes === 1);
      return result;
    });
  } catch { return fail('unavailable'); }
}
