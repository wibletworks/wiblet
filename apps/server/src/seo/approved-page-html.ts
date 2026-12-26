// Executed in a detached offline browser document. No page script or network access is required.
type NodeView = {
  textContent:string|null;
  getAttribute(key:string):string|null;
};
type Query = { querySelectorAll(selector:string):NodeView[] };
type Browser = { DOMParser:new()=>{parseFromString(html:string,type:'text/html'):Query & {head:Query}} };

export function readApprovedHtml(html:string) {
  const {DOMParser} = globalThis as unknown as Browser;
  const doc = new DOMParser().parseFromString(html,'text/html');
  if (doc.querySelectorAll('*').length>12000 || doc.querySelectorAll('base[href]').length)
    throw Error('Unsupported page');
  const clean = (s:string|null)=>(s ?? '').trim().replace(/\s+/g,' ');
  const titles = [...doc.head.querySelectorAll('title')].map(n=>clean(n.textContent));
  const descriptions:string[] = [], preferred:string[] = [];
  let noindex=false, restricted=false;
  for (const tag of doc.head.querySelectorAll('meta[name]')) {
    if (clean(tag.getAttribute('name')).toLowerCase()==='description') descriptions.push(clean(tag.getAttribute('content')));
  }
  for (const tag of doc.querySelectorAll('meta[name]')) {
    const name = clean(tag.getAttribute('name')).toLowerCase();
    const directives = clean(tag.getAttribute('content')).toLowerCase().replace(/:\s+/g,':').split(/[,\s]+/);
    if (!directives.includes('noindex') && !directives.includes('none')) continue;
    if (name==='robots') noindex=true;
    else if (name==='googlebot'||name==='bingbot') restricted=true;
  }
  for (const tag of doc.head.querySelectorAll('link[rel]')) {
    if (clean(tag.getAttribute('rel')).toLowerCase().split(' ').includes('canonical'))
      preferred.push(tag.getAttribute('href') ?? '');
  }
  const links = [...doc.querySelectorAll('a[href],area[href]')].map(n=>n.getAttribute('href')!);
  const imagesWithoutAlt = [...doc.querySelectorAll('img:not([alt])')].filter(n=>
    n.getAttribute('aria-hidden')!=='true' && !['none','presentation'].includes(clean(n.getAttribute('role')).toLowerCase())).length;
  let structured=0,invalidJson=0;
  for (const tag of doc.querySelectorAll('script[type]')) {
    if (clean(tag.getAttribute('type')).split(';')[0]!.trim().toLowerCase()!=='application/ld+json') continue;
    structured++;
    try { JSON.parse(tag.textContent ?? ''); } catch { invalidJson++; }
  }
  const images=[...doc.querySelectorAll('img[src]')].map(n=>n.getAttribute('src')!);
  const headings=[...doc.querySelectorAll('h1')].filter(n=>clean(n.textContent)).length;
  const language=!!clean(doc.querySelectorAll('html')[0]?.getAttribute('lang')??null);
  return {titles,descriptions,preferred,noindex,restricted,links,imagesWithoutAlt,structured,invalidJson,
    images,headings,language};
}
