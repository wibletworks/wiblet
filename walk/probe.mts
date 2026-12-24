import { createRequire } from 'node:module'; import { join } from 'node:path';
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const b = await chromium.launch(), page = await b.newPage(), cdp = await page.context().newCDPSession(page);
const shapes: [string, string, string][] = [
  ['text nl + br, caret in text', "e.append('All\\n',br())", "[e.firstChild,4]"],
  ['text nl + br, caret before br', "e.append('All\\n',br())", "[e,1]"],
  ['text nl nl, caret 4', "e.append('All\\n\\n')", "[e.firstChild,4]"],
  ['text nl nl nl(blank line), caret 5', "e.append('All\\n\\n\\n')", "[e.firstChild,5]"],
  ['text nlnl + br, caret in text', "e.append('All\\n\\n',br())", "[e.firstChild,5]"],
  ['text nlnl + br, caret before br', "e.append('All\\n\\n',br())", "[e,1]"],
  ['br br', "e.append('All',br(),br())", "[e,2]"],
  ['br br br', "e.append('All',br(),br(),br())", "[e,3]"],
  ['p p(br)', "e.append(p('All'),p(br()))", "[e.lastChild,0]"],
  ['p text br br', "e.append(p('All',br(),br()))", "[e.lastChild,2]"],
  ['empty', "", "[e,0]"], ['middle, line start', "e.append('All\\nmore')", "[e.firstChild,4]"], ['middle, blank line', "e.append('All\\n\\nmore')", "[e.firstChild,4]"],
];
for (const base of ['pre-wrap', 'normal']) for (const [name, make, at] of shapes) for (const how of ['type', 'ime', 'back']) {
  await page.setContent('<div id="e" contenteditable="plaintext-only"></div>');
  await page.evaluate(([make, at, base]: string[]) => { (window as any).Function('base', `const e=document.getElementById('e'),br=()=>document.createElement('br'),p=(...c)=>{const x=document.createElement('p');x.append(...c);return x};e.style.whiteSpace=base;e.style.whiteSpaceCollapse='preserve';${make};e.focus();const a=${at};getSelection().collapse(a[0],a[1]);`)(base); }, [make, at, base]);
  if (how === 'type') await page.keyboard.type('xy'); else if (how === 'back') await page.keyboard.press('Backspace');
  else { await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.insertText', { text: '日' }); }
  console.log(base, '|', name, '|', how, '|', await page.evaluate(() => { const show = (n: any): any => n.nodeType === 3 ? JSON.stringify(n.data) : `<${n.localName}>${[...n.childNodes].map(show).join('')}`; const s = getSelection()!; return [...document.getElementById('e')!.childNodes].map(show).join('') + '  @' + (s.anchorNode ? show(s.anchorNode).slice(0, 20) + ':' + s.anchorOffset : ''); }));
}
await b.close();
