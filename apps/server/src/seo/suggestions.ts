import { canonical,sha256 } from '../../../../internal/publishing/delivery.ts';
import { binding,technicalReport,type Parser } from './technical.ts';
import { approved,type ApprovedCopy } from './release-comparison.ts';
import { structured,type readFields,type Suggestion,type Add } from './suggestion-fields.ts';
import { checkRobots,checkSitemap } from './suggestion-outputs.ts';

export type Evidence = {
  copy:ApprovedCopy; actor:string; sponsor:string;
  outputs:{releaseId:string; bundle:string; robots:string|null; sitemap:string|null;
    responses:{path:string;status:number;robots:string[]}[]};
};
type Facts = Awaited<ReturnType<Parser>> & ReturnType<typeof readFields>;
export type Parse = (html:string)=>Promise<Facts>;
export function evidenceBinding(s:Evidence) {
  const {copy,outputs:o} = s;
  if (!approved(copy) || copy.inventory.target.stage!==copy.inventory.target.destination || copy.activation.releaseId!==o.releaseId || copy.activation.bundle!==o.bundle ||
      copy.inventory.manifest.pages.length>200 || copy.inventory.redirects.length>200 || copy.inventory.manifest.media.length>2000 ||
      !(o.robots===null || typeof o.robots==='string' && Buffer.byteLength(o.robots)<=65536) ||
      !(o.sitemap===null || typeof o.sitemap==='string' && Buffer.byteLength(o.sitemap)<=262144) ||
      o.responses.length!==copy.inventory.manifest.pages.length || !o.responses.every(r=>
        Number.isInteger(r.status) && r.status>=100 && r.status<600 && Array.isArray(r.robots) &&
        r.robots.length<=16 && r.robots.every(h=>typeof h==='string' && h.length<=1024))) return;
  return sha256(canonical([copy.activation,binding(copy.inventory),o]));
}

