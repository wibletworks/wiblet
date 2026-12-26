import {useState} from 'react';
import {guidance,type Query,type Report,type SiteAudit} from './site-audit.ts';
import type {Selection,FieldState} from './seo-opportunities.ts';

type Props={selection:Omit<Selection,'path'>;bundle:string;policy:number;run:SiteAudit;
  open:(path:string,field:FieldState['field']|null)=>void;busy:boolean};

export function SiteAuditView({selection,bundle,policy,run,open,busy}:Props){
  const [issue,setIssue]=useState<Query['issue']>('all');
  const [priority,setPriority]=useState<Query['priority']>('all');
  const [prefix,setPrefix]=useState('/');
  const [report,setReport]=useState<Report>();
  const [message,setMessage]=useState('');
  const [pending,setPending]=useState(false);
  function reset(){setReport(undefined);setMessage('');}
  async function read(cursor:string|null){
    reset();setPending(true);
    try{
      const result=await run({...selection,issue,priority,prefix,limit:20,cursor});
      if(result.status!=='ok'||result.stage!==selection.stage||result.release!==selection.release||
        result.bundle!==bundle||result.policy!==policy){
        setMessage(result.status==='incomplete'?'Could not check every approved page.':
          result.status==='invalid'?'Enter a local path beginning with /.':'Reopen the current Test release and check access.');
        return;
      }
      setReport(result);
    }catch{setMessage('Reopen the current Test release and check access.');}
    finally{setPending(false);}
  }
  return <section aria-label="Whole site audit" style={{overflowWrap:"anywhere"}}>
    <h2>Whole site audit</h2>
    <p>Check all approved Test pages, including those with no path from Home. Draft changes appear after publication.</p>
    <form onSubmit={e=>{e.preventDefault();void read(null);}}>
      <fieldset disabled={busy||pending}><legend>Find issues across the release</legend>
        <label>Issue <select value={issue} onChange={e=>{reset();setIssue(e.target.value as Query['issue']);}}>
          <option value="all">All issues</option>
          {Object.entries(guidance).map(([id,[name]])=><option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Priority <select value={priority} onChange={e=>{reset();setPriority(e.target.value as Query['priority']);}}>
          <option value="all">All priorities</option><option value="high">High</option><option value="review">Review</option>
        </select></label>
        <label>Path starts with <input required maxLength={512} value={prefix} onChange={e=>{reset();setPrefix(e.target.value);}}/></label>
        <button className="wb-button" type="submit">Check whole site</button>
      </fieldset>
    </form>
    <p role="status">{pending?'Checking approved pages…':report?
      `${report.counts.matching} matching finding${report.counts.matching===1?'':'s'}. Across the release, ${report.counts.affected} of ${report.counts.pages} pages have findings. High priority · ${report.counts.high}.`:message}</p>
    {report&&<>
      <p>{report.counts.links} distinct local page links · {report.counts.broken} broken links · {report.counts.unreachable===null?
        'Home unavailable for depth checks':report.counts.unreachable+' pages unreachable from Home'}</p>
      <ol>{report.rows.map(row=><li key={row.code+row.path}>
        <strong>{row.priority==='high'?'High':'Review'} · {row.reason}</strong> <bdi>{row.path}</bdi>
        <p>{row.action}</p>
        {row.duplicatePath&&<p>Also used on <bdi>{row.duplicatePath}</bdi></p>}
        {row.imagePositions.length>0&&<p>Check images numbered {row.imagePositions.join(', ')} in document order
          {row.occurrences>row.imagePositions.length?' (first 12 shown)':''}. Count images with a src.</p>}
        {row.linkPositions.length>0&&<p>Check links numbered {row.linkPositions.join(', ')} in document order
          {row.occurrences>row.linkPositions.length?' (first 12 shown)':''}. Count anchors and image map areas with an href.</p>}
        <p>Occurrences {row.occurrences} · {row.incoming} linking pages · {row.outgoing} onward pages · Depth {row.depth??'unknown'}
          {row.preferredPath&&<> · Preferred page <bdi>{row.preferredPath}</bdi></>}</p>
        <button className="wb-button" type="button" disabled={busy} onClick={()=>open(row.path,row.field)}>
          {row.field?'Inspect '+row.field:'Inspect page'} on {row.path}</button>
      </li>)}</ol>
      {report.next&&<button className="wb-button" type="button" disabled={busy} onClick={()=>read(report.next)}>Next findings</button>}
    </>}
  </section>;
}
