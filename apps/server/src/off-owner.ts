// Already paired Test only. The ordinary Bridge asking helper retries a
// refused moment. Owner decisions instead send their mutation exactly once.
import { isAbsolute } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { peerFile } from '../../bridge/src/folder.ts';
import { ownerCall } from '../../bridge/src/off-owner.ts';
import { SIGNATURE, isFrom, newOnce, post, signed } from '../../../internal/bridge/link.ts';
import { issueOwnerChange } from '../../../tools/plugin-sdk/owner-channel.mts';
import { inspectionFingerprint } from '../../../tools/plugin-sdk/paired-off.mts';

type Issuer=Parameters<typeof issueOwnerChange>[0];
type Host=Omit<Issuer,'sendOnce'> & { socket:string; folder:string };
type Action=Parameters<typeof issueOwnerChange>[1];
function need(ok:unknown):asserts ok { if(!ok) throw Error('Unavailable'); }

export async function sendOwnerChange(host:Host,action:Action,transport:typeof post=post) {
  const {folder,socket,signal,job}=host;
  try {
    const r=structuredClone(host.review), fingerprint=inspectionFingerprint(r);
    const peer=peerFile.read(folder);
    need(isAbsolute(folder) && isAbsolute(socket) && peer?.stage==='test' && peer.name===r.database &&
      peer.epoch===r.epoch && peer.bridge===r.bridge && peer.key.public===r.admin);
    const current=()=>{
      need(!signal.aborted && signal===host.signal && host.socket===socket && host.folder===folder &&
        equal(peer,peerFile.read(folder)) && host.job===job && inspectionFingerprint(host.review)===fingerprint);
    };
    let moment='';
    async function send(call:string,given:unknown){
      current();
      const once=newOnce();
      const text=JSON.stringify({format:1,stage:'test',epoch:r.epoch,moment,once,call,given});
      const reply=await transport(socket,'/ask',text,{[SIGNATURE]:signed(peer!.key,'ask',text)},2500);
      current();
      need(reply.status===200 && isFrom(r.bridge,'answer',reply.text,reply.signature));
      const body=JSON.parse(reply.text);
      need(body.format===1 && body.once===once && typeof body.moment==='string' && body.moment.length>0);
      moment=body.moment;
      return body;
    }
    return await issueOwnerChange({review:r,signal,job,auth:host.auth,
      heldDecision:host.heldDecision.bind(host),signOwner:host.signOwner.bind(host),
      async sendOnce(message){
        need((await send('status',null)).refused==='moment');
        const status=await send('status',null), state=status.value;
        need(!status.refused && state?.speaks===1 && state.stage==='test' && state.epoch===r.epoch &&
          state.name===r.database && state.policy===r.policy && state.state==='ready');
        const answer=await send(ownerCall,message);
        need(equal(answer,{format:1,once:answer.once,moment,value:answer.value}));
        return answer.value;
      }},action);
  } catch { return 'unavailable' as const; }
}
