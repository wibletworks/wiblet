import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Box } from '../preview-bridge.ts';

/** Holds a few fields above the page, beside the part of it that they are about. It covers and pushes nothing, and stays beside that part when the page scrolls. */
export function Above({ label, children, frame, box, scale, onAway, onEscape }: {
  label: string; children: React.ReactNode; frame: RefObject<HTMLIFrameElement | null>;
  /** Where that part is inside the frame, as the frame says. Only used to place this. */
  box: Box; scale: number; onAway(): void; onEscape(): void;
}) {
  const el = useRef<HTMLDivElement>(null), side = useRef<number | null>(null), last = useRef({ onAway, onEscape });
  useEffect(() => { last.current = { onAway, onEscape }; });
  useLayoutEffect(() => { el.current!.showPopover(); }, []);
  const place = useRef(() => {});
  useLayoutEffect(() => {
    place.current = () => {
      const pane = frame.current!.parentElement!.getBoundingClientRect(), f = frame.current!.getBoundingClientRect(), p = el.current!.getBoundingClientRect(), gap = 8;
      // Only as much of it as can be seen. A part can be longer than the window, or have been scrolled away.
      const clip = (v: number, low: number, high: number) => Math.max(low, Math.min(v, high));
      const left = clip(f.left + box[0] * scale, pane.left, pane.right), right = clip(f.left + (box[0] + box[2]) * scale, pane.left, pane.right);
      const top = clip(f.top + box[1] * scale, pane.top, pane.bottom), bottom = clip(f.top + (box[1] + box[3]) * scale, pane.top, pane.bottom);
      const along = Math.max(pane.left + gap, Math.min(left, pane.right - p.width - gap)); // Under or over it, it leaves the fields at the side alone where it can.
      const spots: [number, number][] = [[along, bottom + gap], [along, top - gap - p.height], [right + gap, top], [left - gap - p.width, top]];
      const fits = ([x, y]: [number, number]) => x >= gap && y >= gap && x + p.width <= innerWidth - gap && y + p.height <= innerHeight - gap;
      // It keeps to the side it was on while there is room, so that it doesn’t jump about.
      if (side.current === null || !fits(spots[side.current]!)) { const next = spots.findIndex(fits); side.current = next < 0 ? null : next; }
      // Nowhere clear of it: then in the corner, where it covers least.
      const [x, y] = side.current === null ? [pane.right - p.width - gap, pane.bottom - p.height - gap] : spots[side.current]!;
      const { style } = el.current!, was = style.left + style.top;
      style.left = `${clip(x, gap, innerWidth - p.width - gap)}px`; style.top = `${clip(y, gap, innerHeight - p.height - gap)}px`;
      if (was && was !== style.left + style.top) dispatchEvent(new Event('scroll')); // A calendar or menu opened from here goes with it.
    };
    place.current();
  });
  useEffect(() => {
    const again = () => place.current(), grown = new ResizeObserver(again);
    grown.observe(el.current!); addEventListener('resize', again); addEventListener('scroll', again, true);
    // A dialog lies over everything. It was opened from here, and comes back here.
    const elsewhere = (e: Event) => { if (!el.current?.contains(e.target as Node) && !(e.target as Element).closest?.('dialog[open]')) last.current.onAway(); };
    // A press on the page doesn’t reach this window. It only takes the keyboard there. Going to another window doesn’t.
    const gone = () => setTimeout(() => { if (document.activeElement === frame.current) last.current.onAway(); });
    addEventListener('pointerdown', elsewhere, true); addEventListener('focusin', elsewhere); addEventListener('blur', gone);
    return () => { grown.disconnect(); removeEventListener('resize', again); removeEventListener('scroll', again, true); removeEventListener('pointerdown', elsewhere, true); removeEventListener('focusin', elsewhere); removeEventListener('blur', gone); };
  }, []);
  // It can take the keyboard itself, or a press on an empty spot in it would give that to the page around it, which is a way out.
  return <div ref={el} popover="manual" tabIndex={-1} className="wb-above" role="dialog" aria-label={label}
    onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) { e.preventDefault(); onEscape(); } }}>{children}</div>;
}
