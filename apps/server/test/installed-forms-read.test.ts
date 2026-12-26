import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { PEOPLE_TURN } from '../src/database.ts';
import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { stageReader, formsOffer, formsPin, formsDisconnect, formsDelivery, installedFormsRead, type InstalledFormsAuthority } from '../src/installed-forms-read.ts';

const origin = 'https://workbench.invalid';
const revision = 'a'.repeat(64);
function post(change: Record<string, string> = {}) {
  return new Request(origin + '/api/plugins/forms/read', { method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'x-forms-revision': revision, ...change } });
}
const session = { id: 'active', actor: 'person', name: 'Sample' };
const row = { ref: '00000000-0000-4000-8000-000000000001', version: 1, state: 'new', message: 'private' };
const request = { v: 1, stage: 'test', action: 'records', page: 'one', thing: 'question' };
const detail = { ...request, action: 'detail', ref: row.ref };
const data = { action: 'records', thing: 'question', complete: true, rows: [row] } as const;
type Result = Parameters<Parameters<InstalledFormsAuthority['hold']>[3]>[0];
function trial(result: Result, live = true, signedIn = true,
  behavior: 'normal' | 'early' | 'audit failure' = 'normal', change: Record<string, unknown> = {}) {
  const steps: string[] = [];
  const db = { async connect() {
    return {
      on() {}, off() {}, release(failed: unknown) { steps.push(failed ? 'closed' : 'released'); },
      async query(q: string | { text: string; values: string[] }) {
        if (typeof q === 'string') { steps.push(q.split(' ')[0]!); return { command: q }; }
        if (q.text === PEOPLE_TURN) { steps.push('people'); return { rows: [] }; }
        if (q.text === 'SELECT identity.hold_session($1, $2)') {
          assert.deepEqual(q.values, ['active', 'person']);
          steps.push('session');
          return { rows: [[signedIn ? 't' : 'f']] };
        }
        assert.equal(q.text, 'SELECT installation.site()');
        return { rows: [['example']] };
      },
    };
  } } as unknown as Pool;
  const source: InstalledFormsAuthority = { async hold(_value, who, q, accept) {
    assert.equal(who.actor, 'person');
    assert.equal(who.site, 'example');
    assert.equal(who.stage, 'test');
    assert.equal(who.version, '1.1.1');
    assert.equal(who.digest, '3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01');
    assert.ok(Object.isFrozen(q));
    steps.push('stage');
    const pending = accept(result, { ...who, operation: 'forms.read', major: 1, enabled: true,
      withdrawn: new AbortController().signal, forms: ['question', 'enquiry'],
      detail: { thing: 'question', ref: row.ref, version: row.version }, ...change }, async () => { steps.push('recheck'); return live; }, async () => {
      steps.push('audit');
      if (behavior === 'audit failure') throw Error('audit failed');
    });
    if (behavior === 'early') {
      void pending.catch(() => steps.push('late callback refused'));
    } else await pending;
    steps.push('stage released');
  } };
  const controller = new AbortController();
  let body = '';
  return { db, source, steps, controller, text: () => body, run: (wire: string, finish: (signal: AbortSignal) => Promise<void> = async () => {}) =>
    installedFormsRead(db, { current: async () => session }, source, origin, new Request(post(), { signal: controller.signal }), wire, async (text, signal) => {
      body = text;
      await finish(signal);
      steps.push('finish');
    }) };
}
const list: Result = { ...data, rows: [row] };
test('management and stage holds enclose the same response and summaries omit messages', async () => {
  const host = trial(list);
  await host.run(JSON.stringify(request));
  assert.deepEqual(host.steps, ['BEGIN', 'people', 'session', 'stage', 'recheck', 'finish', 'audit', 'stage released', 'COMMIT', 'released']);
  assert.deepEqual(JSON.parse(host.text()).rows, [{ ref: row.ref, version: 1, values: { state: 'new' } }]);
  const one = trial({ action: 'detail', thing: 'question', selected: row, row });
  await one.run(JSON.stringify(detail));
  assert.deepEqual(JSON.parse(one.text()).rows[0].values, { state: 'new', message: 'private' });
});

