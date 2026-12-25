import { isFilm, pageOf } from '../../../internal/publishing/players.ts';
import type { Field, Json } from './contracts.ts';
import { namedBy, type ChoiceList } from './choice-lists.ts';
import { formatDate } from './dates.ts';
import { itemsOf } from './pages.ts';

/** How one use frames its picture: the point to look at, in percent across and down, and how much larger to draw it. */
export type Crop = { x: number; y: number; zoom: number };
/** Null when nothing was chosen, or when it isn’t framing we can show. */
export function cropOf(value: Json | undefined): Crop | null {
  const { x, y, zoom } = (value ?? {}) as { [part: string]: Json };
  const within = (n: Json | undefined, least: number, most: number): n is number => Number.isInteger(n) && Number(n) >= least && Number(n) <= most;
  return within(x, 0, 100) && within(y, 0, 100) && within(zoom, 100, 400) ? { x, y, zoom } : null;
}

export function showValue(field: Field, value: Json | undefined): string {
  if (value === undefined || value === null || value === '') return 'Empty';
  if (field.type === 'date') return formatDate(String(value));
  if (field.type === 'choice') return field.options.find(o => o.value === value)?.label ?? 'A choice we can’t show';
  if (field.type === 'image') {
    const v = value as { asset?: string; alt?: string; crop?: Json }, crop = cropOf(v.crop);
    const framed = crop ? `, framed ${crop.x}% across and ${crop.y}% down at ${crop.zoom}% zoom` : v.crop === undefined ? '' : ', framed in a way we can’t show';
    return `${v.asset ? field.options.find(o => o.value === v.asset)?.label ?? 'An image we can’t show' : 'No image'}, ${v.alt ? `described as “${v.alt}”` : 'with no description'}${framed}`;
  }
  if (field.type === 'document') { const { file, words } = value as { file?: string; words?: string }, name = field.options.find(o => o.value === file)?.label; return `${file ? name ?? 'A document we can’t show' : 'No document'}${words ? `, as “${words}”` : ''}`; }
  if (field.type === 'video') return isFilm(value) ? `${value.title.trim() || 'A film without a title'} (${pageOf(value).replace('https://www.', '').replace('https://', '')})` : 'A film we can’t show';
  if (field.type === 'option') return field.of.find(o => o.value === value)?.label ?? 'A choice we can’t show';
  if (field.type === 'menu') return Array.isArray(value) && value.length ? value.map(i => String(Object(i).label)).join(', ') : 'Empty';
  return String(value);
}

/** Two values to choose between. A menu’s items are said by their words, so one that goes elsewhere on the other side also says where. `names` are what the server calls the entries they go to. */
export function sideBySide(field: Field, a: Json | undefined, b: Json | undefined, names: { [id: string]: string } = {}): [string, string] {
  if (field.type !== 'menu') return [showValue(field, a), showValue(field, b)];
  const [left, right] = [itemsOf(a), itemsOf(b)], goes = (i: (typeof left)[number]) => 'entry' in i ? i.entry : i.href;
  const say = (mine: typeof left, theirs: typeof left) => mine.map(i => {
    const same = theirs.filter(o => o.label === i.label);
    return same.length && !same.some(o => goes(o) === goes(i)) ? `${i.label} (goes to ${'entry' in i ? names[i.entry] || 'something we can’t show' : i.href})` : i.label;
  }).join(', ') || 'Empty';
  return [say(left, right), say(right, left)];
}

/** What to say when two values can’t be named, or read the same. It must never suggest that someone can tell them apart when they can’t. */
export function comparisonNote(field: Field, { mine, theirs, by, phase, kept }: { mine: Json | undefined; theirs: Json | undefined; by?: string | undefined; phase?: ChoiceList['phase'] | undefined; /** Whether this device holds a copy of mine. */ kept: boolean }): { text: string; unnamed: boolean; retry: boolean } | null {
  const named = (v: Json | undefined) => { const id = namedBy(field, v); return !id || !('options' in field) || field.options.some(o => o.value === id); };
  const missing = [mine, theirs].filter(v => !named(v)).length, alike = showValue(field, mine) === showValue(field, theirs);
  if (!missing && !alike) return null;
  const which = missing === 2 ? 'either of these' : 'one of these', whose = by ? `${by}’s` : 'theirs';
  const why = !missing ? '' : phase === 'reading' ? `Reading what ${missing === 2 ? 'these are' : 'one of these is'}…`
    : phase === 'failed' ? `Can’t show ${which} now. The server didn’t answer.` : `Can’t show ${which}. It may have been removed, or isn’t available to you.`;
  const text = [why, alike && `Nothing here tells yours and ${whose} apart.`,
    `${by ? whose : 'Theirs'} is in the draft${kept ? ' and yours is kept in this tab, so you can choose later.' : '. Yours is only on this screen, so stay here until you choose.'}`].filter(Boolean).join(' ');
  return { text, unnamed: missing > 0, retry: missing > 0 && phase === 'failed' };
}
