import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Occurrence, PreviewAdapter, PreviewSource, RecordSchema } from '../contracts.ts';
import type { DraftSession } from '../draft-session.ts';
import { PageWriting, textsOf, type Texts } from '../page-writing.ts';
import { STAND_IN, frameDocument, readFrameMessage, type ToFrame } from '../preview-bridge.ts';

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
  /** Names fields for people who can’t see the outlines. */
  nameFields(fieldIds: string[]): string;
  /** Changes when the page should bring the chosen part into view, or take keyboard focus. */
  reveal: number;
  focus: number;
  onPoint(p: Pointing): void;
  /** Whose words may be typed on the page. Leave out where nothing can be. */
  draft?: { session: DraftSession; schema: RecordSchema } | undefined;
  /** Someone has begun typing on the page. Unlike `onPoint`, the keyboard stays there. */
  onType?(p: Pointing): void;
  onBrowse(href: string): void;
  onKey(key: 'Escape' | 'p'): void;
}

const WIDTH = { desktop: 1280, 'desktop-actual': 1280, phone: 390, fill: 0 };

export function PreviewFrame(p: PreviewFrameProps) {
  const [attempt, setAttempt] = useState(0);
  // A new session per frame: anything a replaced or navigated frame sends is ignored.
  const session = useMemo(() => crypto.randomUUID(), [attempt]);
  const frame = useRef<HTMLIFrameElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const loads = useRef(0);
  const asked = useRef(0);
  const shown = useRef<{ generation: number; key: string; occurrences: Occurrence[] }>({ generation: 0, key: '', occurrences: [] });
  /** What was listed on each drawing of the draft that the frame may still have, by generation. */
  const pages = useRef(new Map<number, Occurrence[]>());
  /** Whether the frame may think it is in Edit. */
  const edits = useRef(true);
  // Kept through redraws of the same page, so a note about it isn’t announced again at every change.
  const [marked, setMarked] = useState<{ key: string; ids: string[] } | null>(null);
  const [drawn, setDrawn] = useState<{ generation: number; key: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const latest = useRef(p); latest.current = p;
  const port = useRef<MessagePort | null>(null);
  const send = useCallback((m: ToFrame) => port.current?.postMessage(m), []);
  const drafted = useCallback((): Texts => { const { draft } = latest.current; return draft ? textsOf(draft.schema, draft.session.get()) : {}; }, []);
  const texts = useCallback((): Texts => latest.current.source.kind === 'draft' ? drafted() : {}, [drafted]);
  /** What is being typed on the page, and how many other pages print it too. */
  const [typing, setTyping] = useState<{ fieldId: string; others: number } | null>(null);
  const writing = useRef<PageWriting | null>(null);

  useEffect(() => {
    const el = pane.current!;
    const watch = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    loads.current = 0; setReady(false); pages.current.clear();
    const drafts = () => latest.current.draft!.session; // Without one there are no texts, so nothing ever begins.
    /** They went elsewhere before what they typed first was heard here. */
    let gone = false;
    const typist = writing.current = new PageWriting({
      session: { edit: (f, v) => drafts().edit(f, v), clash: (f, v) => drafts().clash(f, v), compose: f => drafts().compose(f), leave: f => drafts().leave(f) }, texts: drafted, send, open: () => edits.current, saved: f => String(drafts().get().saved[f] ?? ''),
      onBegin: ({ fieldIds, fieldId }) => {
        const { adapter, recordId, path } = latest.current, { body } = drafts().get();
        setTyping({ fieldId, others: 0 });
        if (gone && document.activeElement !== frame.current) typist.leave(); else latest.current.onType?.({ fieldIds, part: fieldId });
        adapter.showing({ recordId, fieldId, body }).then(all => setTyping(now => now?.fieldId === fieldId ? { fieldId, others: all.filter(l => l.path !== path).length } : now), () => {});
      },
      onEnd: () => setTyping(null),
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
      if (m.type === 'key') return latest.current.onKey(m.key);
      if (m.type === 'write') return typist.hear(m, pages.current.get(m.generation));
      if (m.type === 'done') return typist.done(m.n);
      if (m.type === 'mode') { edits.current = m.mode === 'edit' || latest.current.mode === 'edit'; return; }
      // Its messages come in order, so nothing typed on an older drawing can follow this.
      if (m.type === 'drawn') for (const g of pages.current.keys()) if (g < m.generation) pages.current.delete(g);
      if (m.generation !== shown.current.generation) return;
      if (m.type === 'drawn') return setMarked({ key: shown.current.key, ids: m.occurrences });
      if (m.type === 'navigate') return latest.current.onBrowse(m.href);
      const o = shown.current.occurrences.find(x => x.id === m.occurrence);
      if (o) latest.current.onPoint({ fieldIds: o.fieldIds, part: m.part && o.fieldIds.includes(m.part) ? m.part : null });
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
    const ask = { recordId: p.recordId, path: p.path }, now = texts(), empty = Object.keys(now).filter(f => !now[f]!.trim());
    // An empty text prints nothing, or words such as “No title yet”. Drawn once more with a word in it, the page shows where that word stands alone.
    const trial = source.kind === 'draft' && empty.length ? p.adapter.render({ ...ask, source: { kind: 'draft', body: { ...source.body, ...Object.fromEntries(empty.map(f => [f, STAND_IN])) } } }).then(t => t.html, () => null) : null;
    Promise.all([p.adapter.render({ ...ask, source }), trial]).then(([r, tried]) => {
      // A slower, older render must not replace a newer one.
      if (generation !== asked.current) return;
      shown.current = { generation, key, occurrences: r.occurrences };
      if (source.kind === 'draft') pages.current.set(generation, r.occurrences);
      send({ type: 'render', generation, page: key, html: r.html, texts: now, trial: tried, names: Object.fromEntries(r.occurrences.map(o => [o.id, Object.fromEntries(o.fieldIds.map(f => [f, latest.current.nameFields([f])]))])) });
      setFailed(false); setDrawn({ generation, key });
    }, () => { if (generation === asked.current) setFailed(true); });
  }, [ready, send, texts, p.adapter, p.recordId, p.path, source, wanted]);

  useEffect(() => { if (p.mode === 'edit') edits.current = true; if (ready) send({ type: 'mode', mode: p.mode }); }, [ready, send, p.mode]);
  // Who may change what can move while the page stays the same, and someone else’s words can arrive in what is being typed.
  const may = JSON.stringify(texts());
  useEffect(() => { if (ready) send({ type: 'texts', texts: JSON.parse(may) as Texts }); writing.current?.look(); }, [ready, send, may]);

  const done = useRef({ reveal: 0, focus: p.focus }); // A new frame never takes the keyboard by itself.
  const { pointing } = p;
  const label = typing ? p.nameFields([typing.fieldId]) + (typing.others ? `, also on ${typing.others === 1 ? '1 other page' : `${typing.others} other pages`}` : '') : p.label;
  const matching = useCallback(() => {
    if (!pointing) return [];
    const { occurrences } = shown.current;
    const exact = occurrences.filter(o => o.fieldIds.length === pointing.fieldIds.length && o.fieldIds.every(f => pointing.fieldIds.includes(f)));
    return exact.length ? exact : occurrences.filter(o => o.fieldIds.includes(pointing.part ?? pointing.fieldIds[0]!));
  }, [pointing]);
  useEffect(() => {
    if (!drawn) return;
    const occurrences = matching();
    send({
      type: 'select', occurrences: occurrences.map(o => o.id), part: pointing?.part ?? null, label,
      reveal: done.current.reveal !== p.reveal, focus: done.current.focus !== p.focus,
    });
    if (done.current.focus !== p.focus) frame.current?.focus();
    done.current = { reveal: p.reveal, focus: p.focus };
  }, [drawn, matching, send, label, p.reveal, p.focus, pointing]);

  const width = WIDTH[p.fit] || room.w;
  const scale = p.fit === 'desktop' || p.fit === 'phone' ? Math.min(1, room.w / width || 1) : 1;
  const key = `${p.recordId} ${p.path} ${wanted}`;
  const current = drawn?.key === key;
  const told = !failed && current && marked?.key === key ? marked.ids : null;
  const nothing = p.mode === 'edit' && told?.length === 0;
  return (
    <div className="wb-preview" ref={pane} data-fit={p.fit} aria-busy={!current && !failed}>
      <iframe key={session} ref={frame} title="Page preview" sandbox="allow-scripts" srcDoc={frameDocument(session)} referrerPolicy="no-referrer"
        style={{ width, height: room.h / scale, transform: `scale(${scale})`, left: Math.max(0, (room.w - width * scale) / 2) }}
        // One load is ours. Another means the frame went somewhere else, so stop talking to it.
        onLoad={() => { if (++loads.current > 1) { setReady(false); setAttempt(a => a + 1); } }} />
      {nothing && <p className="wb-float" role="status">Nothing on this page can be chosen. Use the fields instead.</p>}
      {failed && <p className="wb-float" role="status">The preview couldn’t be drawn. Your fields still work and still save.</p>}
      {told && !nothing && pointing && !matching().some(o => told.includes(o.id)) && <p className="wb-float" role="status">This page doesn’t show {p.label || 'this field'}.</p>}
    </div>
  );
}
