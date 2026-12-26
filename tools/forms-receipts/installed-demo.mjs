// Private supervisor fixture. No listener, grants, signer or delivery implementation.
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { forms111 } from '../../internal/bridge/forms-pin.ts';
import { reviewedForms } from '../forms-notices/inputs.mjs';
import { compileForms, form, line, email, long, date } from '../../internal/publishing/form.ts';
import { sha256 } from '../../internal/publishing/delivery.ts';

const need = (ok, step) => { if (!ok) throw Error('Installed Test fixture refused: ' + step); };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const from = 'forms@example.invalid';
const build = '5d081d41e474641b587d91b055ffd97e32db48d7f1183b87fb68cb2d5b1789fb';

export function questionPage() {
  const { files, pin } = reviewedForms();
  const declare = (id, fields) => form(id, { to: 'forms.send', fields,
    privacy: files.get('site/'+id+'.ts.example').toString().match(/^const privacy = '([^']+)'$/m)[1] });
  const result = compileForms({ pin, files, draw: sha256('draw'), compiler: '1.0.0' }, [
    declare('enquiry', { name: line('Your name'), from: email('Email'), message: long('Message'), day: date('Which day?') }),
    declare('question', { from: email('Where can we reply?'), message: long('What would you like to know?') }),
  ], 'release');
  need(pin.digest === forms111 && result.snapshot.digest === build, 'package');
  return { ...result.snapshot.forms[1], html: result.html[1] };
}

export function checkTarget(pages, admin, path) {
  for (const origin of [pages, admin]) need(typeof origin === 'string' &&
    /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) && new URL(origin).origin === origin, 'origin');
  need(pages !== admin && typeof path === 'string' && /^\/[a-zA-Z0-9._/-]*$/.test(path) &&
    !path.includes('//') && new URL(path, pages).href === pages + path, 'page');
}

export function checkRows(data, ref, message) {
  const detail = message !== undefined;
  need(data.v === 1 && data.status === 'ok' && data.stage === 'test' && data.thing === 'question' &&
    data.page === 'one' && data.cursor === null && data.projection === (detail ? 'detail' : 'summary') &&
    same(data.rows, [{ref, version:1, values: detail ? {state:'new',message} : {state:'new'}}]), 'isolated projection');
}

// Fresh READ ONLY, READ COMMITTED observer connection, independent of the writer.
async function inspect(observer, b, evidence) {
  const args = [b.database,b.site,b.generation,b.candidate,b.policy,b.build,b.once,b.installation,b.epoch,b.owner,forms111];
  const base = ` FROM live.bridge b
    JOIN plugin_ops.current_release r ON r.database_id=b.name AND r.stage=b.stage AND r.enabled
    JOIN form_receipts.intake i ON i.plugin=r.plugin AND i.generation=r.generation AND i.candidate=r.candidate
    WHERE current_database()='wiblet_test' AND current_setting('transaction_read_only')='on'
      AND b.stage='test' AND b.name=$1 AND r.site=$2 AND r.generation=$3 AND r.candidate=$4
      AND r.plugin='forms' AND i.policy=$5 AND i.build=$6 AND i.nonce=$7 AND NOT i.closed
      AND i.expires>floor(extract(epoch FROM clock_timestamp())*1000)
      AND i.decision#>>'{scope,installation}'=$8 AND i.decision#>>'{scope,epoch}'=$9
      AND i.decision#>>'{scope,site}'=r.site AND i.decision#>>'{scope,database}'=r.database_id::text
      AND i.decision#>>'{scope,stage}'='test' AND i.decision#>>'{scope,owner}'=$10 AND r.package=$11`;
  need((await observer.query('SELECT 1'+base,args)).rowCount === 1, 'open intake');
  if (!evidence) return;
  const { receipt,key,message,digest } = evidence;
  const schema = 'p_test_' + createHash('sha256').update(b.database+':'+forms111).digest('hex').slice(0,40);
  const { rows } = await observer.query(`SELECT f.ref::text, f.entry::text AS number,
      r.schema_digest AS schema,r.layout,encode(sha256(convert_to(r.binding,'UTF8')),'hex') AS "bindingHash",
      encode(sha256(convert_to(j.authority,'UTF8')),'hex') AS "authorityHash"
    FROM live.attempts a JOIN notice_trial.forms_received f ON f.receipt=a.receipt AND f.xmin=a.xmin
    JOIN plugin_ops.current_release r ON r.database_id=f.name AND r.site=f.site AND r.package=f.consumer
      AND r.generation=f.activation AND r.candidate=f.release AND r.enabled AND r.stage='test' AND r.plugin='forms'
    JOIN plugin_ops.journal j ON j.receipt=a.receipt AND j.visitor_receipt=a.receipt AND j.ref=f.ref
      AND j.xmin=a.xmin AND j.notice='off' AND j.job IS NULL AND j.binding=r.binding AND j.operation='forms.send'
    JOIN form_receipts.pending q ON q.ref=f.ref AND q.receipt=a.receipt AND q.xmin=a.xmin
      AND q.kind='forms.received' AND q.state='pending'
    JOIN notice_trial.journal h ON h.receipt=a.receipt AND h.xmin=a.xmin AND h.state='off' AND h.revision=0
    JOIN notice_trial.decisions d ON d.receipt=a.receipt AND d.xmin=a.xmin AND d.status='off' AND d.job IS NULL
    JOIN ${schema}.enquiry e ON e._number=f.entry AND e.xmin=a.xmin AND e._version=1
    WHERE a.receipt=$1 AND a.key=$2 AND NOT a.rush AND a.form='question' AND f.form=a.form AND e.form=a.form
      AND e.state='new' AND e.message=$3 AND e."from"=$4 AND f.definition=$5 AND f.status='off' AND f.job IS NULL
      AND f.name=$6 AND f.site=$7 AND f.activation=$8 AND f.release=$9 AND f.policy=$10
      AND f.installation=$11 AND f.epoch=$12 AND f.consumer=$13 AND f.stage='test'`,
    [receipt,key,message,from,digest,b.database,b.site,b.generation,b.candidate,b.policy,b.installation,b.epoch,forms111]);
  need(rows.length===1 && uuid.test(rows[0].ref), 'committed OFF receipt');
  return Object.freeze({...rows[0],receipt,digest,form:'question',candidate:b.candidate,policy:b.policy});
}

