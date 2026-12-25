import { crc32, deflateRawSync } from 'node:zlib';

// Small documents for tests, made here.

export const PDF = `%PDF-1.4
1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj
2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj
3 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<</Font<</F <</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>> endobj
4 0 obj <</Length 44>> stream
BT /F 18 Tf 20 40 Td (Price list) Tj ET
endstream endobj
trailer <</Root 1 0 R/Size 5>>
startxref
0
%%EOF`;

/** A name, what it holds, how it lies there, and how long it says it is. */
type Entry = [name: string, holds: string | Buffer, how?: 'plain' | 'as it is' | 'locked', says?: number];
export function zip(entries: Entry[], { note = '' } = {}): Buffer {
  const files: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const [name, holds, how, says] of entries) {
    const data = Buffer.from(holds as string), kept = how === 'plain' || how === 'as it is' ? data : deflateRawSync(data), title = Buffer.from(name);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); head.writeUInt16LE(how === 'locked' ? 1 : 0, 2); head.writeUInt16LE(how === 'plain' ? 0 : 8, 4); head.writeUInt32LE(crc32(data), 10); head.writeUInt32LE(kept.length, 14); head.writeUInt32LE(says ?? data.length, 18); head.writeUInt16LE(title.length, 22);
    files.push(Buffer.from('PK\x03\x04'), head, title, kept);
    const more = Buffer.alloc(14); more.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), head, more, title);
    at += 30 + title.length + kept.length;
  }
  const names = Buffer.concat(list), end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4); end.writeUInt16LE(entries.length, 6); end.writeUInt32LE(names.length, 8); end.writeUInt32LE(at, 12); end.writeUInt16LE(note.length, 16);
  return Buffer.concat([...files, names, Buffer.from('PK\x05\x06'), end, Buffer.from(note)]);
}
const MAIN = { docx: ['word/document.xml', 'wordprocessingml.document'], xlsx: ['xl/workbook.xml', 'spreadsheetml.sheet'], pptx: ['ppt/presentation.xml', 'presentationml.presentation'] } as const;
const types = (kind: keyof typeof MAIN) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${MAIN[kind][0]}" ContentType="application/vnd.openxmlformats-officedocument.${MAIN[kind][1]}.main+xml"/></Types>`;
export const OFFICE = (kind: keyof typeof MAIN, more: Entry[] = []) => zip([['[Content_Types].xml', types(kind)], [MAIN[kind][0], '<x/>'], ...more]);
export const docx = Object.assign((more: Entry[] = []) => OFFICE('docx', more), { types: types('docx') });
const OPEN = { odt: 'text', ods: 'spreadsheet', odp: 'presentation' };
export const odt = (kind: keyof typeof OPEN, more: Entry[] = []) => zip([['mimetype', `application/vnd.oasis.opendocument.${OPEN[kind]}`, 'plain'], ['content.xml', '<x/>'], ...more]);