test('no transaction for an unrecognized stage, caller authority, duplicate key or extra field', async () => {
  const host = trial(list);
  for (const bad of [{ ...request, stage: 'dev' }, { ...request, actor: 'other' }, { ...request, grant: true },
    { ...request, action: 'settings' }, { ...request, thing: 'site' }, { ...detail, ref: 'unknown' }])
    await assert.rejects(host.run(JSON.stringify(bad)));
  await assert.rejects(host.run('{"v":1,' + JSON.stringify(request).slice(1)));
  assert.deepEqual(host.steps, []);
});

test('withdrawal, wrong form, stale row, incomplete list and failed finish stay closed', async () => {
  for (const bad of [trial(list, false), trial(list, true, false), trial({ ...list, thing: 'other' }),
    trial({ ...list, rows: [row, row] }), trial({ ...list, complete: false } as unknown as Result)]) {
    await assert.rejects(bad.run(JSON.stringify(request)));
    assert.equal(bad.text(), '');
  }
  const mismatch = trial({ action: 'detail', thing: 'question', selected: { ...row, version: 2 }, row });
  await assert.rejects(mismatch.run(JSON.stringify(detail)));
  assert.equal(mismatch.text(), '');
  const abort = trial(list);
  await assert.rejects(abort.run(JSON.stringify(request), async () => { throw Error('closed'); }));
  assert.equal(abort.steps.at(-1), 'closed');
  assert.ok(!abort.steps.includes('COMMIT'));
});

test('menu offers only available Test reads and rejects empty tabs', async () => {
  const menu = JSON.stringify({ v: 1, stage: 'test', action: 'menu' });
  const item = { thing: 'question', label: 'Questions', tabs: [{ id: 'new', label: 'New', tone: 'busy' }], count: 1 };
  const host = trial({ action: 'menu', items: [item] });
  await host.run(menu);
  const shown = JSON.parse(host.text()).groups[0].items[0];
  assert.equal(shown.read.id, 'forms.read');
  assert.ok(!('count' in shown));
  await assert.rejects(trial({ action: 'menu', items: [{ ...item, tabs: [] }] }).run(menu));
});

test('the real installed reader accepts the boundary menu and the server rejects incompatible projections', async () => {
  // Load the browser's TS module at runtime in this Node test. Keep its UI types out of the server build.
  const { installedFormsReader } = await import(new URL('../../admin/connected/installed-forms-reader.ts', import.meta.url).href);
  const query = { v: 1, stage: 'test', action: 'menu' };
  const tabs = Array.from({ length: 6 }, (_, n) => ({ id: 'state-' + n, label: 'a'.repeat(24), tone: 'busy' }));
  const item = { thing: 'question', label: 'a'.repeat(40), tabs };
  const host = trial({ action: 'menu', items: [item] });
  const reader = installedFormsReader('#/plugins/forms/one/question?stage=test', {
    current: () => true,
    async read(wire: string) { await host.run(wire); return host.text(); },
  });
  const menu = await reader.ask(query);
  assert.equal(menu.status, 'ok');
  assert.equal(menu.groups[0].items[0].tabs.length, 6);
  reader.close();
  for (const bad of [{ ...item, tabs: [...tabs, { ...tabs[0]!, id: 'extra' }] },
    { ...item, label: 'a'.repeat(41) }, { ...item, tabs: [{ ...tabs[0]!, label: 'a'.repeat(25) }] },
    ...['bad\u0000', 'bad\u202e', '\u200b', '\u0301', '\ud800', 'x\u2028y', '\u2066X', 'X\u061c'].flatMap(label =>
      [{ ...item, label }, { ...item, tabs: [{ ...tabs[0]!, label }] }])]) {
    const probe = trial({ action: 'menu', items: [bad] });
    await assert.rejects(probe.run(JSON.stringify(query)));
    assert.equal(probe.text(), '');
    assert.ok(!probe.steps.includes('audit'));
    assert.ok(!probe.steps.includes('COMMIT'));
  }
});

test('release before response finish cannot acknowledge, audit or commit a read', async () => {
  const early = trial(list, true, true, 'early');
  const response = new EventEmitter();
  const res = Object.assign(response, {
    writeHead() { return this; }, end() {}, destroy() { early.steps.push('aborted'); response.emit('close'); },
  }) as unknown as ServerResponse;
  const deliver = formsDelivery(res);
  await assert.rejects(early.run(JSON.stringify(request), signal => deliver(early.text(), signal)), /Unavailable/);
  assert.ok(early.steps.includes('aborted'));
  assert.equal(response.listenerCount('finish'), 0);
  response.emit('finish');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(early.steps.includes('late callback refused'));
  assert.ok(!early.steps.includes('audit'));
  assert.ok(!early.steps.includes('COMMIT'));
  assert.equal(response.listenerCount('close'), 0);
});

