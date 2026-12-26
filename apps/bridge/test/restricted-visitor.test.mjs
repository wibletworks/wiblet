import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutLocks} from '../src/layout-locks.ts';
import {writerPrivileges} from '../src/restricted-visitor.ts';
const area='p_test_'+'a'.repeat(40);
test('Test locks bind exact physical transaction and pending receipt without table grants',()=>{
  const sql=layoutLocks(area);
  for(const bad of ['p_production_'+'a'.repeat(40),area+';','public'])assert.throws(()=>layoutLocks(bad));
  for(const part of ['FOR SHARE OF r,p,y,g,m,e,z,a,q,j,i,f','FOR UPDATE OF r FOR SHARE OF g,b,p',
    'FOR SHARE OF a,y,p,b,l','NOT i.closed','g.expires>clock_timestamp()','w.login=session_user',
    'a.xmin=pg_current_xact_id()::xid','REVOKE ALL ON ALL FUNCTIONS IN SCHEMA plugin_control FROM PUBLIC',
    'plugin_control.hold_witness TO wiblet_test_keeper','AND NOT p.external'])assert.ok(sql.includes(part),part);
  assert.doesNotMatch(sql,/GRANT (SELECT|UPDATE|INSERT)|EXECUTE format/);
});
test('generated login never acquires storage, provider, clock update, package or Keeper rights',()=>{
  const id='login_'+'f'.repeat(44);
  for(const bad of [id+';','postgres','wiblet_test_live','wiblet_test_keeper'])assert.throws(()=>writerPrivileges(bad));
  const sql=writerPrivileges(id);
  assert.doesNotMatch(sql,/GRANT UPDATE|GRANT DELETE|job_trial|plugin_off|\.prepared|hold_witness|hold_layout|current_release|\.enquiry/);
  assert.match(sql,/plugin_control.add_entry/);
});
