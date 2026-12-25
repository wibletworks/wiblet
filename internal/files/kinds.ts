/** What people call each kind of document that Wiblet takes, by the ending of its file. */
export const KINDS: { [ending: string]: string } = { pdf: 'PDF', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint', odt: 'Text (ODT)', ods: 'Spreadsheet (ODS)', odp: 'Slides (ODP)' };
export const sized = (bytes: number, round = Math.round) => bytes >= 1e6 ? `${round(bytes / 1e5) / 10} MB` : `${Math.max(1, round(bytes / 1000))} kB`;
/** What someone wants to know before they open one: “PDF, 240 kB”. */
export const aboutFile = (ending: string, bytes: number) => `${KINDS[ending] ?? ending.toUpperCase()}, ${sized(bytes)}`;