test('HTTP close and failed audit cannot report successful delivery', async () => {
  const host = trial(list);
  const response = new EventEmitter();
  const res = Object.assign(response, {
    writeHead() { return this; }, end() { response.emit('close'); }, destroy() {},
  }) as unknown as ServerResponse;
  await assert.rejects(host.run(JSON.stringify(request), signal => formsDelivery(res)(host.text(), signal)));
  assert.equal(response.listenerCount('finish'), 0);
  assert.ok(!host.steps.includes('audit'));
  assert.ok(!host.steps.includes('COMMIT'));
  const failed = trial(list, true, true, 'audit failure');
  await assert.rejects(failed.run(JSON.stringify(request)), /audit failed/);
  assert.ok(!failed.steps.includes('stage released'));
  assert.ok(!failed.steps.includes('COMMIT'));
});

test('the response writer keeps the read held until finish and then awaits its audit', async () => {
  const host = trial(list);
  const response = new EventEmitter();
  const res = Object.assign(response, {
    writeHead(code: number, headers: Record<string, string>) {
      assert.equal(code, 200);
      assert.equal(headers['content-type'], 'application/json');
      assert.equal(headers['cache-control'], 'private, no-store');
      return this;
    },
    end(text: string) {
      assert.equal(text, host.text());
      assert.ok(!text.includes('private'));
      setImmediate(() => {
        assert.equal(host.steps.at(-1), 'recheck');
        response.emit('finish');
      });
    },
    destroy() { assert.fail('unexpected abort'); },
  }) as unknown as ServerResponse;
  await host.run(JSON.stringify(request), signal => formsDelivery(res)(host.text(), signal));
  assert.deepEqual(host.steps.slice(-5), ['finish', 'audit', 'stage released', 'COMMIT', 'released']);
  assert.equal(response.listenerCount('error'), 0);
});

test('ordinary login and same-origin revision required before a transaction', async () => {
  const host = trial(list);
  const wire = JSON.stringify(request);
  for (const req of [post({ origin: 'https://other.invalid' }), post({ authorization: 'invalid' }),
    post({ 'x-forms-revision': '' }), post({ 'content-type': 'text/plain' }), new Request(origin)]) {
    await assert.rejects(installedFormsRead(host.db, { current: async () => session },
      host.source, origin, req, wire, assert.fail));
  }
  await assert.rejects(installedFormsRead(host.db, { current: async () => null },
    host.source, origin, post(), wire, assert.fail));
  assert.deepEqual(host.steps, []);
});

test('approval must bind this session, exact Test package, form and detail version', async () => {
  for (const change of [{ binding: 'other' }, { site: 'other' }, { actor: 'other' }, { stage: 'production' },
    { revision: 'old' }, { publisher: 'other' }, { plugin: 'other' }, { version: '1.1.0' }, { digest: 'old' },
    { enabled: false }, { operation: 'forms.send' }, { major: 2 }, { forms: ['enquiry'] },
    { withdrawn: AbortSignal.abort() }, { detail: undefined }, { detail: { thing: 'question', ref: row.ref, version: 2 } }]) {
    const host = trial({ action: 'detail', thing: 'question', selected: row, row }, true, true, 'normal', change);
    await assert.rejects(host.run(JSON.stringify(detail)));
    assert.equal(host.text(), '');
    assert.ok(!host.steps.includes('audit'));
  }
});

test('withdrawal cancels pending delivery and prevents a success acknowledgement', async () => {
  const grant = new AbortController();
  const host = trial(list, true, true, 'normal', { withdrawn: grant.signal });
  await assert.rejects(host.run(JSON.stringify(request), async signal => {
    grant.abort();
    assert.ok(signal.aborted);
  }));
  assert.ok(!host.steps.includes('audit'));
  assert.ok(!host.steps.includes('COMMIT'));
});

