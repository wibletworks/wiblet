import { useState } from 'react';
import { Card,Empty } from '../src/ui/parts.tsx';
import type { FieldState,Opportunity,Override,Selection,SeoActions } from './seo-opportunities.ts';

type Review = {
  selection:Selection;token:string;
  answer:{token:string;report:Opportunity;draft?:FieldState};
  // Supply only for a currently granted field. The service still checks every save.
  editor?:Pick<SeoActions,'edit'> & {operationId:()=>string};
};
const sitemap={
  excluded:'Keep out of the sitemap under the current rules.',
  'check-canonical':'Check the preferred address before including this page.',
  'verify-delivery':'Check the public response and headers before including this page.',
};
export function SeoPageReview({selection,token,answer,editor}:Review) {
  const {report:r,draft}=answer;
  if (!token || token!==answer.token || selection.stage!==r.stage || selection.path!==r.path ||
      selection.release!==r.release || selection.destination!==selection.stage)
    return <Empty title="Review unavailable">Read this page again.</Empty>;
  return <div style={{overflowWrap:'anywhere'}}>
    <Card title="Approved page" detail={r.address}>
      <p>{r.stage} · {r.release}</p>
      <p>Title · {r.title??'Missing'}</p><p>Description · {r.description??'Missing'}</p>
      <p>{sitemap[r.sitemap]}</p>
      <p>JSON-LD scripts {r.structured.scripts} · Invalid JSON {r.structured.invalidJson}</p>
      {r.actions.map(a=><details key={a.code}><summary>{a.priority==='high'?'Check first':'Review'} · {a.reason}</summary>
        <p><code>{a.field}</code></p><p>{a.action}</p></details>)}
      {Object.entries({'Same title':r.sameTitle,'Same description':r.sameDescription,
        'Links here':r.graph.incoming,'Links from here':r.graph.outgoing}).map(([name,s])=>
        <details key={name}><summary>{name} · {s.total}</summary>
          <p>{s.paths.join(' · ')||'None'}{s.total>s.paths.length?' · First 12 shown':''}</p></details>)}
    </Card>
    {draft && <Editor key={JSON.stringify([token,draft.field,draft.revision])} draft={draft} selection={selection} editor={editor}/>}
  </div>;
}
function Editor({draft,selection,editor}:{draft:FieldState;selection:Selection;editor:Review['editor']}) {
  const [mode,setMode]=useState<Override['mode']>(draft.mode);
  const [text,setText]=useState(draft.value??'');
  const [status,setStatus]=useState('');
  const changed=mode!==draft.mode || mode==='override' && text!==draft.value;
  async function save() {
    if (!editor || status || !changed || mode==='override' && !text.trim()) return;
    setStatus('Saving…');
    try {
      const result=await editor.edit({...selection,field:draft.field,mode,value:mode==='override'?text:null,
        expected:draft.revision,operationId:editor.operationId()});
      if (result.status==='ok') return setStatus('Draft saved. The approved page is unchanged. Reopen to review the new revision.');
      if (result.status==='conflict') return setStatus('The draft changed. Reopen and compare before saving.');
    } catch { /* Never guess whether a write committed. */ }
    setStatus('Save unconfirmed. Reopen and check the draft before trying again.');
  }
  return <Card title={'Draft '+draft.field} detail="Changes need review and publication.">
    {!editor?<p>{draft.value??(draft.mode==='inherit'?'Inherited':'Omitted')}</p>:
      <fieldset disabled={!!status}><legend>Use on this page</legend>
        <label>Source <select value={mode} onChange={e=>setMode(e.target.value as Override['mode'])}>
          <option value="inherit">Use inherited value</option><option value="override">Write an override</option>
          {draft.field==='description' && <option value="omit">Omit description</option>}
        </select></label>
        {mode==='override' && <label>Search {draft.field} <input maxLength={8192} value={text} onChange={e=>setText(e.target.value)}/></label>}
        <button type="button" className="wb-button" disabled={!changed || mode==='override' && !text.trim()} onClick={save}>Save draft</button>
      </fieldset>}
    <p role="status">{status}</p>
  </Card>;
}
