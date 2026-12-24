import type { Body, Json } from '../../../admin/src/contracts.ts';
import { canonical } from '../../../../internal/publishing/delivery.ts';
import type { Content } from './design.ts';

// What two stages have in common, and what a copy for one of them gets out of the other. No database, no people: only what each release holds.

/** One switch, and for a copy that was brought from another stage the release it came from. */
export interface Switch { stage: string; generation: number; release: string; bundle: string; from?: { stage: string; generation: number } | null }
/** Generation 0 is empty on every stage, so all of them begin at the same one. */
const START = 'start';
export const nodeOf = (x: { stage: string; generation: number }) => x.generation === 0 ? START : `${x.stage} ${x.generation}`;

/** `twins` are switches that count as one, by the name of each: two copies approved in one act, once both are live. */
export function lineage(switches: Switch[], twins: [string, string][] = []) {
  const known = new Map(switches.map(x => [nodeOf(x), x])), one = new Map<string, string>(twins.flatMap(([a, b]) => known.has(a) && known.has(b) ? [[b, a]] : []));
  const as = (n: string) => one.get(n) ?? n, parents = new Map<string, Set<string>>();
  for (const x of switches) {
    if (x.generation === 0) continue;
    const mine = as(nodeOf(x)), before = parents.get(mine) ?? new Set();
    before.add(as(nodeOf({ stage: x.stage, generation: x.generation - 1 })));
    if (x.from) before.add(as(nodeOf(x.from)));
    parents.set(mine, before);
  }
  /** That release, and every one it descends from. */
  const line = (n: string): Set<string> => {
    const seen = new Set([as(n)]);
    for (const at of seen) for (const p of parents.get(at) ?? []) seen.add(p);
    return seen;
  };
  return {
    /** Every switch in it, a twin’s too. */
    ancestors: (n: string): Switch[] => { const all = line(n); return switches.filter(x => x.generation > 0 && all.has(as(nodeOf(x)))); },
    /** The nearest that both descend from. More than one if each side has brought from the other. Undefined stands for the shared start. Of two that count as one, the one on `b`’s stage, or else on `a`’s. */
    nearest(a: string, b: string): (Switch | undefined)[] {
      const [mine, theirs] = [line(a), line(b)], both = [...mine].filter(n => theirs.has(n));
      const older = new Set(both.flatMap(n => [...line(n)].filter(x => x !== n)));
      return both.filter(n => !older.has(n)).map(n => n === START ? undefined : [b, a].map(x => switches.find(y => y.stage === known.get(x)?.stage && y.generation > 0 && as(nodeOf(y)) === n)).find(Boolean) ?? known.get(n));
    },
  };
}

export type Take = 'source' | 'target';
/** `goes`: only the source changed it. `kept`: only the target did. `choose`: both did, or nobody can say what it was before. */
export type Verdict = 'goes' | 'kept' | 'choose';
export interface Side { design: string | null; content: Content }
export interface Line { recordId: string; /** Null for a whole entry that only one side has. */ fieldId: string | null; has?: Take; verdict: Verdict; /** What the copy gets. Null until someone has chosen. */ take: Take | null }
export interface Choice { recordId: string; fieldId: string | null; take: Take }
/** What the site’s fields say about links: the ID a value names, whether that is an entry with nothing but a name here, and the field that holds it. */
export interface Links { target(fieldId: string, v: Json | undefined): string | null; name(id: string): string | null }

export interface Merged {
  lines: Line[];
  design: { verdict: Verdict; take: Take | null } | null;
  /** The copy’s content. Where nobody has chosen yet, it has what the target has. */
  content: Content;
  /** The copy is the source, whole. */
  exact: boolean;
  /** Choices that name nothing that differs, or the same line twice. */
  strange: Choice[];
  /** One picture ID that means other bytes on each side, both wanted. */
  clash: { fieldId: string; id: string }[];
}

/** One answer for what every base says, or none. */
function weigh(bases: string[], source: string, target: string): Verdict | null {
  if (source === target) return null;
  const [base, ...others] = new Set(bases);
  return base === undefined || others.length ? 'choose' : base === target ? 'goes' : base === source ? 'kept' : 'choose';
}

