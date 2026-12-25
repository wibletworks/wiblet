import { inflateRawSync } from 'node:zlib';

/** The kinds that can be added, by the ending that a download of one gets. */
export const DOCUMENTS = {
  pdf: { type: 'application/pdf', called: 'PDF' },
  docx: { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', called: 'Word document' },
  xlsx: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', called: 'Excel workbook' },
  pptx: { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', called: 'PowerPoint presentation' },
  odt: { type: 'application/vnd.oasis.opendocument.text', called: 'OpenDocument text' },
  ods: { type: 'application/vnd.oasis.opendocument.spreadsheet', called: 'OpenDocument spreadsheet' },
  odp: { type: 'application/vnd.oasis.opendocument.presentation', called: 'OpenDocument presentation' },
} as const;
export type DocumentKind = keyof typeof DOCUMENTS;
/** Why a file can’t be added, for the person who chose it. */
export const DOCUMENT_REASONS = {
  kind: 'This isn’t a document that can be added. Use a PDF, or a Word, Excel, PowerPoint or OpenDocument file.',
  old: 'This is an older Word, Excel or PowerPoint file, or it has a password. Save it again as .docx, .xlsx or .pptx without one, or as a PDF.',
  macros: 'This document has macros in it, which are programs that could run on a visitor’s computer. Save it without them, or as a PDF.',
  locked: 'This document has a password, so visitors couldn’t open it. Save it again without one, or as a PDF.',
  damaged: 'This document is damaged or cut off. Open it in the program it was made with and save it again.',
} as const;
export type DocumentReason = keyof typeof DOCUMENT_REASONS;

/** A file on disk, read in parts. It may give fewer bytes at the end. */
export interface Readable { size: number; read(at: number, length: number): Promise<Buffer> }
class No extends Error { reason: DocumentReason; constructor(reason: DocumentReason) { super(reason); this.reason = reason; } }
const no = (reason: DocumentReason): never => { throw new No(reason); };

/**
 * What a file is, from what it holds. Its name and what the sender calls it are never asked. A PDF can hold scripts too and an office document can ask for
 * things elsewhere, and nothing here looks for that: a visitor’s own program decides about those.
 */
export async function kindOf(file: Readable): Promise<DocumentKind | DocumentReason> {
  const start = (await file.read(0, 8)).toString('latin1');
  try {
    // Some programs write an empty line first.
    if (/^[\r\n]{0,3}%PDF-/.test(start)) return (await file.read(Math.max(0, file.size - 2048), 2048)).includes('%%EOF') ? 'pdf' : no('damaged');
    if (start === '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1') return 'old';
    // The second is a ZIP with nothing in it.
    return start.startsWith('PK\x03\x04') ? await office(file) : 'kind';
  } catch (error) { if (error instanceof No) return error.reason; throw error; }
}

interface Entry { name: string; packed: boolean; size: number; whole: number; at: number }
/** The list at the end of a ZIP, which is what programs go by. It has to lie right behind the files and end the file, so nothing else hides in it. */
async function entries(file: Readable): Promise<Entry[]> {
  const tail = await file.read(Math.max(0, file.size - 65_557), 65_557);
  let end = tail.length - 22;
  while (end >= 0 && !(tail.readUInt32LE(end) === 0x06054b50 && end + 22 + tail.readUInt16LE(end + 20) === tail.length)) end--;
  if (end < 0) no('damaged');
  const many = tail.readUInt16LE(end + 10), long = tail.readUInt32LE(end + 12), from = tail.readUInt32LE(end + 16);
  // Ten thousand parts are a very long presentation.
  if (many !== tail.readUInt16LE(end + 8) || tail.readUInt32LE(end + 4) !== 0 || many > 10_000 || long > 5_000_000 || from + long !== file.size - tail.length + end) no('damaged');
  const list = await file.read(from, long), found: Entry[] = [], names = new Set<string>();
  let at = 0;
  for (let i = 0; i < many; i++) {
    if (at + 46 > list.length || list.readUInt32LE(at) !== 0x02014b50) no('damaged');
    const title = list.readUInt16LE(at + 28), next = at + 46 + title + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32), name = list.toString('utf8', at + 46, at + 46 + title), how = list.readUInt16LE(at + 10);
    if (next > list.length || names.has(name) || how !== 0 && how !== 8) no('damaged'); // Two of one name are two different documents to two programs.
    if (list.readUInt16LE(at + 8) & 0x41) no('locked');
    names.add(name);
    found.push({ name, packed: how === 8, size: list.readUInt32LE(at + 20), whole: list.readUInt32LE(at + 24), at: list.readUInt32LE(at + 42) });
    at = next;
  }
  return at === list.length ? found : no('damaged');
}
/** What one part holds, if it is no longer than this. */
async function held(file: Readable, { name, packed, size, whole, at }: Entry, most: number): Promise<string> {
  const head = await file.read(at, 30);
  if (size > most || whole > most || head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) no('damaged');
  const title = await file.read(at + 30, head.readUInt16LE(26)), data = await file.read(at + 30 + title.length + head.readUInt16LE(28), size);
  if (title.toString() !== name || data.length !== size) no('damaged');
  if (!packed) return data.toString();
  try { return inflateRawSync(data, { maxOutputLength: most }).toString(); } catch { return no('damaged'); }
}
async function office(file: Readable): Promise<DocumentKind> {
  const all = await entries(file), one = (name: string) => all.find(e => e.name === name), open = one('mimetype'), types = one('[Content_Types].xml');
  // Local and directory flags must both allow reading, even on an attachment.
  for (const entry of all) {
    const head = await file.read(entry.at, 8);
    if (head.length < 8 || head.readUInt32LE(0) !== 0x04034b50) no('damaged');
    if (head.readUInt16LE(6) & 0x41) no('locked');
  }
  if (open) {
    if (types || !one('content.xml')?.whole) no('kind');
    const type = (await held(file, open, 200)).trim(), kind = (['odt', 'ods', 'odp'] as const).find(k => DOCUMENTS[k].type === type) ?? no('kind'), list = one('META-INF/manifest.xml');
    // Its parts are locked, though the archive doesn’t say so. A visitor couldn’t open it.
    if (list && /encryption-data/i.test(await held(file, list, 5_000_000))) no('locked');
    // `Basic/` and `Scripts/` have the programs. An empty list of them is in any document of LibreOffice’s.
    return all.some(e => /^(?:Basic|Scripts)\/./i.test(e.name) && e.whole > 0 && !/\/script-l[bc]\.xml$/.test(e.name)) ? no('macros') : kind;
  }
  if (!types) return no('kind');
  const said = await held(file, types, 1_000_000);
  // No program writes letters as numbers here, and nothing else has a reason to hide one.
  if (/&#/.test(said)) no('damaged');
  if (/macroEnabled|macrosheet|vbaProject|activeX/i.test(said) || all.some(e => /vbaProject|macrosheets\/|\/activeX\//i.test(e.name))) no('macros');
  const main = { docx: '/word/document.xml', xlsx: '/xl/workbook.xml', pptx: '/ppt/presentation.xml' };
  // Read the ordinary flat package manifest. Refuse comments, declarations other
  // than the XML prologue, nested elements and attributes we cannot interpret.
  const xml = said.trim().replace(/^<\?xml\s+[^<>?]*\?>\s*/, '');
  const root = /^<Types\s+xmlns\s*=\s*(["'])http:\/\/schemas\.openxmlformats\.org\/package\/2006\/content-types\1\s*>\s*/.exec(xml) ?? no('kind');
  let at = root[0].length, kind: keyof typeof main | undefined;
  const row = /<(Override|Default)\s+/y, attribute = /([A-Za-z]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y, end = /\s*\/>\s*/y;
  const seen = new Set<string>();
  while (!xml.startsWith('</Types>', at)) {
    row.lastIndex = at;
    const override = (row.exec(xml) ?? no('kind'))[1] === 'Override';
    const fields = new Map<string, string>();
    at = row.lastIndex;
    for (let i = 0; i < 2; i++) {
      if (i) {
        const space = /\s+/y;
        space.lastIndex = at;
        if (!space.test(xml)) no('kind');
        at = space.lastIndex;
      }
      attribute.lastIndex = at;
      const [, key, a, b] = attribute.exec(xml) ?? no('kind');
      fields.set(key!, a ?? b!);
      at = attribute.lastIndex;
    }
    end.lastIndex = at;
    if (!end.test(xml)) no('kind');
    at = end.lastIndex;
    const name = fields.get(override ? 'PartName' : 'Extension'), type = fields.get('ContentType');
    if (!name || !type || seen.has(name)) return no('kind');
    seen.add(name);
    if (override) for (const k of ['docx', 'xlsx', 'pptx'] as const) {
      if (type !== DOCUMENTS[k].type + '.main+xml') continue;
      if (kind || name !== main[k] || !one(name.slice(1))?.whole) no('kind');
      kind = k;
    }
  }
  return xml.slice(at) === '</Types>' && kind ? kind : no('kind');
}
