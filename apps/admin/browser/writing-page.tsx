import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { DraftSession, RecordEditor, type Body, type Json, type PreviewAdapter, type RecordSchema, type RenderedPage } from '../src/index.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';

/** For writing.check.ts only. The real editor for Jo, on a small invented site whose template prints its texts in different ways. Everything is in this page’s memory. */
const schema: RecordSchema = { label: 'Show', titleField: 'title', fields: [
  { id: 'title', label: 'Title', type: 'text', display: 'title' }, { id: 'line', label: 'Line under the title', type: 'text' }, { id: 'opens', label: 'Opens', type: 'date' }, { id: 'summary', label: 'Description', type: 'long-text' }] };
const asked = new URLSearchParams(location.search), way = asked.get('way') ?? 'plain', lines = asked.get('text') ?? 'kept';
const drafts = new MemoryDrafts({ tides: { title: 'Tides', line: '', opens: '2027-02-05', summary: (asked.get('summary') ?? 'Pencil on card. Forty sheets.').replaceAll('|', '\n') }, banks: { title: 'Tides', line: '', opens: '2027-03-05', summary: 'Chalk.' } });
const session = new DraftSession({ draftId: 'tides', gateway: drafts.as('Jo'), merges: ['summary'] }), other = new DraftSession({ draftId: 'banks', gateway: drafts.as('Jo'), merges: ['summary'] });

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** How the title is printed. Only `plain`, `part`, `linked`, `inline`, `close`, `crowded`, `folded` and `shouted` print it as it is. In `close` the lines around it are right against it, and in `crowded` the one above also fills its width, on a page that counts from its body. */
const heading: { [way: string]: (t: string, mark: string) => string } = {
  plain: (t, mark) => `<h1${mark}>${t}</h1>`,
  part: (t, mark) => `<h1${mark}>The show “<span data-wb-part="title">${t}</span>”</h1>`,
  linked: (t, mark) => `<a href="/list"><h1${mark}>\n      ${t}\n    </h1></a>`,
  inline: (t, mark) => `<p>Next: <b${mark}>${t}</b>, in both rooms and in the yard for as long as the weather holds.</p>`,
  close: (t, mark) => `<style>p,h1{margin:0!important}</style><h1${mark}>${t}</h1>`,
  crowded: (t, mark) => `<style>p,h1{margin:0!important}body{position:relative;margin:20px!important}[data-wb-occurrence^=date]{white-space:nowrap;letter-spacing:calc((100vw - 220px)/10)}</style><h1${mark}>${t}</h1>`,
  folded: (t, mark) => `<details${t === 'Tides' ? ' open' : ''}><summary>First</summary><h1${mark}>${t}</h1></details><details><summary>Second</summary><i>Kept open</i></details>`,
  shouted: (t, mark) => `<h1${mark} style="text-transform:uppercase">${t}</h1>`,
  prefixed: (t, mark) => `<h1${mark}>Show: ${t}</h1>`,
  upper: (t, mark) => `<h1${mark}>${t.toUpperCase()}</h1>`,
  short: (t, mark) => `<h1${mark}>${t.slice(0, 4)}…</h1>`,
  cut: (t, mark) => `<h1${mark} style="width:2em;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${t}</h1>`,
  button: (t, mark) => `<button${mark}>${t}</button>`,
  drawing: (t, mark) => `<svg width="300" height="60"><text${mark} x="0" y="40" font-size="40">${t}</text></svg>`,
  box: (t, mark) => `<textarea${mark}>${t}</textarea>`,
  twice: (t, mark) => `<h1${mark}><span data-wb-part="title">${t}</span> <span data-wb-part="title">${t}</span></h1>`,
};
/** How the description is printed. All but `joined`, `filtered` and `first` show its lines. */
const text: { [way: string]: (raw: string, mark: string) => string } = {
  kept: (t, mark) => `<p class="text" style="white-space:pre-wrap"${mark}>${esc(t)}</p>`,
  joined: (t, mark) => `<p class="text"${mark}>${esc(t)}</p>`,
  breaks: (t, mark) => `<p class="text"${mark}>\n  ${esc(t).replaceAll('\n', '<br />\n')}\n</p>`,
  paragraphs: (t, mark) => `<div class="text"${mark}>\n${t.split('\n\n').map((x, i) => `  <p class="${i ? 'next' : 'first'}">${esc(x)}</p>`).join('\n')}\n</div>`,
  both: (t, mark) => `<div class="text"${mark}>${t.split('\n\n').map(x => `<p>${esc(x).replaceAll('\n', '<br>')}</p>`).join('')}</div>`,
  filtered: (t, mark) => `<div class="text"${mark}>${t.split('\n').filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('')}</div>`,
  first: (t, mark) => `<p class="text"${mark}>${esc(t.split('\n')[0])}</p>`,
};
const draw = (path: string, b: Body): RenderedPage => {
  const occurrences: RenderedPage['occurrences'] = [];
  const at = (id: string, ...fieldIds: string[]) => { occurrences.push({ id: `${id}:tides`, fieldIds }); return ` data-wb-occurrence="${id}:tides"`; };
  const value = (f: string, empty: string) => !Object.hasOwn(b, f) ? 'Not shown to you' : b[f] ? esc(b[f]) : empty;
  const t = value('title', 'No title yet');
  const main = path === '/list' ? `<ul><li><a href="/show"><h2${at('card', 'title')}>${t}</h2></a><p>${esc(b.opens)}</p></li></ul>`
    : `<p${at('date', 'opens')}>${esc(b.opens)}</p>${(heading[way] ?? heading.plain!)(t, at('title', 'title'))}<p class="line"${at('line', 'line')}>${value('line', 'No line yet')}</p>`
      + `${Object.hasOwn(b, 'summary') && b.summary ? (text[lines] ?? text.kept!)(String(b.summary), at('summary', 'summary')) : `<p class="text"${at('summary', 'summary')}>${value('summary', 'No description yet')}</p>`}<footer>Also: <span${at('foot', 'title')}>${t}</span></footer>`;
  return { occurrences, html: `<!doctype html><html lang="en"><head><title>${t}</title><style>body{font:18px/1.5 Georgia,serif;margin:0;padding:40px}h1{font-size:56px;line-height:1.1;margin:.3em 0}.line{font-size:26px}.text p{margin:0 0 1em}.first{font-weight:700}footer{margin-top:900px}</style></head><body><main class="${String(b.title).length > 20 ? 'long' : 'brief'}">${main}</main></body></html>` };
};
const pages = [{ path: '/show', label: 'Show' }, { path: '/list', label: 'List' }];
let wait = 0;
const preview: PreviewAdapter = {
  pages: () => pages,
  render: async ({ path, source }) => { if (wait) await new Promise(r => setTimeout(r, wait)); return draw(path, source.kind === 'draft' ? source.body : { title: 'Served tides', line: '', opens: '2027-02-05', summary: '' }); },
  showing: async ({ fieldId, body }) => pages.filter(p => draw(p.path, body).occurrences.some(o => o.fieldIds.includes(fieldId))),
};
const served = [{ destination: { id: 'test', label: 'Test site', url: '' }, releaseId: 't-1', activatedAt: '2026-12-24T00:00:00Z', check: 'matched' as const, body: { title: 'Served tides', line: '', opens: '2027-02-05', summary: '' } }];

let n = 0;
Object.assign(window, {
  drafts, session, look: () => session.refresh(), slow: (ms: number) => { wait = ms; },
  /** Kit changes one field of what is stored now, and Jo’s page hears of it. */
  async kit(field: string, value: Json) {
    const { revision, body } = drafts.current('tides');
    const said = await drafts.as('Kit').save({ draftId: 'tides', operationId: `kit-${++n}`, baseRevision: revision, body: { ...body, [field]: value } });
    if (said.status !== 'saved') throw new Error(said.status);
    await session.refresh();
  },
});
void session.open(); void other.open();
/** Without a `key`, which every screen gives it, so that this shows the editor’s own care. */
function Harness() {
  const [record, setRecord] = useState('tides');
  Object.assign(window, { go: setRecord });
  return <div className="wb-app" style={{ display: 'block' }}><main style={{ height: '100vh' }}>
    <RecordEditor recordId={record} schema={schema} session={record === 'tides' ? session : other} preview={preview} served={served} listing={{ label: 'Shows', href: '#' }} /></main></div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
