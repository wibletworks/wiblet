import type { Body } from '../contract.ts';
import type { Marks } from './marks.ts';

const long = (iso: unknown) => {
  const day = new Date(`${String(iso)}T00:00:00Z`);
  return Number.isNaN(day.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day);
};

/** The whole line is one part of the page. Each date in it leads to its own field, wherever it stands in the line. */
export function run(m: Marks, slot: string, id: string, body: Body): string {
  const opens = m.part('opens', m.value(body, 'opens', 'no opening date yet', long));
  const closes = m.part('closes', m.value(body, 'closes', 'no closing date yet', long));
  return `<p class="run"${m.at(slot, id, 'opens', 'closes')}>${opens} until ${closes}</p>`;
}