test('separate export hold covers delivery and audit, ordinary readers remain denied',async()=>{
  const wire=JSON.stringify({v:1,stage:'test',action:'export',thing:'question',revision,personal:false,offset:0,snapshot:''});
  const host=trial(list);
  await assert.rejects(host.run(wire));
  assert.equal(host.text(),'');
  let current=false;
  host.source.holdExport=async(_value,who,q,accept)=>{
    const withdrawn=new AbortController();
    const {ref,version,state}=row;
    await accept({result:'page',rows:[{ref,version,values:{form:q.thing,state}}]},
      {...who,operation:'forms.export',major:1,enabled:true,thing:q.thing,read:true,export:true,
        personal:[],expires:Date.now()+60000,withdrawn:withdrawn.signal,rows:[{ref,version,form:q.thing}]},
      async()=>current,async()=>{host.steps.push('export audit');});
  };
  await assert.rejects(host.run(wire));
  assert.equal(host.text(),'');
  current=true;
  await host.run(wire);
  assert.deepEqual(JSON.parse(host.text()).rows,[{ref:row.ref,version:1,form:'question',state:'new'}]);
  assert.deepEqual(host.steps.slice(-4),['finish','export audit','COMMIT','released']);
});

test('Forms response close after finish preserves audit, premature close cancels the read', async () => {
  for (const completed of [true, false]) {
    const host = trial(list);
    const res = Object.assign(new EventEmitter(), {
      writableFinished: false,
      writeHead() { return this; },
      end() {
        process.nextTick(() => {
          if (completed) {
            this.writableFinished = true;
            res.emit('finish');
          }
          res.emit('close');
        });
      },
      destroy() {},
    }) as unknown as ServerResponse;
    res.once('close', formsDisconnect(res, host.controller));
    const read = host.run(JSON.stringify(request), signal => formsDelivery(res)(host.text(), signal));
    if (completed) {
      await read;
      assert.deepEqual(host.steps.slice(-5), ['finish', 'audit', 'stage released', 'COMMIT', 'released']);
    } else {
      await assert.rejects(read);
      assert.ok(!host.steps.includes('audit') && !host.steps.includes('COMMIT'));
      assert.ok(host.steps.at(-1) === 'closed');
    }
    assert.equal(host.controller.signal.aborted, !completed);
  }
});

function offered(live=true,change:Record<string,unknown>={}){
  const entry={thing:'question',label:'Questions',tabs:[{id:'new',label:'New',tone:'busy'}]};
  const t=trial({action:'menu',items:[entry]},live,true,'normal',change);
  const state={raw:revision,generation:1,active:true,signal:new AbortController()};
  const reader=stageReader({...t.source,async offer(){return state.raw;}},{
    async withCurrent(_value,site,stage,use){
      if(!state.active)return;
      return use({site,stage,state:'active',pin:{...formsPin,id:'forms'},generation:state.generation,release:'b'.repeat(64),guideSeal:'c'.repeat(64)});
    }
  },state.signal.signal);
  const discover=(id=session.id)=>formsOffer(async()=>undefined,{...session,id},'example',reader);
  const read=(rev:string)=>installedFormsRead(t.db,{async current(){return session;}},reader,origin,
    post({'x-forms-revision':rev}),JSON.stringify({v:1,stage:'test',action:'menu'}),async()=>{});
  return {state,discover,read,t};
}
test('Test tool offer is usable, session-specific and stale after a release or grant change',async()=>{
  const {state,discover,read,t}=offered();
  const first=await discover();
  assert.ok(first);
  assert.deepEqual(Object.keys(first),['revision']);
  assert.match(first.revision,/^[a-f0-9]{64}$/);
  assert.notEqual(first.revision,state.raw);
  assert.deepEqual(first,await discover());
  assert.notDeepEqual(first,await discover('other'));
  await read(first.revision);
  assert.ok(t.steps.includes('audit'));
  await assert.rejects(read(state.raw));
  state.generation++;
  await assert.rejects(read(first.revision));
  const next=await discover();
  assert.ok(next);
  state.raw='d'.repeat(64);
  await assert.rejects(read(next.revision));
  assert.notDeepEqual(next,await discover());
});
test('no offer without a current, permitted and validated menu',async()=>{
  const {state,discover}=offered();
  state.active=false;
  assert.equal(await discover(),undefined);
  state.active=true;state.raw='bad';
  assert.equal(await discover(),undefined);
  state.signal.abort();
  await assert.rejects(discover());
  await assert.rejects(offered(false).discover());
  await assert.rejects(offered(true,{forms:['enquiry']}).discover());
  await assert.rejects(offered(true,{binding:revision}).discover());
  await assert.rejects(offered(true,{revision:'0'.repeat(64)}).discover());
});
