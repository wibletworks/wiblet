import { BRAND_ICONS as brand } from '../brand/icons.ts';

/**
 * Every icon in the admin, by what it means, and each meaning once. The Wiblet Works’ set comes first. What it has no sign for is drawn
 * here in its manner: a 24 px square, a 2 px line with round ends, and one solid part. An arrow, a cross and the corners of a screen
 * have none, because the line is all there is of them. `ui-guide.md` lists them, and `test/icons.test.ts` holds both to it.
 */
export const ICONS = {
  ...brand,
  home: ['M4 11l8-7 8 7v9H4z', 'M10 14h4v6h-4z'],
  entries: ['M11 7h9M11 17h9', 'M4 4.5h5v5H4zM4 14.5h5v5H4z'],
  form: ['M4 4h16v16H4zM8 8.5h8', 'M12 12.500h5v4h-5z'],
  structure: ['M4 4h16v16H4zM12 4v16M4 12h16', 'M4 4h8v8H4z'],
  person: ['M5 20.5c.5-4.5 3-6.5 7-6.5s6.5 2 7 6.5', 'M12 3a4 4 0 1 0 .01 0z'],
  agent: ['M3 5h18v14H3zM7 9.5l2.5 2.5L7 14.5', 'M12 13h5v2.5h-5z'],
  key: ['M11 10a5.5 5.5 0 1 1 3 3l-3 3H8v3H4v-4z', 'M17 6a1.5 1.5 0 1 0 .01 0z'],
  details: ['M12 3a9 9 0 1 0 .01 0z', 'M12 6.5a1.4 1.4 0 1 0 .01 0zM10.8 10.5h2.4v7h-2.4z'],
  document: ['M6 3h8l4 4v14H6zM9 12.5h6M9 16.5h6', 'M13 2.5L18.5 8H13z'],
  film: ['M3 5h18v14H3z', 'M10 8.3l6 3.7-6 3.7z'],
  calendar: ['M4 6h16v14H4zM8 3v3M16 3v3', 'M4 6h16v5H4z'],
  text: ['M5 8V5h14v3M12 5v12', 'M8.5 17h7v3h-7z'],
  lines: ['M4 5h16M4 10h16M4 15h16', 'M4 18.5h9v3H4z'],
  more: ['', 'M5 10.2a1.8 1.8 0 1 0 .01 0zM12 10.2a1.8 1.8 0 1 0 .01 0zM19 10.2a1.8 1.8 0 1 0 .01 0z'],
  full: ['M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'],
  close: ['M6 6l12 12M18 6L6 18'],
  sidebar: ['M3 5h18v14H3z', 'M3 5h6v14H3z'],
  previous: ['M15 5l-7 7 7 7'],
  next: ['M9 5l7 7-7 7'],
  down: ['M5 9l7 7 7-7'],
} as const satisfies { [name: string]: readonly [line: string, solid?: string] };
export type IconName = keyof typeof ICONS;
/** Beside a word, or in a button that has a label. */
export const Icon = ({ name }: { name: IconName }) => { const [line, solid] = ICONS[name] as readonly [string, string?]; return <svg className="wb-icon" viewBox="0 0 24 24" aria-hidden="true">{line && <path d={line} />}{solid && <path className="wb-solid" d={solid} />}</svg>; };
