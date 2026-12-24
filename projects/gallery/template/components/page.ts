import { text } from './marks.ts';

/** Everything around the page: the head, the name and the way about. */
export function page(path: string, title: string, main: string): string {
  const way = [['/', 'Visit'], ['/exhibitions', 'Exhibitions']].map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${text(title)}</title><style>${style}</style></head>`
    + `<body><header><a class="name" href="/">Ninefold Yard</a><nav aria-label="Site">${way}</nav></header><main>${main}</main><footer>Ninefold Yard is invented. So is everyone in it.</footer></body></html>`;
}

const style = `*{box-sizing:border-box}body{margin:0;font:18px/1.6 ui-sans-serif,system-ui,sans-serif;color:#20303a;background:#f7f3ea}a{color:inherit}
header,footer{display:flex;flex-wrap:wrap;gap:6px 28px;align-items:baseline;padding:20px 5vw}.name{font-weight:800;font-size:22px;text-decoration:none}nav{display:flex;gap:18px}nav [aria-current]{font-weight:700;text-decoration-thickness:3px}
main{padding:3vw 5vw 6vw;max-width:1180px}footer{border-top:2px solid #20303a;font-size:15px}
h1{margin:.2em 0;font-size:clamp(34px,5vw,60px);line-height:1.04;letter-spacing:-.03em;overflow-wrap:anywhere}h2{margin:.5em 0 0;font-size:26px;line-height:1.15;overflow-wrap:anywhere}
article{display:grid;gap:24px 48px;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))}
.frame{overflow:hidden;aspect-ratio:3/2;border-radius:6px;background:#ddd5c4}.frame img{display:block;width:100%;height:100%;object-fit:cover}.none{color:#5c5546;display:grid;place-items:center}
.by{font-size:24px;margin:.4em 0 0}.run,.room{margin:.2em 0;width:fit-content}.run{font-weight:700}.text{max-width:38em;white-space:pre-wrap}
.shelf{list-style:none;margin:32px 0 0;padding:0;display:grid;gap:40px 32px;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))}.shelf a{text-decoration:none}`;