export async function installedDemo({ pages, admin, path, visitorCookie, adminCookie, binding, observer, signal, select }) {
  checkTarget(pages,admin,path);
  const b = structuredClone(binding);
  need(b.stage==='test' && uuid.test(b.database) && b.build===build && visitorCookie && adminCookie &&
    visitorCookie!==adminCookie && signal instanceof AbortSignal && typeof select==='function', 'host');
  const { address,html,digest } = questionPage();
  const request = async (origin, route, cookie, body, extra={}) => {
    signal.throwIfAborted();
    const response = await fetch(origin+route,{redirect:'manual',method:body?'POST':'GET',body,
      signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),
      headers:{origin,...(cookie?{cookie}:{}),...extra}});
    return { status:response.status, location:response.headers.get('location'),
      cache:response.headers.get('cache-control'), text:await response.text() };
  };
  await inspect(observer,b);
  need((await request(pages,path,null)).status===401,'private page');
  const page = await request(pages,path,visitorCookie);
  need(page.status===200 && page.text.includes(html), 'published question');
  const key=randomUUID(), message='Synthetic question '+randomUUID();
  const send=(cookie,value)=>request(pages,address,cookie,new URLSearchParams({from,message:value,'wiblet-key':key}));
  need((await send(null,message)).status===401,'private Test');
  const first=await send(visitorCookie,message);
  const receipt=first.location?.slice('/-/received/'.length);
  need(first.status===303 && uuid.test(receipt) && first.location==='/-/received/'+receipt,'accepted');
  const retry=await send(visitorCookie,message);
  need(retry.status===303 && retry.location===first.location &&
    (await send(visitorCookie,message+' changed')).status===409,'stable retry');
  const confirmed=await request(pages,first.location,visitorCookie);
  need(confirmed.status===200 && confirmed.text.includes('<b>'+receipt.slice(0,8).toUpperCase()+'</b>') &&
    !confirmed.text.includes(message),'confirmation');
  const witness=await inspect(observer,b,{receipt,key,message,digest});
  signal.throwIfAborted();
  const revision=await select(witness);
  need(/^[a-f0-9]{64}$/.test(revision),'owner-selected revision');
  const read=async(action,expected,cookie=adminCookie)=>{
    const target=action==='menu'?{}:action==='export'?
      {thing:'question',revision,personal:false,snapshot:'',offset:0}:{page:'one',thing:'question'};
    const payload={v:1,stage:'test',action,...target,...(action==='detail'?{ref:witness.ref}:{})};
    const res=await request(admin,'/api/plugins/forms/read',cookie,JSON.stringify(payload),
      {'content-type':'application/json','x-forms-revision':revision});
    need(res.status===expected,action);
    if (expected===200) {
      need(res.cache==='private, no-store','uncached');
      return JSON.parse(res.text);
    }
    need(!res.text.includes(message),'private refusal');
  };
  await read('menu',403,null);
  const menu=await read('menu',200);
  need(menu.status==='ok' && menu.stage.at==='test' && menu.groups[0].items.some(i=>
    i.thing==='question' && i.read.id==='forms.read' && i.read.available===true),'menu');
  checkRows(await read('records',200),witness.ref);
  checkRows(await read('detail',200),witness.ref,message);
  await read('export',403);
  return Object.freeze({stage:'test',version:'1.1.1',receipts:1,read:'summary+detail',export:'denied',notification:'off'});
}
