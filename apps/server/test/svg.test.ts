import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drawing, SVG_REASONS, type SvgReason } from '../src/svg.ts';
import { png } from './picture-kit.ts';

const NS = 'xmlns="http://www.w3.org/2000/svg"', XLINK = 'xmlns:xlink="http://www.w3.org/1999/xlink"', BOX = 'viewBox="0 0 24 12"';
const svg = (inside: string, more = '') => `<svg ${NS} ${BOX}${more && ` ${more}`}>${inside}</svg>`;
const read = (text: string | Buffer) => drawing(Buffer.from(text));
/** The same drawing as Wiblet writes it. */
const made = (text: string) => { const d = read(text); assert.ok(typeof d === 'object', `${JSON.stringify(d)}: ${text.slice(0, 120)}`); return d.bytes.toString(); };
const inside = (text: string, more?: string) => made(svg(text, more)).replace(/^<svg[^>]*>|<\/svg>$/g, '');
const refused = (why: SvgReason, ...files: (string | Buffer)[]) => { for (const file of files) assert.equal(read(file), why, file.toString().slice(0, 200)); };

test('an ordinary drawing stays as it is', () => {
  const plain = `<svg ${NS} ${BOX} width="24" height="12"><defs><linearGradient id="g"><stop offset="0" stop-color="#abc"/></linearGradient><path id="p" d="M0 0h4v4z"/></defs><g fill="url(#g)" transform="translate(1 2) rotate(5)"><use href="#p" x="3"/><path d="M1 1L2 2" style="fill:rgba(1,2,3,.5);stroke:url(#g)"/></g><text x="1">Hill &amp; <tspan>Yard</tspan></text></svg>`;
  const { bytes, width, height, words } = read(plain) as Exclude<ReturnType<typeof read>, string>;
  assert.deepEqual([bytes.toString(), width, height, words], [plain, 24, 12, true]);
  assert.equal(made(plain), made(made(plain)), 'and cleaning it again changes nothing');
  // Every one that a project here brings can be added too.
  for (const at of ['../../../projects/gallery/pictures/', '../../../projects/quarry-steps/pictures/', '../../../projects/quarry-steps/content/pictures/']) {
    const folder = fileURLToPath(new URL(at, import.meta.url));
    for (const file of readdirSync(folder)) assert.equal(typeof drawing(readFileSync(folder + file)), 'object', file);
  }
});

test('its size is what it says, or that of its viewBox, and it can always be made larger', () => {
  const size = (more: string) => { const d = read(`<svg ${NS} ${more}/>`); return typeof d === 'string' ? d : [d.width, d.height, /viewBox="([^"]*)"/.exec(d.bytes.toString())?.[1]]; };
  assert.deepEqual([size(BOX), size('width="100" height="50px"'), size('width="1in" height="2.54cm"'), size('width="100%" height="100%" viewBox="0,0,30,40"'), size('width="48" viewBox="0 0 24 12"')],
    [[24, 12, '0 0 24 12'], [100, 50, '0 0 100 50'], [96, 96, '0 0 96 96'], [30, 40, '0,0,30,40'], [48, 24, '0 0 24 12']]);
  assert.match(made(`<svg ${NS} ${BOX}/>`), /width="24" height="12"/, 'a page that gives it no size shows it at this one');
  assert.deepEqual(size('viewBox="0 0 100000 50000"')?.slice(0, 2), [10000, 5000], 'which stays inside what a picture may have, in the same shape');
  assert.deepEqual(size('width="900000000" height="0.01"')?.slice(0, 2), [50_000_000, 1]);
  for (const none of ['', 'width="100"', 'viewBox="0 0 0 10"', 'viewBox="a b c d"', 'width="-4" height="4"', 'width="1e999" height="4"']) assert.equal(size(none), 'size', none);
});

