import { canonical, digestOf, sha256, type Manifest } from '../../../../internal/publishing/delivery.ts';
import type { inspectDocument } from './technical-dom.ts';

export type Candidate = {
  installation: string; site: string; workspace: string; stage: 'dev'|'test'|'production'; destination: string;
  candidateId: string; digest: string;
};
export type Inventory = {
  target: Candidate; origin: string; access: 'open'|'private'; search: boolean; policy: number;
  manifest: Manifest; redirects: { from: string; to: string; status: 301|302|307|308 }[];
};
export type Parser = (html: string) => Promise<ReturnType<typeof inspectDocument>>;
export type Row = {
  kind: 'page'|'structured'|'finding'|'link'|'redirect'; path: string; related: string|null;
  code: string; advice: string|null; priority: 'high'|'medium'|'review'|'info'; count: number; depth: number|null;
};
export const binding = (s: Inventory) => sha256(canonical([s.target,s.origin,s.access,s.search,s.policy,digestOf(s.manifest),s.redirects]));
const safe = (p: string) => typeof p === 'string' && p.length <= 512 && /^\/[a-zA-Z0-9_.~\/-]*$/.test(p) &&
  !p.startsWith('/-/') && !p.includes('//') && new URL(p,'https://test.invalid').pathname === p;
const advice = new Map(Object.entries({
  'title-missing':'Add one descriptive page title in the document head.',
  'title-multiple':'Resolve the page and template titles to one value.',
  'title-duplicate':'Compare the related page and distinguish their titles.',
  'description-absent':'Check whether omitting the description is intentional.',
  'description-multiple':'Choose a single summary from the page or template.',
  'description-duplicate':'Review the shared summary on both pages.',
  'language-missing':'Set the page language on the html element.',
  'heading-missing':'Check that the main page heading identifies its purpose.',
  'heading-gap':'Review heading levels in reading order.',
  'image-alt':'Supply a text alternative or an empty alt for a decorative image.',
  'link-name':'Give the link a meaningful accessible name and verify it with assistive technology.',
  'jsonld-invalid':'Correct the JSON syntax in the structured data block.',
  'jsonld-shape':'Review the type or graph of the structured data object.',
  'canonical-absent':'Check whether this page should declare a preferred address.',
  'canonical-multiple':'Emit only one preferred address in the head.',
  'canonical-invalid':'Check the absolute address against the approved origin and exact page routes.',
  'canonical-alternate':'Verify the related page is the intended preferred version.',
  'redirect-loop':'Remove the cycle and select a final page.',
  'redirect-collision':'Resolve the overlap between a redirect and a served route.',
  'redirect-chain':'Point directly to the final page after review.',
  'redirect-missing':'Select an existing page for the redirect.',
  'link-missing':'Review local links on this page against the complete route list.',
  'link-invalid':'Check malformed link addresses in this page.',
  'link-redirect':'Update the link to point directly at its intended final page.',
  'home-missing':'Verify the Home route before assessing reachability.',
  'unreachable':'Check whether visitors should reach this page from Home and add a relevant link if needed.',
  'bot-restriction':'Confirm the crawler-specific exclusion is intended.',
  noindex:'Confirm that this page should be excluded before changing indexing controls.',
  refresh:'Check whether the timed navigation is necessary and can be stopped.',
}));
const high = new Set(['title-missing','canonical-invalid','canonical-multiple','link-missing','redirect-loop','redirect-missing','redirect-collision','jsonld-invalid','home-missing']);
const review = new Set(['description-absent','canonical-absent','heading-gap','heading-missing','refresh','bot-restriction','noindex','redirect-chain']);
const order = { high: 0,medium: 1,review: 2,info: 3 };