export function merge(bases: Side[], source: Side, target: Side, links: Links, choices: Choice[] = [], design?: Take): Merged {
  const sides = { source, target }, chosen = new Map(choices.map(c => [`${c.recordId}.${c.fieldId ?? ''}`, c])), used = new Set<string>(), lines: Line[] = [], clash: Merged['clash'] = [];
  const pinned = ({ content }: Side, fieldId: string, v: Json | undefined) => { const id = links.target(fieldId, v); return id === null ? undefined : content.links[fieldId]?.[id]; };
  /** A value with what it names, because one picture ID can stand for new bytes. Nothing there and empty are the same. */
  const said = (side: Side, recordId: string, fieldId: string) => { const v = side.content.records[recordId]?.[fieldId]; return v === undefined || v === null || v === '' ? 'null' : canonical([v, pinned(side, fieldId, v) ?? null]); };
  const fieldsOf = (...of: (Body | undefined)[]) => [...new Set(of.flatMap(b => Object.keys(b ?? {})))].sort();
  const entry = (side: Side, recordId: string) => canonical(Object.fromEntries(fieldsOf(side.content.records[recordId]).map(f => [f, said(side, recordId, f)]).filter(([, v]) => v !== 'null')));
  const has = (side: Side, recordId: string) => Object.hasOwn(side.content.records, recordId);
  /** Any line can be turned round. */
  const line = (l: Omit<Line, 'take'>): Line => {
    const key = `${l.recordId}.${l.fieldId ?? ''}`, mine = chosen.get(key);
    if (mine) used.add(key);
    const it = { ...l, take: mine?.take ?? (l.verdict === 'goes' ? 'source' : l.verdict === 'kept' ? 'target' : null) } as Line;
    lines.push(it);
    return it;
  };

  const records: Content['records'] = {}, pins: Content['links'] = {}, wanted: { fieldId: string; v: Json | undefined }[] = [];
  const put = (from: Take, recordId: string, fieldId: string) => {
    const v = sides[from].content.records[recordId]?.[fieldId];
    if (v === undefined) return;
    (records[recordId] ??= {})[fieldId] = v;
    wanted.push({ fieldId, v });
    const pin = pinned(sides[from], fieldId, v), id = links.target(fieldId, v);
    if (!pin || id === null) return;
    const there = pins[fieldId]?.[id];
    if (there && canonical(there) !== canonical(pin)) clash.push({ fieldId, id }); else (pins[fieldId] ??= {})[id] = pin;
  };
  for (const recordId of [...new Set([...Object.keys(source.content.records), ...Object.keys(target.content.records)])].sort()) {
    const [s, t] = [has(source, recordId), has(target, recordId)];
    if (s && t) {
      records[recordId] = {};
      for (const fieldId of fieldsOf(source.content.records[recordId], target.content.records[recordId])) {
        const verdict = weigh(bases.map(b => said(b, recordId, fieldId)), said(source, recordId, fieldId), said(target, recordId, fieldId));
        const take = verdict ? line({ recordId, fieldId, verdict }).take : Object.hasOwn(target.content.records[recordId]!, fieldId) ? 'target' : 'source';
        put(take ?? 'target', recordId, fieldId);
        if (take === null) wanted.push({ fieldId, v: source.content.records[recordId]![fieldId] });
      }
      continue;
    }
    // Only one side has it. The other never did, or took it away.
    const holder: Take = s ? 'source' : 'target', mine = sides[holder], before = bases.map(b => has(b, recordId) ? entry(b, recordId) : 'none');
    const verdict = weigh(before, s ? entry(source, recordId) : 'none', t ? entry(target, recordId) : 'none')!, { take } = line({ recordId, fieldId: null, has: holder, verdict });
    if ((take ?? 'target') === holder) for (const f of Object.keys(mine.content.records[recordId]!)) put(holder, recordId, f);
    if (take === null) for (const [fieldId, v] of Object.entries(source.content.records[recordId] ?? {})) wanted.push({ fieldId, v });
  }

  // Names come second: a release holds one only while something in it links there. A side without it has no say.
  const linked: NonNullable<Content['linked']> = {}, name = (side: Side, id: string, field: string) => side.content.linked?.[id]?.[field];
  for (const id of new Set(wanted.flatMap(({ fieldId, v }) => links.target(fieldId, v) ?? []))) {
    const field = links.name(id);
    if (field === null) continue;
    const [s, t] = [name(source, id, field), name(target, id, field)], known = bases.map(b => name(b, id, field)).filter(n => n !== undefined);
    if (s === undefined && t === undefined) continue; // Whoever makes the copy says so.
    const verdict = s === undefined || t === undefined ? null : weigh(known.map(n => canonical(n)), canonical(s), canonical(t));
    const take = verdict ? line({ recordId: id, fieldId: field, verdict }).take ?? 'target' : t === undefined ? 'source' : 'target';
    linked[id] = { [field]: (take === 'source' ? s : t)! };
  }

  // Stages begin at different times, so what an empty one was drawn with says nothing: the source’s design goes.
  const drawn = source.design === target.design ? null : bases.every(b => b.design === null) ? 'goes' : weigh(bases.map(b => b.design ?? ''), source.design ?? '', target.design ?? '');
  const take = drawn && (design ?? (drawn === 'goes' ? 'source' : drawn === 'kept' ? 'target' : null));
  return {
    lines, design: drawn && { verdict: drawn, take: take || null }, clash, strange: choices.filter(c => { const key = `${c.recordId}.${c.fieldId ?? ''}`; return !used.has(key) || chosen.get(key) !== c; }),
    exact: lines.every(l => l.take === 'source') && (!drawn || take === 'source'),
    content: { records, links: pins, ...(Object.keys(linked).length ? { linked } : {}) },
  };
}
