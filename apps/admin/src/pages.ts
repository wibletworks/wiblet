import type { Body, Field, Json, MenuItem, PageTemplate } from './contracts.ts';
import { PAGE } from './site.ts';

/** What the database takes as a page’s address. It decides; this only says so sooner. */
export const isAddress = (text: string) => /^\/(?!-(\/|$))([A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*)?$/.test(text) && text.length <= 200;
/** What someone most likely meant: `find us` and `/Find us/` are `/find-us`. Something else, such as an address elsewhere, stays as it was typed. */
export function tidyAddress(text: string): string {
  const typed = text.trim(), parts = typed.split('/').map(plainWord).filter(Boolean);
  return /^\/+$/.test(typed) ? '/' : !parts.length || typed.includes(':') ? typed : `/${parts.join('/')}`;
}
const plainWord = (words: string) => words.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '');
/** An address for a page with this title. Empty when nothing in the title can be in one. */
export const addressFor = (title: string) => { const word = plainWord(title).slice(0, 80).replace(/-+$/, ''); return word && `/${word}`; };

/** What another template does to a page: which filled-in fields it shows too, which stay in the draft unseen, and which it has that are empty. Fields out of sight are left out. */
export function switching(fields: Field[], templates: PageTemplate[], body: Body, to: string): { kept: Field[]; hidden: Field[]; needed: Field[] } {
  const of = (id: Json | undefined) => templates.find(t => t.id === id)?.fields ?? [], now = of(body[PAGE.template]), next = of(to), filled = (f: Field) => !isBlank(body[f.id]);
  const seen = fields.filter(f => Object.hasOwn(body, f.id));
  return { kept: seen.filter(f => now.includes(f.id) && next.includes(f.id) && filled(f)), hidden: seen.filter(f => now.includes(f.id) && !next.includes(f.id) && filled(f)), needed: seen.filter(f => next.includes(f.id) && !filled(f)) };
}
const isBlank = (v: Json | undefined) => v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !v.asset && !v.file && !v.from);

export const isColour = (text: string) => /^#[0-9a-f]{6}$/.test(text);
/** `1D2526`, `#fff` and ` #1d2526 ` as they are stored, or null for something that isn’t a colour. */
export function tidyColour(text: string): string | null {
  const [, hex] = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(text.trim()) ?? [];
  return hex ? `#${hex.length === 3 ? [...hex].map(c => c + c).join('') : hex}`.toLowerCase() : null;
}

/** Which part of an item that is about. */
export const itemFault = (item: MenuItem): 'label' | 'where' | 'href' | null => !itemIssue(item) ? null : !item.label.trim() ? 'label' : 'entry' in item ? 'where' : 'href';
/** What is still missing from one item of a menu, for the person writing it, or null. */
export function itemIssue(item: MenuItem): string | null {
  if (!item.label.trim()) return 'Write what the menu says.';
  if ('entry' in item) return item.entry ? null : 'Choose where it goes.';
  return /^(https?:\/\/[^\s/]+\S*|mailto:\S+@\S+|tel:[+\d][\d ()-]*|\/(?![/\\])\S*)$/i.test(item.href) ? null : item.href.trim() ? 'Start the address with https://, mailto:, tel: or /.' : 'Write where it goes.';
}
/** The items of a menu’s value. Anything else there is none. */
export const itemsOf = (value: Json | undefined): MenuItem[] => Array.isArray(value) ? value.flatMap((i): MenuItem[] => {
  const { label, entry, href } = Object(i) as { [part: string]: Json };
  return typeof label !== 'string' ? [] : typeof entry === 'string' ? [{ label, entry }] : typeof href === 'string' ? [{ label, href }] : [];
}) : [];
export const MOST_ITEMS = 50;
