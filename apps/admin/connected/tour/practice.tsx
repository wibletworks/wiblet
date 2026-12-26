import { useEffect, useState } from 'react';
import { DraftSession, RecordEditor, type Body, type DraftGateway, type PreviewAdapter, type RecordSchema, type Served } from '../../src/index.ts';
import { HELP } from './at.ts';

// A page that is nobody’s, in the editor that everything else has. Nothing here has a connection to the server, and nothing is kept in the
// browser: the draft is a value in this file’s memory for as long as the screen is open.

const ID = 'practice';
const schema: RecordSchema = { label: 'Practice page', titleField: 'title', fields: [
  { id: 'title', label: 'Title', type: 'text' }, { id: 'lead', label: 'Opening words', type: 'long-text' }, { id: 'opens', label: 'Opens', type: 'date' },
] };
const FIRST: Body = { title: 'Paper boat race', lead: 'Fold one at the table by the pond. The race starts when the bell rings.', opens: '2030-06-01' };
const served: Served[] = [{ destination: { id: ID, label: 'The made-up site', url: '' }, releaseId: 'before you began', activatedAt: '2030-01-01T00:00:00Z', check: 'matched', body: FIRST }];

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = (iso: unknown) => { const d = new Date(`${String(iso)}T00:00:00Z`); return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d); };
const page = (body: Body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(body.title)}</title><style>body{margin:0;font:18px/1.6 Georgia,serif;color:#1d2422;background:#f4f8f7}header{padding:20px 6vw;border-bottom:1px solid #1d242233}main{padding:7vw 6vw;max-width:760px}h1{font-weight:400;font-size:clamp(36px,7vw,68px);line-height:1.05;margin:0 0 .35em}p{margin:0 0 1em;white-space:pre-wrap}</style></head>`
  + `<body><header>A made-up site</header><main><h1 data-wb-occurrence="title:${ID}">${esc(body.title)}</h1><p data-wb-occurrence="lead:${ID}">${esc(body.lead)}</p><p data-wb-occurrence="opens:${ID}">Opens on <time data-wb-part="opens">${esc(day(body.opens))}</time></p></main></body></html>`;
const occurrences = ['title', 'lead', 'opens'].map(f => ({ id: `${f}:${ID}`, fieldIds: [f] })), pages = [{ path: '/', label: 'The practice page' }];
const preview: PreviewAdapter = {
  pages: () => pages, showing: async () => pages,
  render: async ({ source }) => ({ html: page(source.kind === 'draft' ? source.body : FIRST), occurrences }),
};
/** Takes what is typed as the server would, and has nothing to send it with. */
function memory(): DraftGateway {
  let body = FIRST, revision = 0;
  return { read: async () => ({ status: 'ok', draft: { draftId: ID, revision, body, readOnly: [] } }), save: async sent => { body = { ...sent.body }; return { status: 'saved', revision: ++revision }; } };
}

export function Practice({ back }: { /** Where it leads: to the tour while that is on. */ back?: string | undefined }) {
  const [session] = useState(() => new DraftSession({ draftId: ID, gateway: memory(), merges: ['title', 'lead'] }));
  useEffect(() => { void session.open(); return () => session.close(); }, [session]);
  return <RecordEditor recordId={ID} schema={schema} session={session} preview={preview} served={served} listing={{ label: 'Help', href: HELP }} standing="Practice"
    actions={<a className="wb-button" href={back ?? HELP}>{back ? 'Back to the tour' : 'Done practising'}</a>} />;
}
export const PRACTICE_SAYS = 'A made-up page, only in this tab. Nothing here is stored, sent or published.';