test('what programs leave behind and nobody sees is left out', () => {
  assert.equal(inside('<!-- made by --><metadata><rdf:RDF xmlns:rdf="r"/></metadata><sodipodi:namedview xmlns:sodipodi="s"><path d="M9 9"/></sodipodi:namedview><path xmlns:inkscape="i" inkscape:label="Hill" data-name="Hill" aria-label="x" d="M0 0"/>'), '<path d="M0 0"/>');
  // Older Illustrator: names for its namespaces, and its own file in a part that no browser draws.
  const illustrator = `<?xml version="1.0" encoding="utf-8"?><?xpacket begin?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [\n<!ENTITY ns_svg "http://www.w3.org/2000/svg">\n<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">\n<!ATTLIST svg onload CDATA "alert(1)">]>\n`
    + `<svg xmlns="&ns_svg;" xmlns:i="&ns_ai;" ${BOX} style="enable-background:new 0 0 24 12;" xml:space="preserve"><switch><foreignObject requiredExtensions="&ns_ai;" width="1" height="1"><i:pgfRef xlink:href="#a"/></foreignObject><g i:extraneous="self"><path d="M0 0"/></g></switch><i:pgf id="a">long</i:pgf></svg>\n<!-- end -->`;
  assert.equal(made(illustrator), `<svg ${NS} viewBox="0 0 24 12" style="enable-background:new 0 0 24 12;" xml:space="preserve" width="24" height="12"><switch><g><path d="M0 0"/></g></switch></svg>`);
  assert.equal(inside('<style type="text/css"><![CDATA[ /* a */ .a{fill:#fff} @media print{.a>.b{fill:url(#g)}} ]]></style><path class="a" d="M0 0"/>'), '<style type="text/css">  .a{fill:#fff} @media print{.a&gt;.b{fill:url(#g)}} </style><path class="a" d="M0 0"/>');
  assert.equal(inside(`<use ${XLINK} xlink:href="#p"/><path id="p" d="M0 0"/>`), '<use href="#p"/><path id="p" d="M0 0"/>');
  assert.equal(inside('<a href="https://elsewhere.example/" target="_top"><path d="M0 0"/></a><text>See <a href="#z">our <tspan>site</tspan></a> now</text>'), '<a><path d="M0 0"/></a><text>See <a>our <tspan>site</tspan></a> now</text>', 'a link, and not where it leads');
  assert.equal(inside(`<a ${XLINK} xlink:href="x"> x <path ${XLINK} xlink:href="#from" d="M0 0"/><g href="#a b"/></a><style>a{fill:red}g a.b{x:y}</style>`), '<a><path d="M0 0"/><g/></a><style>a{fill:red}g a.b{x:y}</style>', 'rules about links still find them, and a note of where a part came from is no address');
  assert.equal(inside('<path fill="var(--fill-0, #d9d9d9)" style="stroke:var(--line);fill-opacity:var(--o)"/><style>svg{--line:#111}</style>'), '<path fill="var(--fill-0, #d9d9d9)" style="stroke:var(--line);fill-opacity:var(--o)"/><style>svg{--line:#111}</style>');
  assert.equal(typeof read(`<?xml version="1.0" encoding="iso-8859-1"?>${svg('<filter><feOffset result="Effect(1)"/></filter>')}`), 'object');
  assert.equal(inside('<switch><g requiredExtensions="x"><path d="M1 1"/></g><path d="M0 0" transform="rotate(45)" transform-origin="center"/></switch><flowRoot><flowPara>x</flowPara></flowRoot>'), '<switch><path d="M0 0" transform="rotate(45)" transform-origin="center"/></switch>');
  assert.equal(inside('<use xlink:href="#b" href="#a"/><style>.a/**/.b,g/* x */g{font-family:"A // B"}</style>'), '<use href="#a"/><style>.a.b,g g{font-family:"A // B"}</style>');
  assert.equal(made('<svg viewBox="0 0 24 12"><path d="M0 0"/></svg>'), made(svg('<path d="M0 0"/>')), 'one copied out of a web page gets what makes it a file');
  assert.equal(made(`<v:svg xmlns:v="http://www.w3.org/2000/svg" ${BOX}><v:path d="M0 0"/></v:svg>`), made(svg('<path d="M0 0"/>')));
  assert.equal(made(`\ufeff\n<?xml version='1.0'?>${svg('<title>Hill<b xmlns="h"> x</b></title>')}`), made(svg('<title>Hill</title>')));
});

test('one that could run something is refused', () => {
  refused('code', svg('<script>alert(1)</script>'), svg('<script href="https://elsewhere.example/a.js"/>'), svg('<g><script type="text/plain"/></g>'), svg('<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script>'),
    `<svg xmlns:s="http://www.w3.org/2000/svg" ${NS} ${BOX}><s:script>1</s:script></svg>`, svg('', 'onload="alert(1)"'), svg('<path OnClick="alert(1)" d=""/>'), svg('<image href="data:," onerror="alert(1)"/>'), svg('<path onfocus = \'x\' tabindex="0"/>'),
    svg('<metadata><script>alert(1)</script></metadata>'), svg('<x:g xmlns:x="x" onclick="1"/>'), svg('<handler type="application/ecmascript"/>'));
  refused('page', svg('<foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" src="javascript:alert(1)"/></foreignObject>'), svg('<foreignObject requiredExtensions=""><p>x</p></foreignObject>'), svg('<style xmlns="http://www.w3.org/1999/xhtml">g{fill:red}</style>'));
  refused('moves', svg('<path d="M0 0"><animate attributeName="d" to="M1 1"/></path>'), svg('<a><set attributeName="href" to="javascript:alert(1)"/></a>'), svg('<animateTransform/>'), svg('<animateMotion/>'), svg('<style>@keyframes a{from{x:0}}</style>'));
  refused('unknown', svg('<iframe src="x"/>'), svg('<video/>'), svg('<img src="x"/>'), svg('<body/>'), svg('<Path d=""/>'));
});

