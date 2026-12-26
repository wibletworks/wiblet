// Keep the writer, independent approval and physical check on the same client.
import type {PoolClient} from 'pg';
import {recheckLayout} from './keeper-layout.ts';
import type {InstalledIntake} from './installed-visitor.ts';

type Visitor=Omit<InstalledIntake,'hold'>;
type Prepared={area:string;layout:string;physical:string};
function need(ok:unknown):asserts ok{if(!ok)throw Error('Private Test writer unavailable');}

export function guardedVisitor(input:Visitor,prepared:Prepared,current:()=>Promise<void>,measure:(client:PoolClient)=>Promise<string>):Visitor{
  const {area,layout,physical}=prepared;
  need(/^p_test_[a-f0-9]{40}$/.test(area)&&[layout,physical].every(h=>/^[a-f0-9]{64}$/.test(h))&&
    !input.noticeTurn&&!input.noticeIn);
  return {binding:structuredClone(input.binding),project:structuredClone(input.project),
    async connect(){await current();return input.connect();},
    async authorize(db,attempt,taken){
      let login:string|undefined;
      async function check(client:PoolClient){
        need(client===db);
        await current();
        const measured=await measure(db);
        need(/^login_[a-f0-9]{44}$/.test(measured)&&(!login||login===measured));
        login=measured;
        await recheckLayout(db,area,physical);
        await current();
      }
      await check(db);
      const auth=await input.authorize(db,attempt,taken);
      need(login===auth.grant.login&&auth.operation[0].layout===layout&&auth.grant.grant.layout===layout&&auth.receipt.notification===null);
      const {grant,review}=auth;
      return {...auth,
        async review(client){
          await check(client);
          const result=await review(client);
          await check(client);
          return result;
        },
        grant:{...grant,async fence(client){
          await check(client);
          await grant.fence(client);
          await check(client);
        }}};
    }};
}
