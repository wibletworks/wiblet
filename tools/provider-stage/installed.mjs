// Private supervisor. Each owner action is called separately by the operator.
// No ambient URL, credential, signer, visitor or automatic choice.
import {resendTestCapture} from '../../internal/plugin/resend-test-capture.mts';

function need(ok){if(!ok)throw Error('Private Test notice trial unavailable');}
export function noticePorts(bound,connect,clock){
  need(typeof bound.guardNotice==='function' && typeof connect==='function' && typeof clock==='function');
  return {connect,clock,guard:bound.guardNotice,resendTestCapture};
}
export function noticeTrial(runtime,session){
  const {origin,signal,reviewNotice,recordNotice}=runtime;
  need(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin) && new URL(origin).origin===origin &&
    typeof reviewNotice==='function' && typeof recordNotice==='function' && typeof session==='function');
  return {
    async settings(action,expected){
      need(['status','select','configure','withdraw'].includes(action));
      need(action==='status'?expected===undefined:/^[a-f0-9]{64}$/.test(expected));
      signal.throwIfAborted();
      const cookie=await session(origin);
      need(typeof cookie==='string' && cookie.length>0);
      const response=await fetch(origin+'/api/plugins/email/'+action,{method:'POST',redirect:'error',signal,
        headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({stage:'test',expected})});
      need(response.status===200 && response.headers.get('cache-control')==='no-store');
      const result=await response.json();
      need(result.stage==='test' && result.provider==='resend' && result.delivery==='off' && result.status==='ok');
      return result;
    },
    review:reviewNotice,
    async capture(receipt){
      signal.throwIfAborted();
      const answer=await recordNotice(receipt);
      need(answer.status==='recorded' && answer.captured===1);
      const replay=await recordNotice(receipt);
      need(replay.status==='held' && replay.captured===0);
      return {captured:1,duplicate:0};
    }
  };
}
