// Optional trusted registration. No fallback to the forms.read MCP binding.
import { withInputSchema } from '../../../internal/operations/catalogue.mts';
import { canonical,sha256 } from '../../../internal/publishing/delivery.ts';
import { forms111 } from '../../../internal/bridge/forms-pin.ts';
import { defineOperation,type OperationHost } from './mcp/dispatch.ts';
import { exportQuery,formsExportSchema,projectExport,type ExportGrant,type ExportPage } from './forms-export.ts';

const id='plugin.forms.export';
const revision=sha256(canonical([id,forms111,formsExportSchema,'form-state-optional-message-v1']));
export const exportBinding=withInputSchema({owner:'core',id,major:1,revision,kind:'export',target:'stage-record',
  purpose:'Export one permitted page of Test enquiries as JSON.',input:id+'.request',output:id+'.reply',
  errors:'private-export',checks:['creator','current-release','exact-package','form','export','personal'],
  preconditions:['test'],retry:'reconcile',retention:'access audit',jobs:'none',preview:null,reverse:null,
  verify:id,guide:'docs/plugins/forms-export.md'},formsExportSchema);

type Tx={grant:ExportGrant;page:ExportPage}|undefined;
type Query=ReturnType<typeof exportQuery>;
export function formsExportOperation(host:OperationHost<Tx,Query>) {
  return defineOperation<Tx,Query,Record<string,string>>({
    binding:exportBinding,inputSchema:JSON.parse(JSON.stringify(formsExportSchema)),
    decode:raw=>exportQuery(JSON.stringify(raw)),
    hold(p,d,target,use){
      if(p.stage!=='test')throw Error('Unavailable');
      return host.hold(p,d,target,held=>{
        const {scope,transaction}=held;
        if(scope.destination!=='test'||scope.source.kind!=='core'||scope.source.revision!==revision||
          !/^[a-f0-9]{64}$/.test(scope.resource)) throw Error('Unavailable');
        if(target.action==='call' && (!transaction ||
          transaction.grant.binding!==sha256(canonical([p.installation,p.workspace,p.client,p.grant,p.agent,p.sponsor,
            scope.site,scope.stage,scope.resource,scope.restrictions]))))throw Error('Unavailable');
        return use({...held,allowed:async descriptor=>{
          if(!await held.allowed(descriptor))return false;
          return target.action==='list'||!!transaction && !transaction.grant.withdrawn.aborted &&
            transaction.grant.enabled && Date.now()<transaction.grant.expires;
        }});
      });
    },
    async run(tx,scope,q){
      if(!tx)throw Error('Unavailable');
      return JSON.parse(JSON.stringify(projectExport({publisher:'wiblet-works',plugin:'forms',version:'1.1.1',
        digest:forms111,actor:scope.agent,site:scope.site,stage:'test',binding:tx.grant.binding,revision:q.revision},
        q,tx.grant,tx.page)));
    },
    project:out=>out,
  });
}