test('one that asks for something elsewhere is refused, however that is written', () => {
  const at = 'https://elsewhere.example/x';
  refused('outside', svg(`<image href="${at}.png"/>`), svg(`<image ${XLINK} xlink:href="//elsewhere.example/x.png"/>`), svg(`<use href="${at}.svg#a"/>`), svg('<use href="other.svg#a"/>'), svg(`<use ${XLINK} href="#a" xlink:href="${at}#a"/>`), svg('<use href="java&#115;cript:alert(1)"/>'), svg(`<feImage href="${at}"/>`),
    svg(`<linearGradient href="${at}#g"/>`), svg(`<path fill="url(${at}#g)"/>`), svg(`<path fill="URL( '${at}' )"/>`), svg(`<path style="fill:url(&quot;${at}&quot;)"/>`), svg(`<path filter="url(data:image/svg+xml,x#f)"/>`), svg(`<g mask="url(#a) url(${at})"/>`),
    svg(`<style>@import "${at}.css";</style>`), svg(`<style>@IMPORT url(${at});</style>`), svg(`<style>path{fill:url(${at})}</style>`), svg(`<style>path{fill:url(/**/${at})}</style>`), svg(`<style>path{mask:image-set("${at}" 1x)}</style>`), svg(`<style>path{mask:src("${at}")}</style>`), svg(`<style>@namespace "${at}";</style>`),
    `<?xml-stylesheet href="${at}.css"?>${svg('')}`, `<!DOCTYPE svg [<!ENTITY e SYSTEM "file:///etc/passwd">]>${svg('<text>&e;</text>')}`, `<!DOCTYPE svg [<!ENTITY % e SYSTEM "${at}">%e;]>${svg('')}`, `<!DOCTYPE svg [<!ENTITY e PUBLIC "a" "${at}">]>${svg('')}`);
  refused('style', svg(`<style>path{fill:u/**/rl(${at})}</style>`), svg(`<rect style='font-family:"/*";fill:url(${at});stroke:"*/"'/>`), svg(`<rect style='a:"/*";mask-image:image-set("${at}" 1x);b:"*/"'/>`), svg(`<style>a{b:"/*"}c{d:url(${at})}e{f:"*/"}</style>`), svg('<rect style="fill://**/*x"/>'), svg('<rect style="fill:&quot;x"/>'),
    svg('<style>[x]{fill:red}</style>'), svg('<style>g:nth-child(2){fill:red}</style>'), svg('<style>.a{.b{x:y} fill:red}</style>'), svg('<style>svg{--v:url(#a)}</style>'), svg('<g style="--v:url(#a)"/>'), svg('<style>.a{b:"}"}</style>'), svg('<g style="--v:var(--x,(;))url(#a)"/>'), svg('<g style="--v:&quot;;&quot;url(#a)"/>'), svg('<g style="--v:{;}url(#a)"/>'), svg('<style>g{--v:var(--w)}</style>'), svg(`<style>svg{--d:path('M0 0h1')}.p{d:var(--d)}</style>`), svg('<path clip-path="polygon(var(--a))"/>'), svg('<path style="stroke-dasharray:VAR(--a)"/>'), svg('<path marker-mid="var(--a)"/>'), svg(`<g style="--v:'${'M1 1'.repeat(300)}'"/>`), svg('<path fill="url(\u00a0#a)"/>'),
    svg(`<style>path{fill:\\75rl(${at})}</style>`), svg(`<path fill="\\75 rl(${at})"/>`), svg(`<path style="fill:\\000075rl(${at})"/>`), svg('<style>path{width:expression(alert(1))}</style>'), svg('<style>@supports (x:y){}</style>'), svg('<path fill="url(#a"/>'), svg('<style>path{fill:url(#a</style>'), svg('<style><path/></style>'), svg('<style>/* never ends</style>'));
  refused('font', svg('<style>@font-face{font-family:a;src:url(data:font/woff2;base64,AAAA)}</style>'), svg(`<style>@font-face{src:local("x")}</style>`), svg('<font><font-face/></font>'));
});

test('a picture inside it has to be one that could be added by itself', () => {
  const kept = (type: string, bytes: Buffer) => `<image width="4" height="3" href="data:${type};base64,${bytes.toString('base64')}"/>`;
  assert.equal(inside(kept('image/png', png(4, 3))), kept('image/png', png(4, 3)));
  assert.equal(inside(`<image width="4" height="3" ${XLINK} xlink:href="data:image/jpg;base64,\n${png(4, 3).toString('base64')}"/>`), kept('image/png', png(4, 3)), 'called what it is');
  refused('inner', svg(kept('image/svg+xml', Buffer.from(svg('<script/>')))), svg(kept('text/html', Buffer.from('<script>'))), svg(kept('image/png', Buffer.from('<svg onload="x"/>'))), svg(kept('image/png', png(4, 3).subarray(0, 30))), svg('<image href="data:image/png,abc"/>'), svg(kept('image/png', png(10_000, 10_000))));
});

