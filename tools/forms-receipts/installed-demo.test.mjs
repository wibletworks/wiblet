import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRows, checkTarget, questionPage } from './installed-demo.mjs';

test('exact 1.1.1 release includes the Question disclosure and real action',()=>{
  const {html,address}=questionPage();
  assert.equal(address,'/-/forms/question/7c50295989f0675db3cb700ff2c93383646b321441cb987ea94d44a4cb55a27e');
  assert.ok(html.startsWith('<form method="post" action="'+address+'">'));
  assert.match(html,/We use your email and question to reply/);
  assert.deepEqual([...html.matchAll(/ name="(.*?)"/g)].map(m=>m[1]),['from','message']);
});

test('distinct private loopback listeners and canonical paths only',()=>{
  const pages='http://127.0.0.1:5001', admin='http://127.0.0.1:5002';
  checkTarget(pages,admin,'/question');
  for(const bad of [admin,'http://example.invalid:5001',pages+'@example.invalid',pages+'/'])
    assert.throws(()=>checkTarget(bad,admin,'/'));
  for(const bad of ['//example.invalid','/../other','/question?x','/a\\b'])
    assert.throws(()=>checkTarget(pages,admin,bad));
});

test('summary cannot expose detail and selected detail cannot include another record',()=>{
  const row={ref:'a',version:1,values:{state:'new'}};
  const page={v:1,status:'ok',stage:'test',thing:'question',page:'one',cursor:null,projection:'summary',rows:[row]};
  checkRows(page,'a');
  for(const change of [{stage:'prod'},{thing:'enquiry'},{rows:[row,row]},{cursor:'next'}])
    assert.throws(()=>checkRows({...page,...change},'a'));
  row.values.message='Synthetic question';
  assert.throws(()=>checkRows(page,'a'));
  page.projection='detail';
  checkRows(page,'a',row.values.message);
  assert.throws(()=>checkRows(page,'b',row.values.message));
  assert.throws(()=>checkRows(page,'a','changed'));
  assert.throws(()=>checkRows({...page,rows:[row,row]},'a',row.values.message));
});
