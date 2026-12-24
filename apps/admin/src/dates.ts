/** Calendar dates as `YYYY-MM-DD`. No time and no time zone: an opening date is the same day everywhere. */
export type IsoDate = string;
export type ParsedDate = { ok: true; iso: IsoDate } | { ok: false; reason: string };
export interface ParseOptions {
  /** The date being corrected, or today. Decides the year when none is typed. */
  near: IsoDate;
  /** How the site writes numeric dates. */
  order?: 'dmy' | 'mdy';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 86_400_000;
const HELP = 'Type a date like 12 Feb or 12/2/2027.';

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const make = (y: number, m: number, d: number): IsoDate => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const real = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m);

function parts(iso: IsoDate): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return real(y, mo, d) ? [y, mo, d] : null;
}
const utc = (iso: IsoDate) => {
  const p = parts(iso);
  if (!p) throw new RangeError(`Not a calendar date: ${iso}`);
  return Date.UTC(p[0], p[1] - 1, p[2]);
};
const fromUtc = (ms: number): IsoDate => new Date(ms).toISOString().slice(0, 10);

export const isDate = (value: unknown): value is IsoDate => typeof value === 'string' && parts(value) !== null;
export const today = (now = new Date()): IsoDate => make(now.getFullYear(), now.getMonth() + 1, now.getDate());
export const weekday = (iso: IsoDate) => DAYS[new Date(utc(iso)).getUTCDay()]!;

export function formatDate(iso: IsoDate): string {
  const p = parts(iso);
  return p ? `${weekday(iso).slice(0, 3)} ${p[2]} ${MONTHS[p[1] - 1]!.slice(0, 3)} ${p[0]}` : iso;
}
export function monthName(iso: IsoDate): string {
  const p = parts(iso);
  return p ? `${MONTHS[p[1] - 1]} ${p[0]}` : iso;
}

function named(word: string, names: string[]): number {
  return word.length < 3 ? -1 : names.findIndex(n => n.toLowerCase().startsWith(word) || (word === 'sept' && n === 'September'));
}

export function parseDate(text: string, { near, order = 'dmy' }: ParseOptions): ParsedDate {
  const fail = (reason = HELP): ParsedDate => ({ ok: false, reason });
  let words = text.toLowerCase().replaceAll(',', ' ').trim().split(/\s+/).filter(Boolean);
  if (isDate(words[0]) && words.length === 1) return { ok: true, iso: words[0] };

  let saidDay = -1;
  if (words[0] && (saidDay = named(words[0], DAYS)) >= 0) words = words.slice(1);

  let day: number, month: number, year: string | undefined;
  const numeric = words.length === 1 ? /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(words[0]!) : null;
  if (numeric) {
    [day, month] = order === 'dmy' ? [Number(numeric[1]), Number(numeric[2])] : [Number(numeric[2]), Number(numeric[1])];
    year = numeric[3];
    if (month < 1 || month > 12) return fail(`There is no month ${month}. ${HELP}`);
  } else {
    if (words.length < 2 || words.length > 3) return fail();
    const first = named(words[0]!, MONTHS);
    const [monthWord, dayWord] = first >= 0 ? [words[0]!, words[1]!] : [words[1]!, words[0]!];
    const d = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(dayWord);
    month = named(monthWord, MONTHS) + 1;
    year = words[2];
    if (!d || !month || (year && !/^(\d{2}|\d{4})$/.test(year))) return fail();
    day = Number(d[1]);
  }

  let iso: IsoDate;
  if (year) {
    const y = Number(year.length === 2 ? `20${year}` : year);
    if (!real(y, month, day)) return fail(`There is no ${day} ${MONTHS[month - 1]} ${y}.`);
    iso = make(y, month, day);
  } else {
    const from = utc(near);
    const y = Number(near.slice(0, 4));
    const options = [y - 1, y, y + 1].filter(v => real(v, month, day)).map(v => make(v, month, day));
    if (!options.length) return fail(`There is no ${day} ${MONTHS[month - 1]} around ${y}.`);
    iso = options.reduce((a, b) => (Math.abs(utc(b) - from) < Math.abs(utc(a) - from) ? b : a));
  }
  if (saidDay >= 0 && DAYS[saidDay] !== weekday(iso)) {
    return fail(`${formatDate(iso).slice(4)} is a ${weekday(iso)}, not a ${DAYS[saidDay]}.`);
  }
  return { ok: true, iso };
}

export const addDays = (iso: IsoDate, days: number): IsoDate => fromUtc(utc(iso) + days * DAY_MS);

export function addMonths(iso: IsoDate, months: number): IsoDate {
  const [y, m, d] = parts(iso) ?? [0, 0, 0];
  const index = y * 12 + (m - 1) + months;
  const [ny, nm] = [Math.floor(index / 12), (index % 12) + 1];
  return make(ny, nm, Math.min(d, lastDay(ny, nm)));
}

/** Whole weeks, Monday first, covering the month that contains `iso`. */
export function monthGrid(iso: IsoDate): IsoDate[][] {
  const first = `${iso.slice(0, 8)}01`;
  const start = addDays(first, -((new Date(utc(first)).getUTCDay() + 6) % 7));
  const end = addDays(addMonths(first, 1), -1);
  const weeks: IsoDate[][] = [];
  for (let day = start; day <= end; day = addDays(day, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
  }
  return weeks;
}
