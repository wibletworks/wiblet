import { SaxesParser } from 'saxes';
import type { Add } from './suggestion-fields.ts';

// This profile accepts one generated urlset with loc and optional lastmod only.
function locations(xml:string) {
  const list:string[] = [], stack:string[] = [];
  let value = '', loc:string|undefined, modified = false;
  function invalid():never { throw Error('Unsupported sitemap'); }
  const parser = new SaxesParser({xmlns:true});
  parser.on('doctype',invalid); parser.on('processinginstruction',invalid); parser.on('error',invalid);
  parser.on('opentag',tag=>{
    const name = tag.local;
    if (tag.uri!=='http://www.sitemaps.org/schemas/sitemap/0.9' ||
        Object.values(tag.attributes).some(a=>a.uri!=='http://www.w3.org/2000/xmlns/')) invalid();
    if (stack.length===0 && name==='urlset') { /* root */ }
    else if (stack.length===1 && name==='url') { loc=undefined; modified=false; }
    else if (stack.length===2 && (name==='loc' && loc===undefined || name==='lastmod' && loc!==undefined && !modified)) value='';
    else invalid();
    stack.push(name);
  });
  const content = (s:string) => {
    if (stack.length===3) value+=s;
    else if (s.trim()) invalid();
  };
  parser.on('text',content); parser.on('cdata',content); parser.on('closetag',()=>{
    const tag = stack.pop();
    if (tag==='loc') loc=value.trim();
    if (tag==='lastmod') modified=true;
    if (tag==='url') {
      if (!loc || list.length>=500) invalid();
      list.push(loc);
    }
  });
  parser.write(xml).close();
  return list;
}

export function checkSitemap(xml:string|null,origin:string,expected:Set<string>,pages:Set<string>,add:Add) {
  if (xml===null) {
    if (expected.size) add({topic:'sitemap',priority:'medium',path:'/sitemap.xml',field:'urlset',code:'sitemap-absent',
      impact:'Approved pages lack a generated discovery file.',action:'Generate a urlset containing only eligible canonical addresses.'});
    return;
  }
  let links:string[];
  try { links=locations(xml); }
  catch {
    add({topic:'sitemap',priority:'high',path:'/sitemap.xml',field:'urlset',code:'sitemap-format',
      impact:'Coverage cannot be verified for this XML profile.',action:'Check XML syntax, namespace, supported elements and limits before comparing routes.'});
    return;
  }
  const found = new Set<string>();
  for (const [i,url] of links.entries()) {
    const path = url.startsWith(origin+'/') ? url.slice(origin.length) : '';
    const field = 'urlset/url['+(i+1)+']/loc';
    if (!expected.has(path)) add({topic:'sitemap',priority:'high',path:pages.has(path)?path:'/sitemap.xml',field,code:'sitemap-excluded',
      impact:'This entry is outside verified public canonical coverage.',action:'Remove this entry until access, status, indexing and canonical checks pass.'});
    else if (found.has(path)) add({topic:'sitemap',priority:'medium',path,field,code:'sitemap-duplicate',
      impact:'The generated inventory repeats a page.',action:'Emit each approved canonical address once.'});
    found.add(path);
  }
  for (const path of expected) if (!found.has(path)) add({topic:'sitemap',priority:'medium',path,field:'urlset/url/loc',
    code:'sitemap-missing',impact:'This eligible page is missing from the generated inventory.',action:'Include this route when building the approved sitemap.'});
}

export function checkRobots(text:string|null,origin:string,publicPages:Set<string>,eligible:Set<string>,privateStage:boolean,add:Add) {
  const report = (field:string,code:string,impact:string,action:string,path='/robots.txt') =>
    add({topic:'robots',priority:'review',path,field,code,impact,action});
  if (text===null) {
    report('file','robots-absent','The generated crawler policy is missing.','Check the stage output. Enforce private access separately.');
    return;
  }
  let group = false, unsupported = false, advertised = false;
  const rules:{prefix:string;allow:boolean;field:string}[] = [];
  for (const [i,raw] of text.replace(/^\uFEFF/,'').split(/\r\n?|\n/).entries()) {
    if (i>=512) throw Error('Robots line limit');
    const line = raw.split('#',1)[0]!.trim();
    if (!line) continue;
    const field = 'line['+(i+1)+']';
    const parts = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!parts) { unsupported=true; continue; }
    const key = parts[1]!.toLowerCase(), value = parts[2]!;
    if (key==='sitemap') {
      if (privateStage || value!==origin+'/sitemap.xml') report(field,'robots-sitemap',
        'The advertised sitemap is private or outside this release profile.','Check the approved public sitemap address. Omit it on protected stages.');
      else advertised=true;
    } else if (key==='user-agent' && !group && value==='*') group=true;
    else if (group && (key==='allow'||key==='disallow') && (!value || /^\/[a-zA-Z0-9_.~/-]*$/.test(value))) {
      if (value) rules.push({prefix:value,allow:key==='allow',field});
    } else unsupported=true;
  }
  if (eligible.size && !advertised) report('Sitemap','robots-discovery','The public sitemap is not advertised here.',
    'If a public sitemap is available, check whether to advertise its absolute URL.');
  if (unsupported || !group) {
    report('User-agent','robots-profile','This policy is outside the supported literal prefix profile.',
      'Review groups and directives manually. No crawl permission was inferred.');
    return;
  }
  rules.sort((a,b)=>b.prefix.length-a.prefix.length || Number(b.allow)-Number(a.allow));
  for (const path of publicPages) {
    const match = rules.find(r=>path.startsWith(r.prefix));
    if (match && !match.allow) report(match.field,'robots-block',
      eligible.has(path) ? 'Crawlers may miss the listed page.' : 'Crawlers may miss exclusion or canonical directives.',
      'Review the matching rule. A public excluded page needs crawl access for noindex to be observed.',path);
  }
}