export async function suggestions(copy:ApprovedCopy,outputs:Evidence['outputs'],parse:Parse) {
  const {inventory:s,files} = copy;
  const rows:Suggestion[] = [];
  const add:Add = row=>{
    if (rows.length>=10000) throw Error('Too many suggestions');
    rows.push(row);
  };
  const data = new Map<string,Facts>();
  const base = await technicalReport(s,files,async html=>{
    const facts = await parse(html);
    data.set(sha256(html),facts);
    return facts;
  });
  const response = new Map(outputs.responses.map(r=>[r.path,r]));
  const pages = new Set(s.manifest.pages.map(p=>p.path)), media = new Set(s.manifest.media.map(m=>m.path));
  const rules = new Set(s.redirects.map(r=>r.from));
  const eligible = new Set<string>(), publicPages = new Set<string>();
  const privateStage = s.target.stage!=='production' || s.access!=='open';
  for (const page of s.manifest.pages) {
    const {path} = page;
    const d = data.get(page.file)!, http = response.get(path);
    if (!http) throw Error('Missing route evidence');
    structured(path,d.blocks,s.origin,pages,add);
    for (const i of d.missing) add({path,topic:'accessibility',field:'img['+i+']/@alt',priority:'medium',code:'image-alt',
      impact:'The purpose of this image may be unavailable to screen reader users.',
      action:'Describe its purpose using approved wording or set an empty alt if decorative. Check the accessible name.'});
    for (const [i,href] of d.links.entries()) {
      const url = URL.parse(href,s.origin+path);
      if (url && (url.origin!==s.origin || !['http:','https:'].includes(url.protocol) || media.has(url.pathname) ||
          url.pathname.startsWith('/-/') || pages.has(url.pathname) && !rules.has(url.pathname))) continue;
      const via = !!url && rules.has(url.pathname);
      add({path,field:'link['+(i+1)+']/@href',topic:'links',code:via?'link-redirect':url?'link-missing':'link-invalid',
        priority:via?'medium':'high',impact:via?'The link depends on a redirect.':'Visitors may reach an unavailable destination.',
        action:via?'Check the redirect chain and link directly to the approved final page.':'Select an existing route and verify the link using the keyboard.'});
    }
    const directives = http.robots.join(',').toLowerCase().replace(/:\s+/g,':').split(/[,\s]+/);
    const headerBlock = directives.some(v=>/^(?:noindex|none)$/.test(v) || (/^[\w-]+:(noindex|none)$/.test(v) && v!=='max-image-preview:none') || v.startsWith('unavailable_after:'));
    const general = http.robots.some(v=>!/^\s*(?!max-image-preview:|max-snippet:|max-video-preview:|unavailable_after:)[\w-]+\s*:/i.test(v) &&
      v.toLowerCase().replace(/:\s+/g,':').split(/[,\s]+/).some(w=>w==='noindex'||w==='none'));
    if (d.outsideHead) add({path,field:'body/meta[name=robots|googlebot|bingbot]',topic:'indexing',priority:'review',
      code:'robots-outside-head',impact:'Exclusion directives were found outside the document head.',
      action:'Confirm intent and move the directive into the head. Keep this route out of generated listings pending review.'});
    if (privateStage && s.access==='open') add({path,field:'stage.access',topic:'indexing',priority:'high',code:'stage-exposure',
      impact:'The nonproduction stage is configured for public access.',action:'Require authentication on all aliases. Never rely on crawler directives for access control.'});
    if (http.status!==200) add({path,field:'response.status',topic:'indexing',priority:'high',code:'page-status',
      impact:'The page lacks a successful response.',action:'Check the approved route and response status before listing this address.'});
    if (http.status===200 && !privateStage) publicPages.add(path);
    if ((privateStage || !s.search) && !general && !d.noindex) add({path,field:'response.X-Robots-Tag',topic:'indexing',
      priority:'high',code:'noindex-absent',impact:'The stage exclusion has no verified generic noindex signal.',
      action:'Verify a generic noindex directive on this response while preserving access controls.'});
    if (!privateStage && s.search && headerBlock) add({path,field:'response.X-Robots-Tag',topic:'indexing',priority:'review',
      code:'header-restriction',impact:'A response directive may exclude this route.',action:'Confirm indexing intent with the owner. Preserve intentional exclusions.'});
    if (!privateStage && s.search && http.status===200 && !headerBlock && !d.noindex && !d.specific && !d.outsideHead &&
        !rules.has(path) && !d.issues.includes('refresh') && d.canonicals.length===1 && d.canonicals[0]===s.origin+path) eligible.add(path);
  }
  for (const r of base) {
    if (r.kind!=='finding' || !r.advice || r.priority==='info' ||
        ['image-alt','link-missing','link-invalid','link-redirect','jsonld-invalid','jsonld-shape'].includes(r.code)) continue;
    const {code,path,priority} = r;
    const [topic,field,impact]:[Suggestion['topic'],string,string] =
      code.startsWith('title-') ? ['metadata','head/title','The search title may not identify this page.'] :
      code.startsWith('description-') ? ['metadata','head/meta[name=description]/@content','The summary may be missing or ambiguous.'] :
      code.startsWith('canonical-') ? ['indexing','head/link[rel~=canonical]/@href','A unique preferred public address is unconfirmed.'] :
      code.startsWith('redirect-') ? ['redirects','redirect.to','Visitors may not reach the intended page.'] :
      code==='link-name' ? ['accessibility','link.accessibleName','Assistive technology may announce a link without its purpose.'] :
      code==='language-missing' ? ['accessibility','html/@lang','Speech software may use incorrect pronunciation.'] :
      code.startsWith('heading-') ? ['accessibility','body/headings','Heading navigation may omit important structure.'] :
      code==='unreachable'||code==='home-missing' ? ['links','navigation.incoming','Visitors may not find this page from Home.'] :
      ['indexing',code==='refresh'?'head/meta[http-equiv=refresh]':code==='bot-restriction'?'head/meta[name=googlebot|bingbot]':'head/meta[name=robots]','Page directives may affect discovery or navigation.'];
    add({topic,field,impact,priority,path,code,action:r.advice});
  }
  checkSitemap(outputs.sitemap,s.origin,eligible,pages,add);
  checkRobots(outputs.robots,s.origin,publicPages,eligible,privateStage,add);
  const weight = {high:0,medium:1,review:2};
  rows.sort((a,b)=>weight[a.priority]-weight[b.priority]);
  return {rows,eligible:eligible.size};
}
