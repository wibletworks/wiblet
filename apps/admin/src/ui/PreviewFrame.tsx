import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Occurrence, PreviewAdapter, PreviewSource, RecordSchema } from '../contracts.ts';
import type { DraftSession } from '../draft-session.ts';
import { choiceOn, ownAreas, toFrame } from '../preview-areas.ts';
import { PageWriting, longOf, textsOf, type Texts } from '../page-writing.ts';
import { STAND_IN, STAND_IN_LINES, frameDocument, readFrameMessage, type Box, type Land, type ToFrame } from '../preview-bridge.ts';
import { Above } from './Above.tsx';


export type Fit = 'fill' | 'desktop' | 'desktop-actual' | 'phone';
export interface Pointing { fieldIds: string[]; part: string | null }

export interface PreviewFrameProps {
  adapter: PreviewAdapter;
  recordId: string;
  path: string;
  source: PreviewSource;
  mode: 'edit' | 'browse';
  fit: Fit;
  pointing: Pointing | null;
  label: string;
  /** What tells it from another preview on the same screen. */
  title?: string;
  /** Names fields for people who can’t see the outlines. */
  nameFields(fieldIds: string[]): string;
  /** Changes when the page should bring the chosen part into view, or take keyboard focus. */
  reveal: number;
  focus: number;
  onPoint(p: Pointing): void;
  /** Lies above the page, beside what was chosen on it last. `onAway` when the person goes to anything else. */
  above?: { label: string; children: React.ReactNode; onAway(): void; onEscape(): void } | undefined;
  /** Whose words may be typed on the page. Leave out where nothing can be. */
  draft?: { session: DraftSession; schema: RecordSchema } | undefined;
  /** Someone has begun typing on the page. Unlike `onPoint`, the keyboard stays there. */
  onType?(p: Pointing): void;
  /** Typing in that field on the page is over. */
  onTyped?(fieldId: string): void;
  /** An undo on the page was refused, because the text may hold someone else’s words. */
  onRefuse?(fieldId: string): void;
  /** Someone chose an area that belongs to another entry. Nothing is marked, typed or opened for it here. */
  onOther?(o: NonNullable<Occurrence['other']>, where: Pointing, occurrence: string): void;
  /** Someone clicked something on the draft that leads to no field. `locked` where it is somebody’s to change, but not theirs. */
  onNothing?(locked: boolean): void;
  /** Something on the page to choose for someone, as if they clicked it again. A new `n` does it. */
  choose?: { n: number; occurrence: string; part: string | null } | null;
  /** Where on the page someone comes to. A new `n` goes there, on this page or together with the next one. */
  land?: Land & { n: number };
  /** How much at the foot of it something else lies over, in pixels. The end of the page can then be scrolled clear of that. */
  foot?: number;
  /** What is said when the page can’t be drawn, or when nothing on it can be chosen, in place of the editor’s words. */
  failing?: string;
  nothing?: string;
  /** The frame has a page that this adapter drew. What is chosen on it from now on is chosen there. */
  onDrawn?(adapter: PreviewAdapter): void;
  onBrowse(href: string): void;
  onKey(key: 'Escape' | 'p'): void;
}

/** Why a click on the page led nowhere. Without a mark nobody knows more than that: the template may print a field and not say so. */
export const whyNot = (locked: boolean) => locked ? 'This part belongs to something that you can’t change here. Ask a site administrator if you need to.' : 'This part isn’t set up to be changed here. A developer can change it in the site’s code, or give it a field.';

const WIDTH = { desktop: 1280, 'desktop-actual': 1280, phone: 390, fill: 0 };

