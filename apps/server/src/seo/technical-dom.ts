// Structural browser subset keeps DOM globals out of the server's TypeScript environment.
interface Query {
  querySelector(selector:string): ElementView|null;
  querySelectorAll(selector:string): ElementView[];
}
interface ElementView extends Query {
  textContent:string|null; localName:string;
  getAttribute(name:string):string|null;
}
type Browser = { DOMParser:new () => {
  parseFromString(html:string,type:'text/html'): Query & { head:Query;documentElement:ElementView }
} };
// Run in the disposable offline browser only. Never attach the document or execute its scripts.
export function inspectDocument(html: string) {
  const { DOMParser } = globalThis as unknown as Browser;
  const doc = new DOMParser().parseFromString(html,'text/html');
  if (doc.querySelectorAll('*').length > 12000 || doc.querySelector('base[href]')) throw Error('Unsupported document');
  const issues: string[] = [];
  const clean = (s: string | null) => (s ?? '').trim().replace(/\s+/g,' ').toLowerCase();
  const titles = [...doc.head.querySelectorAll('title')].map(t => clean(t.textContent));
  const descriptions: string[] = [], canonicals: string[] = [];
  let noindex = false, specific = false;
  for (const meta of doc.head.querySelectorAll('meta')) {
    const name = clean(meta.getAttribute('name')), value = clean(meta.getAttribute('content'));
    if (name === 'description') descriptions.push(value);
    if (clean(meta.getAttribute('http-equiv')) === 'refresh') issues.push('refresh');
    if (value.replace(/:\s+/g,':').split(/[,\s]+/).some(word => word === 'none' || word === 'noindex')) {
      if (name === 'robots') noindex = true;
      if (name === 'googlebot' || name === 'bingbot') specific = true;
    }
  }
  for (const link of doc.head.querySelectorAll('link')) {
    if (clean(link.getAttribute('rel')).split(' ').includes('canonical')) canonicals.push(link.getAttribute('href') ?? '');
  }
  if (!titles[0]) issues.push('title-missing');
  if (titles.length > 1) issues.push('title-multiple');
  if (!descriptions[0]) issues.push('description-absent');
  if (descriptions.length > 1) issues.push('description-multiple');
  if (!clean(doc.documentElement.getAttribute('lang'))) issues.push('language-missing');
  if (!doc.querySelector('h1')) issues.push('heading-missing');
  let level = 0;
  for (const h of doc.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const next = Number(h.localName[1]);
    if (level && next > level+1) issues.push('heading-gap');
    level = next;
  }
  for (const img of doc.querySelectorAll('img:not([alt])')) {
    if (!['none','presentation'].includes(clean(img.getAttribute('role'))) && img.getAttribute('aria-hidden') !== 'true') issues.push('image-alt');
  }
  const links: string[] = [];
  for (const a of doc.querySelectorAll('a[href],area[href]')) {
    if (links.length >= 500) throw Error('Too many links');
    links.push(a.getAttribute('href')!);
    if (!clean(a.textContent) && !clean(a.getAttribute('aria-label')) && !clean(a.getAttribute('aria-labelledby')) &&
        !clean(a.getAttribute('title')) && ![...a.querySelectorAll('img')].some(i => clean(i.getAttribute('alt'))) &&
        !clean(a.getAttribute('alt'))) issues.push('link-name');
  }
  let blocks = 0;
  for (const script of doc.querySelectorAll('script[type]')) {
    if (clean((script.getAttribute('type') ?? '').split(';')[0]!) !== 'application/ld+json') continue;
    blocks++;
    try {
      const data: unknown = JSON.parse(script.textContent ?? '');
      const items = Array.isArray(data) ? data : [data];
      if (!items.length || items.some(item => !item || typeof item !== 'object' ||
          !(typeof item['@type'] === 'string' && item['@type'].trim() ||
            Array.isArray(item['@type']) && item['@type'].length && item['@type'].every((v: unknown) => typeof v === 'string' && v.trim()) ||
            Array.isArray(item['@graph']) && item['@graph'].length))) issues.push('jsonld-shape');
    } catch { issues.push('jsonld-invalid'); }
  }
  return { title: titles[0],description: descriptions[0],canonicals,links,noindex,specific,blocks,issues };
}
