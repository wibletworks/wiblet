// Called only after the paired ask signature, epoch and single-use moment have
// been checked. A confirmation cannot publish, change or resurrect policy.
import {isDeepStrictEqual as same} from 'node:util';
import type {PoolClient} from 'pg';
import type {Policy} from './live.ts';
import {ageOf,type Clock,type Instant} from './clock.ts';
import {Refusal} from '../../../internal/bridge/link.ts';

function need(v:unknown):asserts v{
  if(!v)throw new Refusal('policy','Private Test policy changed or expired.');
}
export function onlyForms(open:Policy['open']){
  const names=Object.keys(open);
  return names.length>0&&names.every(name=>(name==='question'||name==='enquiry')&&open[name]?.to==='forms.send');
}
export async function confirmTestPolicy(db:PoolClient,expected:number,input:Policy,moment:Instant,clock:Clock){
  const {number,fresh,open}=input;
  need(same(input,{number,fresh,open})&&number===expected&&Number.isSafeInteger(number)&&number>0&&
    Number.isInteger(fresh)&&fresh>0&&fresh<=300&&onlyForms(open));
  const {rows,rowCount}=await db.query(`SELECT p.wall,p.up,p.boot,p.open FROM live.policy p
    JOIN live.bridge b ON b.single AND b.stage='test'
    WHERE current_database()='wiblet_test' AND p.single AND p.number=$1 AND p.fresh=$2
      AND NOT EXISTS (SELECT FROM live.connections WHERE number=p.number)
    FOR UPDATE OF p`,[number,fresh]);
  need(rowCount===1&&same(rows[0].open,open));
  const before={wall:Number(rows[0].wall),up:Number(rows[0].up),boot:rows[0].boot};
  const now=clock();
  need(moment.wall>before.wall&&moment.up>=before.up&&ageOf(before,now)<fresh*1000&&
    ageOf(moment,now)<fresh*1000&&moment.boot===before.boot);
  const result=await db.query(`UPDATE live.policy SET wall=$1,up=$2,boot=$3
    WHERE single AND number=$4 AND fresh=$5 AND open=$6::jsonb AND wall=$7 AND up=$8 AND boot=$3
      AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN $1::bigint AND wall+fresh*1000-1`,
    [moment.wall,moment.up,moment.boot,number,fresh,open,before.wall,before.up]);
  need(result.rowCount===1&&ageOf(before,clock())<fresh*1000);
  return {number};
}