export function PreviewFrame(p: PreviewFrameProps) {
  const [attempt, setAttempt] = useState(0);
  // A new session per frame: anything a replaced or navigated frame sends is ignored.
  const session = useMemo(() => crypto.randomUUID(), [attempt]);
  const frame = useRef<HTMLIFrameElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const loads = useRef(0);
  /** The pictures that this frame has already. */
  const has = useRef(new Set<string>());
  const asked = useRef(0);
  /** The last place someone was brought to. */
  const landed = useRef(0);
  const shown = useRef<{ generation: number; key: string; occurrences: Occurrence[]; adapter?: PreviewAdapter }>({ generation: 0, key: '', occurrences: [] });
  /** The entry’s own areas on each drawing of the draft that the frame may still have, by generation. Nothing is typed in another entry’s. */
  const pages = useRef(new Map<number, Occurrence[]>());
  /** Whether the frame may think it is in Edit. */
  const edits = useRef(true);
  // Kept through redraws of the same page, so a note about it isn’t announced again at every change.
  const [marked, setMarked] = useState<{ key: string; ids: string[] } | null>(null);
  const [drawn, setDrawn] = useState<{ generation: number; key: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const latest = useRef(p); latest.current = p;
  const port = useRef<MessagePort | null>(null);
  const send = useCallback((m: ToFrame) => port.current?.postMessage(m), []);
  const drafted = useCallback((): Texts => { const { draft } = latest.current; return draft ? textsOf(draft.schema, draft.session.get()) : {}; }, []);
  const texts = useCallback((): Texts => latest.current.source.kind === 'draft' ? drafted() : {}, [drafted]);
  /** What is being typed on the page, and how many other pages print it too. */
  const [typing, setTyping] = useState<{ fieldId: string; others: number } | null>(null);
  const writing = useRef<PageWriting | null>(null);
  /** Which texts the frame has last tried, so that it is asked once and not at every letter. */
  const tried = useRef('');
  const [news, setNews] = useState('');
  /** How often someone else’s words had come into it when this was last said. */
  const arrived = useRef(0);

  useEffect(() => {
    const el = pane.current!;
    // One that fills its place is as wide as `--wb-under` says beyond it. A bar for that must not make the page shorter.
    const watch = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.dataset.fit === 'fill' ? el.offsetHeight : el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    loads.current = 0; has.current = new Set(); setReady(false); pages.current.clear(); tried.current = '';
    // Without one there are no texts, so nothing ever begins. What has begun ends in the draft it began in, also when another is open by then, or none.
    let begun: DraftSession | null = null;
    const drafts = () => begun ?? latest.current.draft!.session;
    /** They went elsewhere before what they typed first was heard here. */
    let gone = false;
    const typist = writing.current = new PageWriting({
      session: { edit: (f, v) => drafts().edit(f, v), clash: (f, v) => drafts().clash(f, v), compose: f => drafts().compose(f), leave: f => drafts().leave(f) }, texts: () => begun && begun !== latest.current.draft?.session ? {} : drafted(), send, open: () => edits.current, long: () => longOf(latest.current.draft!.schema), saved: f => String(drafts().get().saved[f] ?? '').replace(/\r\n?/g, '\n'),
      onBegin: ({ fieldIds, fieldId, late }) => {
        const from = begun = latest.current.draft!.session, { adapter, recordId, path } = latest.current, { body } = from.get();
        arrived.current = drafts().get().arrivals[fieldId]?.count ?? 0; if (late) arrived.current--; setTyping({ fieldId, others: 0 });
        if (gone && document.activeElement !== frame.current) typist.leave(); else latest.current.onType?.({ fieldIds, part: fieldId });
        adapter.showing({ recordId, fieldId, body }).then(all => setTyping(now => now?.fieldId === fieldId ? { fieldId, others: all.filter(l => l.path !== path).length } : now), () => {});
      },
      onEnd: fieldId => { begun = null; setTyping(null); setNews(''); latest.current.onTyped?.(fieldId); },
    });
    const hear = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = readFrameMessage(e.data, session);
      if (!m) return;
      if (m.type === 'ready') {
        if (port.current || !e.ports[0]) return;
        port.current = e.ports[0];
        return setReady(true);
      }
      // The sidebar is the frame’s neighbour, not whoever drew it. `Shell` listens for its key in the window.
      if (m.type === 'key') return m.key === '[' ? void dispatchEvent(new KeyboardEvent('keydown', { key: '[' })) : latest.current.onKey(m.key);
      if (m.type === 'write') return typist.hear(m, pages.current.get(m.generation));
      if (m.type === 'done') return typist.done(m.n);
      if (m.type === 'undone') return typist.fieldId !== null && latest.current.onRefuse?.(typist.fieldId);
      if (m.type === 'mode') { edits.current = m.mode === 'edit' || latest.current.mode === 'edit'; return; }
      // Its messages come in order, so nothing typed on an older drawing can follow this.
      if (m.type === 'drawn') for (const g of pages.current.keys()) if (g < m.generation) pages.current.delete(g);
      if (m.generation !== shown.current.generation) return;
      if (m.type === 'drawn') { setMarked({ key: shown.current.key, ids: m.occurrences }); return latest.current.onDrawn?.(shown.current.adapter!); }
      if (m.type === 'navigate') return latest.current.onBrowse(m.href);
      if (m.type === 'place') return setBox(m.box);
      if (m.type === 'shown') { // Part of the page can be out of sight at the side.
        const el = pane.current!, by = frame.current.getBoundingClientRect().width / frame.current.offsetWidth, left = Math.max(0, m.box[0] * by - 12), right = (m.box[0] + m.box[2]) * by + 12;
        if (right > el.scrollLeft + el.clientWidth || left < el.scrollLeft) el.scrollLeft = right - left > el.clientWidth || left < el.scrollLeft ? left : right - el.clientWidth;
        return;
      }
      if (m.type === 'nothing') return latest.current.source.kind === 'draft' ? latest.current.onNothing?.(m.locked) : undefined;
      const to = choiceOn(shown.current.occurrences, m.occurrence, m.part);
      if (!to) return;
      setBox(m.box);
      const { other, ...where } = to;
      if (other) latest.current.onOther?.(other, where, m.occurrence); else latest.current.onPoint(where);
    };
    addEventListener('message', hear);
    // Going to anything else here ends what is being typed there. The frame can’t tell that from another window coming to the front.
    const away = (e: Event) => { if (e.target !== frame.current) { gone = true; typist.leave(); } }, back = () => { gone = false; };
    document.addEventListener('focusin', away); document.addEventListener('pointerdown', away, true); addEventListener('blur', back);
    return () => {
      removeEventListener('message', hear); document.removeEventListener('focusin', away); document.removeEventListener('pointerdown', away, true); removeEventListener('blur', back);
      typist.stop(); port.current?.close(); port.current = null;
    };
  }, [session, drafted, send]);

  const { source } = p;
  const wanted = source.kind === 'draft' ? 'draft' : source.kind === 'served' ? `served:${source.destinationId}` : `${source.candidateId}:${source.side}`;
  useEffect(() => {
    if (!ready) return;
    const generation = ++asked.current;
    const key = `${p.recordId} ${p.path} ${wanted}`;
    const ask = { recordId: p.recordId, path: p.path, still: () => generation === asked.current }, now = texts(), long = p.draft ? longOf(p.draft.schema).filter(f => Object.hasOwn(now, f)) : [];
    // An empty text prints nothing, or words such as “No title yet”, and a long one may put its lines in paragraphs. Drawn once more with words of ours in both, the page shows where and how it prints them. That stays so while the same texts are empty.
    const unknown = Object.keys(now).filter(f => long.includes(f) || !now[f]!.trim()), about = `${key} ${unknown}`;
    const trial = tried.current === about ? undefined : source.kind === 'draft' && unknown.length ? p.adapter.render({ ...ask, source: { kind: 'draft', body: { ...source.body, ...Object.fromEntries(unknown.map(f => [f, long.includes(f) ? STAND_IN_LINES : STAND_IN])) } } }).then(t => t.html, () => null) : null;
    Promise.all([p.adapter.render({ ...ask, source }), trial]).then(([r, way]) => {
      // A slower, older render must not replace a newer one.
      if (generation !== asked.current) return;
      shown.current = { generation, key, occurrences: r.occurrences, adapter: p.adapter };
      if (source.kind === 'draft') pages.current.set(generation, ownAreas(r.occurrences));
      if (way !== undefined) tried.current = way === null ? '' : about; // Without one, the frame forgets the last.
      const pictures = Object.entries(r.pictures ?? {}).filter(([standIn]) => !has.current.has(standIn));
      for (const [standIn] of pictures) has.current.add(standIn);
      const { land } = latest.current, to = land && land.n !== landed.current ? { land: { step: land.step, at: land.at, back: land.back } } : {};
      if (land) landed.current = land.n;
      send({ type: 'render', generation, ...to, page: key, html: r.html, pictures, texts: now, long, ...(way === undefined ? {} : { trial: way }), ...toFrame(r.occurrences, f => latest.current.nameFields([f])) });
      setFailed(false); setDrawn({ generation, key });
    }, (e: { stuck?: boolean } | undefined) => { if (generation === asked.current || e?.stuck && generation > shown.current.generation) setFailed(true); });
  }, [ready, send, texts, p.adapter, p.recordId, p.path, source, wanted]);

  useEffect(() => { if (ready && p.foot !== undefined) send({ type: 'foot', height: p.foot }); }, [ready, send, p.foot]);
  useEffect(() => { if (p.mode === 'edit') edits.current = true; if (ready) send({ type: 'mode', mode: p.mode }); }, [ready, send, p.mode]);
  // Who may change what can move while the page stays the same, and someone else’s words can arrive in what is being typed.
  const may = JSON.stringify(texts());
  useEffect(() => {
    if (ready && shown.current.key === `${p.recordId} ${p.path} ${wanted}`) send({ type: 'texts', texts: JSON.parse(may) as Texts }); // Another page brings its own.
    writing.current?.look();
  }, [ready, send, may, p.recordId, p.path, wanted]);
  // What was typed for one entry must never reach another.
  const draft = p.draft?.session;
  useEffect(() => () => { pages.current.clear(); writing.current?.stop(); }, [p.recordId, draft]);

  // Someone else’s words in what is being typed. The field at the side has its sign once they are done, and may be out of sight.
  const arrival = typing && p.draft ? p.draft.session.get().arrivals[typing.fieldId] : undefined;
  useEffect(() => {
    if (!typing || !arrival) return; // Nothing has come into it, or it is a short one, where two values are asked about instead.
    writing.current?.share(typing.fieldId);
    const { count, how, by } = arrival;
    if (count > arrived.current && how !== 'apart') setNews(`${by ?? 'Someone else'} ${how === 'joined' ? 'also changed this. Both edits were put together here.' : 'changed this. The text here was updated.'}`);
    arrived.current = count;
  }, [typing?.fieldId, arrival]);

  const done = useRef({ reveal: 0, focus: p.focus }); // A new frame never takes the keyboard by itself.
  const { pointing } = p;
  const label = typing ? p.nameFields([typing.fieldId]) + (typing.others ? `, also on ${typing.others === 1 ? '1 other page' : `${typing.others} other pages`}` : '') : p.label;
  const follow = !!p.above;
  const matching = useCallback(() => {
    if (!pointing) return [];
    const occurrences = ownAreas(shown.current.occurrences);
    const exact = occurrences.filter(o => o.fieldIds.length === pointing.fieldIds.length && o.fieldIds.every(f => pointing.fieldIds.includes(f)));
    return exact.length ? exact : occurrences.filter(o => o.fieldIds.includes(pointing.part ?? pointing.fieldIds[0]!));
  }, [pointing]);
  useEffect(() => {
    if (!drawn) return;
    const occurrences = matching();
    send({
      type: 'select', occurrences: occurrences.map(o => o.id), part: pointing?.part ?? null, label: follow ? '' : label, // What lies beside it has the name.
      reveal: done.current.reveal !== p.reveal, focus: done.current.focus !== p.focus, follow,
    });
    if (done.current.focus !== p.focus) frame.current?.focus();
    done.current = { reveal: p.reveal, focus: p.focus };
  }, [drawn, matching, send, label, p.reveal, p.focus, pointing, follow]);

  const { choose } = p;
  useEffect(() => { if (choose) send({ type: 'choose', occurrence: choose.occurrence, part: choose.part }); }, [choose?.n, send]);

  // To a part of the page that is there. With another page it goes along with that.
  const here = `${p.recordId} ${p.path} ${wanted}`, { land } = p;
  useEffect(() => {
    if (!land || land.n === landed.current || drawn?.key !== here) return;
    landed.current = land.n; send({ type: 'land', land: { step: land.step, at: land.at, back: land.back } });
  }, [land?.n, drawn, here, send]);

  const width = WIDTH[p.fit] || room.w;
  const scale = p.fit === 'desktop' || p.fit === 'phone' ? Math.min(1, room.w / width || 1) : 1;
  const current = drawn?.key === here;
  const told = !failed && current && marked?.key === here ? marked.ids : null;
  const nothing = p.mode === 'edit' && told?.length === 0;
  return (
    <div className="wb-preview" ref={pane} data-fit={p.fit} onScroll={({ target, currentTarget: el }) => { if (target === el) { el.scrollTop = 0; el.style.setProperty('--wb-left', `${el.scrollLeft}px`); } }} aria-busy={!current && !failed}>
      <iframe key={session} ref={frame} title={p.title ?? 'Page preview'} sandbox="allow-scripts" srcDoc={frameDocument(session)} referrerPolicy="no-referrer"
        style={p.fit === 'fill' ? { width: 'calc(100% + var(--wb-under, 0px))', height: room.h, left: 0 } : { width, height: room.h / scale, transform: `scale(${scale})`, left: Math.max(0, (room.w - width * scale) / 2) }}
        // One load is ours. Another means the frame went somewhere else, so stop talking to it.
        onLoad={() => { if (++loads.current > 1) { setReady(false); setAttempt(a => a + 1); } }} />
      <div role="status">{typing && news && <p className="wb-float">{news}</p>}</div>
      {/* It can be opened without a choice on the page. Then it lies at the foot. */}
      {p.above && <Above {...p.above} frame={frame} box={box ?? [0, room.h, 0, 0]} scale={scale} />}
      {nothing && <p className="wb-float" role="status">{p.nothing ?? 'Nothing on this page can be chosen. Use the fields instead.'}</p>}
      {failed && <p className="wb-float" role="status">{p.failing ?? 'The preview couldn’t be drawn. Your fields still work and still save.'}</p>}
      {told && !nothing && pointing && !matching().some(o => told.includes(o.id)) && <p className="wb-float" role="status">This page doesn’t show {p.label || 'this field'}.</p>}
    </div>
  );
}
