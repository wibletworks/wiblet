import { useState } from 'react';
import { Card,Empty,PageHead } from '../src/ui/parts.tsx';
import { advice,listings,type AuditWindow } from './seo-page-window.ts';

// A request token belongs to one actor, installation, site, stage, grant epoch and window.
// The parent replaces it immediately on navigation, refresh, revocation or a change of identity.
type Selection={token:string;stage:string;release:string;bundle:string;policy:number};
export function SeoPages({selection,token,result,next}:{selection:Selection;token:string;
  result:AuditWindow|{status:'denied'|'invalid'|'invalid-cursor'|'incomplete'|'unknown'|'unavailable'};
  next?:(cursor:string)=>void}) {
  if (!token || selection.token!==token || result.status!=='ok' || selection.stage!==result.stage || selection.release!==result.serving.releaseId ||
      selection.bundle!==result.bundle || selection.policy!==result.policy)
    return <Empty title="Page checks unavailable">Open the current release again to check your access.</Empty>;
  return <Window key={result.receipt} report={result} next={next}/>;
}
function Window({report,next}:{report:AuditWindow;next:((cursor:string)=>void)|undefined}) {
  const [fix,setFix]=useState(true), [text,setText]=useState(''), [listing,setListing]=useState('');
  const {counts,pages}=report;
  const shown=pages.filter(p=>(!fix || p.findings.length) && (!listing || listing===p.listing) &&
    [p.path,p.label,p.title??''].some(s=>s.toLowerCase().includes(text.trim().toLowerCase())));
  return <>
    <PageHead title="Page checks"/>
    <p>{report.stage} · {report.serving.releaseId} · {counts.findings} findings across {counts.affected} of {counts.pages} pages</p>
    <p>Checks use saved HTML. Search results and other sites haven’t been checked.</p>
    <div className="wb-tools">
      <div className="wb-segment" role="group" aria-label="Show pages">
        <button type="button" aria-pressed={fix} onClick={()=>setFix(true)}>To fix</button>
        <button type="button" aria-pressed={!fix} onClick={()=>setFix(false)}>Pages</button>
      </div>
      <label>Find in this set <input type="search" value={text} maxLength={128} onChange={e=>setText(e.target.value)}/></label>
      <label>Listing <select value={listing} onChange={e=>setListing(e.target.value)}>
        <option value="">All</option>{Object.entries(listings).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
    </div>
    <p role="status">Showing {shown.length} of {pages.length} pages in this set.</p>
    {!shown.length && <Empty title="No matches in this set">Try another filter or look at Pages.</Empty>}
    <div style={{overflowWrap:'anywhere'}}>{shown.map(p=><Card key={p.path} title={p.label || p.path} detail={p.address}>
      <p>{listings[p.listing]} · Incoming links {p.links} · Steps from Home {p.depth??'unknown'}</p>
      {fix?p.findings.map(code=><details key={code}><summary>{advice[code][0]}{code==='broken-link'?' ('+p.broken+')':
        code==='image-alt'?' ('+p.imagesWithoutAlt+')':code==='jsonld-invalid'?' ('+p.invalidJson+')':''}</summary>
        <p>{advice[code][1]}</p></details>):
        <dl><dt>Title</dt><dd>{p.title||'Missing'}</dd><dt>Description</dt><dd>{p.description||'Missing'}</dd>
          <dt>Preferred address</dt><dd>{p.preferred??'No verified local address'}</dd>
          <dt>Links to pages here</dt><dd>{p.outgoing.join(' · ')||'None'}</dd></dl>}
    </Card>)}</div>
    {report.next && (next?<button className="wb-button" type="button" onClick={()=>next(report.next!)}>Next set</button>:
      <p>More pages are available in the full report.</p>)}
  </>;
}
