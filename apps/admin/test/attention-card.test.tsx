import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttentionCard, reviewSession } from '../connected/attention-card.tsx';
import type { View } from '../../../internal/operations/attention.ts';

const view: View = { stage:'test',resource:'aa112233-1234-4123-8111-112233445566', version:3,
  phase:'open', evidence:'unknown',delivery:'unverified',deadline:1800000,observed:0,
  freshness:'stale',review:'duty-owner',next:['request'] };
const render = (item: View | null, busy=false) => renderToStaticMarkup(
  <AttentionCard view={item} busy={busy} refresh={() => assert.fail()} change={() => assert.fail()} />);

test('restricted operator sees stale evidence, duty role and only the authorised review request', () => {
  const html = render(view);
  for (const words of ['Request review','Do not send again','Duty owner','Stale','dateTime="1970-01-01T00:30:00.000Z"'])
    assert.ok(html.includes(words));
  assert.doesNotMatch(html,/Close this review|Acknowledge review/);
});
test('handling requires explicit confirmation and an unavailable result offers only refresh', () => {
  const html = render({ ...view,phase:'acknowledged',next:['handled'] },true);
  assert.match(html,/<details>/);
  assert.match(html,/original job unchanged/);
  assert.equal(html.match(/disabled/g)?.length,2);
  assert.doesNotMatch(render(null),/aa112233|Request review|Close this review/);
  assert.match(render(null),/Check again/);
  assert.match(render({ ...view,phase:'handled',review:'closed',next:[] }),/outcome is unknown/);
});

test('a lost write response permits only a fresh read and a stale response cannot restore a closed session',async () => {
  const calls:string[] = [];
  let finish!: (result:View) => void;
  const controller = reviewSession(view.resource,async action => {
    calls.push(action);
    if (action !== 'status') throw Error('private-canary');
    if (calls.length === 1) return view;
    return new Promise<View>(resolve => { finish = resolve; });
  });
  const command = { resource:view.resource,version:view.version,request:view.resource };
  await controller.refresh();
  await controller.change('handled',command);
  await controller.change('request',command);
  await controller.change('request',command);
  assert.deepEqual(calls,['status','request']);
  assert.equal(controller.snapshot().view,null);
  const check = controller.refresh();
  await controller.refresh();
  controller.invalidate();
  finish(view);
  await check;
  assert.equal(controller.snapshot().view,null);
  assert.deepEqual(calls,['status','request','status']);
});