test('one that would hold up a browser is refused, and none holds up the server', () => {
  const slowest = (text: string) => { const from = performance.now(), is = read(text); return [typeof is === 'string' ? is : 'taken', performance.now() - from] as const; };
  const quick = (file: string, is: string) => { const from = performance.now(); assert.equal(typeof read(file), is, file.slice(100, 160)); const took = performance.now() - from; assert.ok(took < 5000, `${Math.round(took)} ms for ${file.slice(100, 160)}`); };
  const lol = `<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa">${[...'bcdefghi'].map((c, i) => `<!ENTITY ${c} "${`&${'abcdefgh'[i]};`.repeat(10)}">`).join('')}]>${svg('<text>&i;</text>')}`;
  refused('damaged', lol);
  refused('heavy', `<!DOCTYPE svg [<!ENTITY a "${'a'.repeat(100_000)}">]>${svg(`<text>${'&a;'.repeat(100_000)}</text>`)}`);
  const uses = svg(`<path id="u0" d="M0 0"/>${Array.from({ length: 30 }, (_, i) => `<g id="u${i + 1}"><use href="#u${i}"/><use href="#u${i}"/></g>`).join('')}`), fills = svg(Array.from({ length: 30 }, (_, i) => `<pattern id="f${i + 1}"><path fill="url(#f${i})"/><path style="fill:url('#f${i}')"/></pattern>`).join(''));
  const classes = svg(`<style>${Array.from({ length: 30 }, (_, i) => `.c${i},.x{fill:url(#f${i})}`).join('')}</style>${Array.from({ length: 30 }, (_, i) => `<pattern id="f${i + 1}"><path class="c${i}"/><path class="b c${i}"/></pattern>`).join('')}`);
  refused('heavy', svg(`<g ${Array.from({ length: 200 }, (_, i) => `xmlns:n${i}="n"`).join(' ')}/>`), uses, fills, classes, svg('<g id="a"><use href="#a"/></g>'), svg('<g>'.repeat(5000) + '</g>'.repeat(5000)), svg(Array.from({ length: 20_000 }, (_, i) => `<g id="n${i + 1}"><use href="#n${i}"/></g>`).reverse().join('')));
  const many = `<clipPath id="c">${'<path d="M0 0"/>'.repeat(50)}</clipPath>${'<path clip-path="url(#c)" d="M0 0"/>'.repeat(5000)}`;
  assert.equal(typeof read(svg(many)), 'object', 'a map with thousands of parts is fine');
  for (const odd of ['<svg '.repeat(100_000), svg('<path '.repeat(100_000)), svg(`<path ${'a="'.repeat(100_000)}`), svg(`<style>${'/*'.repeat(200_000)}</style>`), svg(`<style>${'{'.repeat(450_000)}</style>`), svg(`<style>${'"'.repeat(450_001)}</style>`), svg(`<style>.${'a'.repeat(450_000)}:{}</style>`), svg(`<style>${'a '.repeat(200_000)}:{}</style>`), svg(`<style>${'url('.repeat(100_000)}</style>`), `<!DOCTYPE svg [${'<!ENTITY '.repeat(100_000)}`, `<svg width="${'9'.repeat(500_000)}x"/>`])
    quick(odd, 'string');
  const n = (many: number, each: (i: number) => string) => Array.from({ length: many }, (_, i) => each(i)).join('');
  // The same with names written another way, with signs at every point, with what is inside a group, and with one long line.
  refused('unknown', svg('<use href="#%75"/>'), svg('<use href="#a b"/>')); refused('style', svg('<path fill="url(#%66)"/>'));
  refused('heavy', svg(n(12, i => `<marker id="m${i + 1}"><path d="${'M1 1'.repeat(250)}" marker-mid="url(#m${i})"/></marker>`)), svg(n(12, i => `<pattern id="p${i + 1}"><g fill="url(#p${i})">${'<path d="M0 0"/>'.repeat(300)}</g></pattern>`)),
    svg(`<path id="l" d="${'M1 1'.repeat(200_000)}"/>${'<use href="#l"/>'.repeat(1000)}`), svg(`<style>@media all{${n(30, i => `.c${i}{mask:url(#f${i})}`)}}</style>${n(30, i => `<mask id="f${i + 1}"><g class="c${i}"/><g class="c${i}"/></mask>`)}`));
  // One pattern for the inside and the edge, one mask many times, one that is handed down or lent, a name with an odd space in it, and paths in a style.
  const masks = (mask: (i: number) => string) => svg(n(10, i => `<mask id="m${i + 1}">${mask(i)}</mask>`)), line = `path('${'M1 1'.repeat(100_000)}')`;
  refused('heavy', svg(n(30, i => `<pattern id="p${i + 1}"><path fill="url(#p${i})" stroke="url(#p${i})"/></pattern>`)), masks(i => `<g mask="url(#m${i})">${'<path mask="inherit"/>'.repeat(100)}</g>`), masks(i => `<g mask="url(#m${i})">${'<path class="k"/>'.repeat(100)}</g>`).replace('<mask', '<style>.k{mask:inherit}</style><mask'),
    masks(i => `<g style="mask:url(#m${i})${`,url(#m${i})`.repeat(50)}"/>`), svg(`<marker id="k">${'<path fill="context-fill"/>'.repeat(300)}</marker>${n(8, i => `<pattern id="p${i + 1}"><path d="M0 0" marker-start="url(#k)" fill="url(#p${i})"/></pattern>`)}`),
    svg(`<style>${n(30, i => `.a\u1680c${i}{mask:url(#m${i})}`)}</style>${n(30, i => `<mask id="m${i + 1}">${`<g class="a\u1680c${i}"/>`.repeat(2)}</mask>`)}`),
    svg(`<path id="l" style="d:${line}"/>${'<use href="#l"/>'.repeat(20_000)}`), svg(`<style>.a{d:${line}}</style>${'<path class="a"/>'.repeat(20_000)}`), svg(`<marker id="k">${'<path/>'.repeat(5000)}</marker><path style="d:${line}" marker-mid="url(#k)"/>`));
  // What a pattern takes over from around it, a path that is hidden behind an empty one, and the two ends of a line.
  refused('heavy', svg(n(30, i => `<g fill="url(#p${i})"><pattern id="p${i + 1}"><path d="M0 0h9"/><path d="M0 0h9"/></pattern></g>`) + '<path fill="url(#p30)"/>'), svg(n(30, i => `<g marker-end="url(#p${i})"><marker id="p${i + 1}"><path d="M0 0h9"/><path d="M0 0h9"/></marker></g>`) + '<path marker-end="url(#p30)"/>'),
    svg(`<marker id="k">${'<path/>'.repeat(5000)}</marker><polyline d="" points="${'0 0 9 9 '.repeat(50_000)}" marker-mid="url(#k)"/>`), svg(n(30, i => `<marker id="p${i + 1}"><line style="marker:url(#p${i})"/></marker>`)));
  refused('style', svg(`<g style="d:path('M0 0')"><path style="d:inherit"/></g>`));
  assert.equal(typeof read(svg('<g fill="url(#p)"><defs><pattern id="p"><path d="M0 0h9"/></pattern></defs><path d="M0 0h9"/></g>')), 'object', 'a pattern beside what it fills');
  quick(svg('<?xml encoding="iso-8859-1"?>'.repeat(16_000) + `<desc>${'a'.repeat(3_500_000)}</desc>`), 'object');
  // Rules and names that meet too often, for one part and for all that is around another.
  const met = (k: number, inside: string) => `<style>${'.a,'.repeat(k)}.a{fill:url(#p)}</style><g class="${'a '.repeat(k)}">${inside}</g>`;
  quick(svg(`<pattern id="p"/>${met(20_000, '')}`), 'object'); quick(svg(met(400, '<pattern id="p"/><path fill="url(#p)"/>')), 'object'); quick(svg(`<pattern id="p"/><style>${'.a,'.repeat(20_000)}.a{fill:url(#p)}</style>${'<g class="a">'.repeat(150)}${'</g>'.repeat(150)}`), 'string');
  quick(svg(`<style>${'.a'.repeat(100_000)}{fill:url(#p)}</style><pattern id="p"/>${'<g class="a"/>'.repeat(10_000)}`), 'string'); quick(svg(`<style>${`.${'L'.repeat(100_000)} g{fill:url(#p)}`.repeat(10)}</style><pattern id="p"/><g class="${'L'.repeat(100_000)}">${'<g/>'.repeat(90_000)}</g>`), 'string');
  quick(svg(`<style>${'b g,'.repeat(900_000)}g{fill:url(#p)}</style>`), 'string'); quick(svg(`<style>${'{}'.repeat(1_900_000)}</style>`), 'string');
  // What a browser takes for the end of something else, right before a rule.
  refused('style', ...['-->', '@media x;', '@media x @charset "utf-8";', ';', '--a', ' b'.repeat(12)].map(odd => svg(`<style>${odd} .a{fill:url(#p)}</style>`)));
  // The lines, arrows and bars of a chart, as people write them.
  assert.equal(typeof read(svg(`<style>.links path{marker-end:url(#k);font-family:inherit}.bars rect.b{fill:url(#h)}</style><marker id="k"><path d="M0 0L9 9"/></marker><pattern id="h"><rect width="2"/></pattern><g class="links">${`<path marker-start="url(#k)" marker-end="url(#k)" d="${'M1 1'.repeat(1250)}"/>`.repeat(100)}</g><g class="bars">${'<rect class="b"/>'.repeat(500)}</g>`)), 'object');
  assert.equal(typeof read(svg(n(100, i => `<linearGradient id="g${i + 1}" href="#g${i}"/>`))), 'object');
  // The arrowheads that Inkscape draws take the colour of their line, which is nearly always a plain one.
  assert.equal(typeof read(svg(`<marker id="k"><path d="M0 0" style="fill:context-stroke"/></marker><linearGradient id="g"><stop offset="0"/></linearGradient>${'<g stroke="url(#g)"><path d="M0 0L1 1" marker-end="url(#k)" stroke="url(#g)"/></g>'.repeat(2000)}`)), 'object');
  const lengthy = 'x'.repeat(16_500);
  quick(svg(`<style>${n(100, i => `g{fill:url(#${lengthy}${i})}`)}</style>${n(100, i => `<linearGradient id="${lengthy}${i}"/>`)}${'<g/>'.repeat(8000)}`), 'object');
  quick(svg(`<linearGradient id="${lengthy}"/><style>g{fill:url(#${lengthy});stroke:url(#${lengthy})}</style>${'<g/>'.repeat(99_000)}`), 'object');
  // What an ordinary program writes for a map with thousands of classes and gradients is neither slow nor too much.
  const map = svg(`<style>${n(5000, i => `.c${i}{fill:url(#g${i})}`)}</style>${n(5000, i => `<linearGradient id="g${i}"><stop offset="0"/></linearGradient>`)}${n(20_000, i => `<path class="c${i % 5000}" d="M0 0L1 1"/>`)}`);
  assert.equal(slowest(map)[0], 'taken');
  for (const [file, said] of [[map, 'taken'], [svg(`<style>${'g{fill:url(#b)}'.repeat(25_000)}</style><pattern id="b"/>${'<g/>'.repeat(25_000)}`), 'heavy'], [svg(`<style>${'q{fill:url(#b)}'.repeat(25_000)}</style>${'<g/>'.repeat(25_000)}`), 'taken'], [svg(`<style>${'.a,'.repeat(100_000)}.a{fill:${'url(#a)'.repeat(80_000)}}</style><g/>`), 'heavy'], [svg(`<style>${'b/**/'.repeat(180_000)}</style>`), 'taken'], [svg(`<style>${`@charset "utf-8" `.repeat(50_000)}</style>`), 'taken'], [svg(`<g style="${'fill:url(#a)'.repeat(70_000)}"/>`), 'taken'], [svg(`<style>g{fill:${'url(#a)'.repeat(280_000)}}</style>`), 'taken'],
    [svg('<g/>'.repeat(900_000)), 'heavy'], [svg(n(30_000, i => `<g ${n(20, j => `xmlns:a${(i + j) % 95}="x"`).replaceAll('"xmlns', '" xmlns')}/>`)), 'heavy'], [svg(`<g ${n(900, i => `x${i}="${'('.repeat(1000)}" `)}/>`), 'taken']] as const) {
    const [is, took] = slowest(file); assert.equal(is, said, file.slice(100, 200)); assert.ok(took < 5000, `${Math.round(took)} ms for ${file.slice(100, 160)}`);
  }
  for (const long of [svg(`<path style="${'('.repeat(300_000)}"/>`), svg(`<style>${'q{b:c}'.repeat(50_000)}</style>`), svg(`<style>${'b '.repeat(450_000)}</style>`), svg(`<text>${'&amp;'.repeat(190_000)}</text>`), svg(`<path d="${' '.repeat(900_000)}"/>`), svg(`<path fill="${' '.repeat(900_000)}x"/>`), svg(`<path fill="${'-'.repeat(900_000)}x"/>`)]) quick(long, 'object');
});

test('one that a browser might read another way than Wiblet is refused', () => {
  refused('damaged', svg('<g></svg>'), `${svg('')}<svg/>`, `${svg('')} x`, svg('<path d="a" d="b"/>'), svg('<path d=a />'), svg('<path d="<"/>'), svg('<path d/>'), svg('a & b'), svg('&nbsp;'), svg('&#0;'), svg('&#xD800;'), svg('\0'), svg('<!-- a -- b -->'), svg('<path d=""class=""/>'), svg('<path/ >'), svg('</g>'), svg('<text>]]></text>'), svg('<![CDATA[x'), svg('<!DOCTYPE x>'), '<svg',
    Buffer.concat([Buffer.from(svg('<text>')), Buffer.from([0xff, 0xfe])]), svg('<g').slice(0, -6));
  refused('encoding', `<?xml version="1.0" encoding="utf-7"?>${svg('')}`, `<?xml version="1.0" encoding='ISO-8859-1'?>${svg('<text>é</text>')}`, Buffer.from(`\ufeff${svg('')}`, 'utf16le'), Buffer.from([0x1f, 0x8b, 8, 0]));
  refused('kind', '', '<html/>', `<x xmlns="x">${svg('')}</x>`, `<svg xmlns="http://elsewhere.example/" ${BOX}/>`);
});

test('nothing it writes can be read as more than it is', () => {
  assert.equal(inside('<title>&lt;script&gt;&amp;lt;</title><path id="&quot;&gt;&lt;script&gt;" d="M0&#10;0"/>'), '<title>&lt;script&gt;&amp;lt;</title><path id="&quot;&gt;&lt;script&gt;" d="M0&#10;0"/>');
  assert.equal(inside('<text><![CDATA[<script>alert(1)</script>]]></text>'), '<text>&lt;script&gt;alert(1)&lt;/script&gt;</text>');
  refused('style', svg('<style>a{}&lt;/style&gt;&lt;script&gt;</style>'));
  for (const words of Object.values(SVG_REASONS)) assert.match(words, /^[A-Z].*\.$/);
});

test('what is put by under a name is short and seldom, because a browser puts it in again for every part', () => {
  refused('style', ...[`<style>svg{--a:${'a,'.repeat(490)}a}g{font-family:${'var(--a),'.repeat(1000)}b}</style><g/>`, `<style>g{font-family:var(--a,${'b,'.repeat(200)}c)}</style><g/>`, `<path d="M0 0" fill="${'var(--a,'.repeat(50)}red${')'.repeat(50)}"/>`, `<path d="M0 0" style="fill:${'var(--a,'.repeat(50)}red${')'.repeat(50)}"/>`].map(x => svg(x)), svg('<style>.a:root{fill:red}</style>'));
  refused('heavy', svg(`<style>.b{${Array.from({ length: 501 }, (_, n) => `--v${n}:1;`).join('')}}</style>`), svg('<g style="--z:1"><path d="M0 0h9"/></g>'.repeat(501)));
  for (const fine of ['<style>:root{--c:#f00}.a{fill:var(--c)}</style><path class="a" d="M0 0h9"/>', '<g style="background-color:light-dark(#fff, var(--ge-dark-color, #121212))"><path d="M0 0h9"/></g>', `<style>svg{${Array.from({ length: 100 }, (_, n) => `--v${n}:#00${n % 10};`).join('')}}</style>`]) assert.equal(inside(fine), fine);
  // What it names at the root counts for everything inside, as with the root’s own name.
  const chain = (root: string) => svg(`<defs><pattern id="p" width="1" height="1" patternUnits="userSpaceOnUse">${'<path d="M0 0h1"/>'.repeat(3000)}</pattern></defs><style>${root}{fill:url(#p)}</style>${'<path d="M0 0h9"/>'.repeat(3000)}`); refused('heavy', chain('svg'), chain(':root')); refused('style', svg('<style>:ROOT{fill:red}</style>'));
  // Short ones add up as well: for every part they apply to, and for every time that part is drawn again.
  const all = `<style>:root{--a:${'a,'.repeat(95)}a}*{${['fill', 'stroke', 'color', 'font-family'].map(p => `${p}:${'var(--a)'.repeat(20)}`).join(';')}}</style>`, own = `<style>:root{${Array.from({ length: 400 }, (_, n) => `--v${n}:1`).join(';')}}*{--z:1}</style>`, again = `<g id="s">${'<g stroke-width="2"/>'.repeat(1000)}</g>${'<use href="#s"/>'.repeat(1000)}`;
  refused('heavy', svg(`${all}${'<g/>'.repeat(40_000)}`), svg(all + again), svg(own + again));
});

test('a long list, a filter that uses itself up and rules for everything count each time a browser goes through them', () => {
  const many = (part: string, times = 1000) => `<g id="a">${part.repeat(300)}</g>${'<use href="#a"/>'.repeat(times)}`, line = '<path d="M0 0h9v9"/>', twice = (n: number, step: (i: number) => string) => `<filter id="f"><feFlood result="r0"/>${Array.from({ length: n }, (_, i) => step(i)).join('')}</filter><rect width="9" height="9" filter="url(#f)"/>`;
  refused('heavy', svg(twice(40, i => `<feBlend in="r${i}" in2="r${i}" result="r${i + 1}"/>`)), svg(twice(12, i => `<feMerge result="r${i + 1}">${`<feMergeNode in="r${i}"/>`.repeat(10)}</feMerge>`)), svg(twice(40, () => '<feBlend/>').replaceAll('<feBlend/>', '<feMerge result="r0"><feMergeNode/><feMergeNode/></feMerge>')),
    svg(`<g stroke-dasharray="${'1 '.repeat(10_000)}">${many(line)}</g>`), svg(`<style>path{stroke-dasharray:${'1 '.repeat(10_000)}}</style>${many(line)}`), svg(`<g font-family="${'a,'.repeat(10_000)}b">${many('<text>a</text>')}</g>`),
    ...['<feBlend/>', '<feBlend in="no" in2="no"/>', '<feBlend in="" in2=""/>', '<feBlend in="x" in2="x" result="x "/>', '<feMerge><feMergeNode/><feMergeNode/></feMerge><g in="SourceGraphic"/>'].map(step => svg(twice(40, () => step))),
    svg(`<filter id="f"><feBlend in="SourceGraphic" in2="SourceGraphic"/></filter><g filter="${'url(#f) '.repeat(40)}"/>`), svg(`<style>path{-webkit-filter:${'blur(9px)'.repeat(20)}}</style>${many(line)}`),
    svg(`<style>path{filter:${'blur(9px)'.repeat(2000)}}</style>${many(line)}`), svg(many(`<path d="M0 0h9v9" filter="${'blur(9px)'.repeat(20)}"/>`)), svg(`<style>*{transform:${'rotate(1deg)'.repeat(3000)}}</style>${many('<g/>')}`), svg(`<style>${'*{r:1}'.repeat(5000)}</style>${many('<g/>')}`));
  refused('style', svg(`<style>path{filter:inherit}</style><g filter="${'blur(9px)'.repeat(5000)}">${many(line)}</g>`), svg(`<style>path{transform:inherit}</style><g style="transform:${'rotate(1deg)'.repeat(5000)}">${many(line)}</g>`));
  // What drawing programs write.
  for (const fine of [svg(`<style>.a{fill:none;stroke:#ccc;stroke-dasharray:4 2}.b{fill:#357;font-family:Inter,Helvetica,Arial,sans-serif}</style>${'<path class="a" d="M0 10h100"/><rect class="b" width="9" height="9"/>'.repeat(5000)}`),
    svg(`<filter id="f"><feGaussianBlur in="SourceAlpha" stdDeviation="3"/><feOffset dy="2" result="o"/><feFlood flood-opacity=".3"/><feComposite in2="o" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>${'<g filter="url(#f)"><rect width="9" height="9"/></g>'.repeat(500)}`)]) assert.equal(typeof read(fine), 'object');
});

test('a filter cannot hide repeated work behind names, skipped children or a second filter', () => {
  const filtered = (steps: string) => svg(`<filter id="f">${steps}</filter><rect width="9" height="9" filter="url(#f)"/>`);
  for (const input of [' SourceGraphic ', ' SourceAlpha ', 'BackgroundImage', 'BackgroundAlpha', 'FillPaint', 'StrokePaint']) {
    refused('heavy', filtered(`<feBlend in="${input}" in2="${input}"/>`.repeat(40)));
  }
  for (const result of ['r', 'SourceGraphic']) {
    refused('heavy', filtered(`<feFlood result="${result}"/>` + `<feBlend in="${result}" in2="${result}" result="${result}"/><feFlood result="${result} "/>`.repeat(40)));
  }
  for (const skipped of ['feFuncR', 'feMergeNode', 'fePointLight']) {
    refused('heavy', filtered(`<feBlend/><${skipped} in="SourceGraphic"/>`.repeat(40)));
  }
  refused('heavy', filtered('<feDropShadow/>'.repeat(40)), filtered('<feBlend/>'.repeat(40) + '<feFlood in="SourceGraphic"/>'),
    svg('<g filter="url(#a) url(#b)"/>'), svg('<style>g{-webkit-filter:URL(#a) url(#a)}</style><g/>'),
    svg(`<g style="filter:${'drop-shadow(1px 1px) '.repeat(40)}"/>`));
  assert.equal(typeof read(filtered('<feDropShadow/>'.repeat(2))), 'object');
});

test('filter regions and turbulence have finite limits before scaling', () => {
  const region = (width: string, height: string, octaves: string) => svg(`<filter filterUnits="userSpaceOnUse" width="${width}" height="${height}"><feTurbulence numOctaves="${octaves}"/></filter>`);
  assert.equal(typeof read(region('16384px', '1000%', '8')), 'object');
  refused('heavy', region('1e9', '10', '1'), region('10', '1001%', '1'), region('10', '10', '999999'),
    svg('<filter><feFlood width="2e4px"/></filter>'), svg(`<rect filter="${'drop-shadow(1px 1px) '.repeat(40)}"/>`));
});

test('embedded pictures share one decoded pixel limit, including copies', () => {
  const image = (grey: number) => `<image href="data:image/png;base64,${png(1000, 1000, { grey }).toString('base64')}"/>`;
  const many = Array.from({ length: 50 }, (_, i) => image(i)).join('');
  assert.equal(typeof read(svg(many)), 'object');
  refused('heavy', svg(many + image(50)), svg(`<g id="p">${image(1)}</g>${'<use href="#p"/>'.repeat(50)}`),
    svg(`<pattern id="p">${image(1)}</pattern><g fill="url(#p)">${'<rect/>'.repeat(50)}</g>`));
});
