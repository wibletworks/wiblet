import type {SiteAudit} from './site-audit.ts';
import {SiteAuditView} from './site-audit-view.tsx';
import {useState,useRef,useEffect} from 'react';
import type {AuditWindow} from './seo-page-window.ts';
import type {FieldState,Opportunity,Selection,SeoActions} from './seo-opportunities.ts';
import {SeoPages} from './seo-pages.tsx';
import {SeoPageReview} from './seo-page-review.tsx';
import {Empty} from '../src/ui/parts.tsx';

type Props={
  token:string;selection:Omit<Selection,'path'>;bundle:string;policy:number;
  answer:{token:string;result:AuditWindow};
  actions:SeoActions & {siteAudit?:SiteAudit};mayEdit:(path:string,field:FieldState['field'])=>boolean;
  next:(cursor:string)=>void;
};
export function TestSeo(props:Props){
  const {token,answer,selection,bundle,policy}=props,r=answer.result;
  if(!token||token!==answer.token||selection.stage!=='test'||selection.destination!=='test'||
     r.stage!=='test'||r.serving.releaseId!==selection.release||r.bundle!==bundle||r.policy!==policy)
    return <Empty title="Test report unavailable">Open the current Test release again.</Empty>;
  return <Review key={JSON.stringify([token,r.receipt,selection])} {...props}/>;
}
function Review({selection,answer,actions,token,bundle,policy,mayEdit,next}:Props){
  const [detail,setDetail]=useState<{report:Opportunity;draft?:FieldState}>();
  const [status,setStatus]=useState('');
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(detail)panel.current?.focus();},[detail]);
  async function open(path:string,field:FieldState['field']|null){
    setDetail(undefined);setStatus('Checking…');
    try{
      const audit=await actions.audit({...selection,path});
      if(audit.status!=='ok'||audit.result.bundle!==bundle||audit.result.policy!==policy||
        audit.result.release!==selection.release||audit.result.path!==path||audit.result.stage!=='test')throw Error();
      if(!field){setDetail({report:audit.result});setStatus('');return;}
      const read=await actions.inspect({...selection,path,field});
      if(read.status==='ok'&&read.result.field===field){
        setDetail({report:audit.result,draft:read.result});setStatus('');
      }else{setDetail({report:audit.result});setStatus('Draft field unavailable.');}
    }catch{setStatus('Reopen Test to check the current release and access.');}
  }
  return <>
    <SeoPages token={token} selection={{token,stage:'test',release:selection.release,bundle,policy}} result={answer.result} next={next}/>
    {actions.siteAudit&&<SiteAuditView selection={selection} bundle={bundle} policy={policy}
      run={actions.siteAudit} open={open} busy={status==='Checking…'}/>}
    <h2>Review a Test page</h2>
    {answer.result.pages.map(({path})=><fieldset key={path} disabled={status==='Checking…'}><legend>{path}</legend>
      {(['title','description'] as const).map(field=><button className="wb-button" key={field} type="button"
        onClick={()=>open(path,field)}>Review {field}</button>)}</fieldset>)}
    <p role="status">{status}</p>
    {detail&&<div ref={panel} tabIndex={-1} role="region" aria-label="Page details"><SeoPageReview selection={{...selection,path:detail.report.path}} token={token} answer={{token,...detail}}
      {...(detail.draft&&mayEdit(detail.report.path,detail.draft.field)?
        {editor:{edit:actions.edit,operationId:()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')}} :{})}/></div>}
  </>;
}