export async function technicalReport(source: Inventory, files: ReadonlyMap<string,string>, parse: Parser) {
  const s = structuredClone(source);
  const { manifest,origin,redirects } = s;
  if (!/^https:\/\//.test(origin) || new URL(origin).origin !== origin ||
      !['open','private'].includes(s.access) || typeof s.search !== 'boolean' || !Number.isSafeInteger(s.policy) || s.policy < 1 ||
      manifest.format !== 1 || 'redirects' in manifest || !manifest.pages.length || manifest.pages.length > 200 ||
      manifest.media.length > 2000 || redirects.length > 200) throw Error('Unsupported inventory');
  const pages = new Map<string,string>(), media = new Set<string>(), rules = new Map<string,string>();
  let bytes = 0;
  for (const { path,file } of manifest.pages) {
    const html = files.get(file);
    if (!safe(path) || pages.has(path) || typeof html !== 'string' || Buffer.byteLength(html) > 262144 ||
        (bytes += Buffer.byteLength(html)) > 4194304 || sha256(html) !== file) throw Error('Incomplete pages');
    pages.set(path,html);
  }
  for (const { path } of manifest.media) {
    if (!safe(path) || pages.has(path) || media.has(path)) throw Error('Ambiguous media');
    media.add(path);
  }
  for (const { from,to,status } of redirects) {
    if (!safe(from) || !safe(to) || ![301,302,307,308].includes(status) || rules.has(from)) throw Error('Invalid rule');
    rules.set(from,to);
  }
  const rows = new Map<string,Row>();
  function add(kind: Row['kind'],path: string,code: string,related: string|null = null,depth: number|null = null,count = 1) {
    const key = JSON.stringify([kind,path,code,related]);
    const existing = rows.get(key);
    if (existing) { existing.count++; return; }
    if (rows.size >= 10000) throw Error('Report limit');
    const priority = kind !== 'finding' ? 'info' : high.has(code) ? 'high' : review.has(code) ? 'review' : 'medium';
    const fix = kind === 'finding' ? advice.get(code) : null;
    if (fix === undefined) throw Error('Unknown finding');
    rows.set(key,{ kind,path,related,code,priority,count,depth,advice:fix });
  }
  const resolved = new Map<string,string>();
  for (const { from,to,status } of redirects) {
    const seen = new Set<string>();
    let at = from;
    while (rules.has(at) && !seen.has(at) && !pages.has(at) && !media.has(at)) {
      seen.add(at);
      at = rules.get(at)!;
    }
    const collision = rules.has(at) && (pages.has(at) || media.has(at));
    if (collision) add('finding',from,'redirect-collision');
    else if (seen.has(at)) add('finding',from,'redirect-loop');
    else if (!pages.has(at)) add('finding',from,'redirect-missing');
    else {
      resolved.set(from,at);
      if (seen.size > 1) add('finding',from,'redirect-chain',at);
    }
    add('redirect',from,String(status),rules.has(to) || pages.has(to) ? to : null,seen.size);
  }
  const edges = new Map<string,Set<string>>(), titles = new Map<string,string>(), descriptions = new Map<string,string>();
  const states = new Map<string,string>();
  let linkCount = 0;
  for (const [path,html] of pages) {
    const data = await parse(html);
    for (const issue of data.issues) add('finding',path,issue);
    for (const [value,index,code] of [[data.title,titles,'title-duplicate'],[data.description,descriptions,'description-duplicate']] as const) {
      if (!value) continue;
      const first = index.get(value);
      if (first) { add('finding',path,code,first); add('finding',first,code,path); }
      else index.set(value,path);
    }
    const links = new Set<string>();
    edges.set(path,links);
    for (const raw of data.links) {
      if (++linkCount > 20000 || raw.length > 2048) throw Error('Link limit');
      const url = URL.parse(raw,origin+path);
      if (!url) { add('finding',path,'link-invalid'); continue; }
      if (!['https:','http:'].includes(url.protocol) || url.origin !== origin || media.has(url.pathname) ||
          url.pathname.startsWith('/-/')) continue;
      const to = url.pathname;
      if (!pages.has(to) && !rules.has(to)) { add('finding',path,'link-missing'); continue; }
      add('link',path,rules.has(to) ? 'via-redirect' : 'direct',to);
      const final = rules.has(to) ? resolved.get(to) : to;
      if (final) links.add(final);
      if (rules.has(to)) add('finding',path,final ? 'link-redirect' : 'link-missing',to);
    }
    const [address] = data.canonicals;
    const preferred = address && URL.parse(address);
    if (!data.canonicals.length) add('finding',path,'canonical-absent');
    else if (data.canonicals.length > 1) add('finding',path,'canonical-multiple');
    else if (!preferred || preferred.origin !== origin || preferred.href !== origin+preferred.pathname ||
      address !== preferred.href || !pages.has(preferred.pathname)) add('finding',path,'canonical-invalid');
    else if (preferred.pathname !== path) add('finding',path,'canonical-alternate',preferred.pathname);
    if (data.specific) add('finding',path,'bot-restriction');
    if (data.noindex && s.access === 'open' && s.search) add('finding',path,'noindex');
    states.set(path,s.access === 'private' ? 'private' : !s.search ? 'stage-excluded' : data.noindex ? 'noindex' :
      data.specific ? 'bot-restricted' : 'no-block-observed');
    if (data.blocks) add('structured',path,'jsonld-blocks',null,null,data.blocks);
  }
  const queue = pages.has('/') ? ['/'] : [], depth = new Map<string,number>();
  if (queue.length) depth.set('/',0);
  else add('finding','/','home-missing');
  for (const page of queue) for (const child of edges.get(page)!) {
    if (!depth.has(child)) { depth.set(child,depth.get(page)!+1); queue.push(child); }
  }
  for (const [path,state] of states) {
    if (queue.length && !depth.has(path)) add('finding',path,'unreachable');
    add('page',path,state,null,depth.get(path) ?? null);
  }
  return [...rows.values()].sort((a,b) => order[a.priority]-order[b.priority]);
}
