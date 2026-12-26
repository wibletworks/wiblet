// Trusted browser projection. Never attach this detached document or send its text to the client.
type Element = { textContent:string|null; getAttribute(k:string):string|null };
type Browser = { DOMParser:new()=>{ parseFromString(s:string,type:'text/html'):{querySelectorAll(selector:string):Element[]} } };
export function readFields(html:string) {
  const { DOMParser } = globalThis as unknown as Browser;
  const doc = new DOMParser().parseFromString(html,'text/html');
  const blocks = [...doc.querySelectorAll('script[type]')].filter(s=>
    s.getAttribute('type')!.split(';')[0]!.trim().toLowerCase()==='application/ld+json');
  if (blocks.length>32) throw Error('Too many structured blocks');
  const missing = [...doc.querySelectorAll('img')].flatMap((img,i)=>
    img.getAttribute('alt')===null && img.getAttribute('aria-hidden')!=='true' &&
    !['presentation','none'].includes(img.getAttribute('role')?.trim().toLowerCase() ?? '') ? [i+1] : []);
  const outsideHead = [...doc.querySelectorAll('body meta[name]')].some(tag=>
    ['robots','googlebot','bingbot'].includes(tag.getAttribute('name')!.trim().toLowerCase()) &&
    (tag.getAttribute('content') ?? '').toLowerCase().replace(/:\s+/g,':').split(/[,\s]+/).some(t=>t==='noindex'||t==='none'));
  return { blocks:blocks.map(b=>b.textContent ?? ''),missing,outsideHead };
}

export const topics = ['structured','sitemap','robots','indexing','links','accessibility','metadata','redirects'] as const;
export type Suggestion = {
  path:string; field:string; topic:typeof topics[number]; priority:'high'|'medium'|'review';
  code:string; impact:string; action:string;
};
export type Add = (row:Suggestion)=>void;
const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const text = (v:unknown):v is string => typeof v==='string' && !!v.trim();
function instant(v:unknown) {
  if (!text(v) || !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(v)) return;
  const day = v.slice(0,10), date = Date.parse(day);
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0,10)!==day) return;
  const at = Date.parse(v);
  return Number.isFinite(at) ? at : undefined;
}

export function structured(path:string,blocks:string[],origin:string,pages:Set<string>,add:Add) {
  let nodes = 0;
  const local = (v:unknown)=>text(v) && v.startsWith(origin+'/') && pages.has(v.slice(origin.length));
  for (const [i,raw] of blocks.entries()) {
    const issue = (pointer:string,code:string,impact:string,action:string) =>
      add({path,field:'jsonld['+(i+1)+']#'+pointer,topic:'structured',priority:code==='jsonld-invalid'?'high':'medium',code,impact,action});
    const shape = (at:string) => issue(at,'jsonld-shape','The entity cannot be identified reliably.',
      'Use a typed object or a nonempty graph of typed objects.');
    function visit(item:unknown,at:string,inherited:boolean,depth:number) {
      if (++nodes>256 || depth>8) throw Error('Structured data limit');
      if (!object(item)) return shape(at);
      const schema = Object.hasOwn(item,'@context') ? ['https://schema.org','https://schema.org/'].includes(stringValue(item['@context'])) : inherited;
      if (!schema) issue(at+'/@context','schema-context','The vocabulary is missing or outside this checker.',
        'Verify the approved Schema.org context without retrieving remote definitions.');
      if ('@graph' in item) {
        const graph = item['@graph'];
        if (!Array.isArray(graph) || !graph.length) shape(at+'/@graph');
        else graph.forEach((child,j)=>visit(child,at+'/@graph/'+j,schema,depth+1));
        if (!('@type' in item)) return;
      }
      const types = Array.isArray(item['@type']) ? item['@type'] : [item['@type']];
      if (!types.length || !types.every(text)) return shape(at+'/@type');
      if (!schema) return;
      if (types.includes('Event')) {
        if (!text(item.name)) issue(at+'/name','event-name','Visitors cannot match the event to the listing.',
          'Map the approved event name shown on the page.');
        const start = instant(item.startDate), end = instant(item.endDate);
        if (start===undefined) issue(at+'/startDate','event-start','The start date is absent or ambiguous.',
          'Use the confirmed calendar date or an ISO date and time with an explicit offset.');
        if ('endDate' in item && (end===undefined || start!==undefined && end<start)) issue(at+'/endDate','event-end',
          'The event interval is inconsistent.','Check both dates and time zones against the approved schedule.');
        const place = item.location;
        if (!object(place) || !(place['@type']==='Place' && text(place.name) && (text(place.address) ||
            object(place.address) && text(place.address.addressLocality)) ||
            place['@type']==='VirtualLocation' && text(place.url) && URL.parse(place.url)?.protocol==='https:')) {
          issue(at+'/location','event-location','The venue or online location needs review.',
            'Map a verified Place name and address or a public VirtualLocation URL. Never include private access links.');
        }
      }
      if (types.includes('BreadcrumbList')) {
        const list = item.itemListElement, root = at+'/itemListElement';
        if (!Array.isArray(list) || list.length<2) issue(root,'breadcrumb-length','The trail lacks a usable hierarchy.',
          'Map at least two visible breadcrumb items or omit this list.');
        else list.forEach((entry,j)=>{
          if (++nodes>256) throw Error('Breadcrumb limit');
          const field = root+'/'+j;
          if (!object(entry) || entry['@type']!=='ListItem') return shape(field);
          if (entry.position!==j+1) issue(field+'/position','breadcrumb-order','The trail can appear out of sequence.',
            'Number the displayed items in order starting at one.');
          if (!text(entry.name)) issue(field+'/name','breadcrumb-name','The route label is unclear.',
            'Use the corresponding visible navigation label.');
          if ((j<list.length-1 || 'item' in entry) && !local(entry.item)) issue(field+'/item','breadcrumb-target',
            'The destination is outside the approved page inventory.','Use an absolute approved page URL. The final item can omit its URL.');
        });
      }
    }
    let value:unknown;
    try { value = JSON.parse(raw); }
    catch { issue('','jsonld-invalid','The entire block may be ignored.','Correct the JSON syntax and rerun the audit.'); continue; }
    if (Array.isArray(value)) {
      if (!value.length) shape('');
      value.forEach((node,j)=>visit(node,'/'+j,false,0));
    } else visit(value,'',false,0);
  }
}
function stringValue(value:unknown) { return typeof value==='string' ? value : ''; }
