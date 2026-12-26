// Public registration data only. The installation operator owns setup and approval.
import { registration } from './registered-client.ts';
import { endpoints } from './network.ts';

export function testDesktop(origin:string,clientId:string) {
  const callback='http://127.0.0.1/callback';
  if(typeof origin!=='string'||typeof clientId!=='string'||!/^https:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin)||
      Number(new URL(origin).port)<1024)throw Error('Expected private loopback HTTPS');
  const {resource}=registration({origin,clientId,callback});
  const issuer=Object.freeze({origin,clientId,callback});
  return Object.freeze({issuer,ownerConnections:true as const,resource,
    metadata:endpoints(origin).metadata,authorizationServer:endpoints(origin).issuer});
}
