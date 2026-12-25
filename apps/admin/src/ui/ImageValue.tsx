import { createContext, useContext, useId, useLayoutEffect, useRef } from 'react';
import type { Field, Json } from '../contracts.ts';
import { cropOf, type Crop } from '../values.ts';

// Zoom comes first: a picture of the frame’s own shape can’t move until it is larger than the frame.
const PARTS = [['zoom', 'Zoom', 100, 400], ['x', 'Horizontal', 0, 100], ['y', 'Vertical', 0, 100]] as const;

/** The descriptions and framing of pictures chosen before, by picture. */
export type LeftPictures = { [asset: string]: { alt?: string | undefined; crop?: Json | undefined } };
/** Another way to choose, beside the list: a host with a library puts its button here. `alt` is a description to begin with, used only where there is none. */
export const PictureLibrary = createContext<((o: { /** Left out, it is a picture. */ kind?: 'document'; field: string; chosen: string | undefined; onPick(asset: string, alt?: string): void }) => React.ReactNode) | null>(null);

/** One use of a picture: which one, its description here and how it is framed here. The picture itself is shared. */
export function ImageValue({ field, value, missing, locked, common, alt, left, set }: { field: Field & { type: 'image' }; value: Json | undefined; /** What to call an image we can’t find. */ missing: string; locked: boolean; /** The ID of a sign that is about the description, not about which picture. */ alt?: string | undefined; common: { onKeyDown?: React.KeyboardEventHandler }; /** One for every place where this field is drawn. */ left: LeftPictures; set(v: Json): void }) {
  const v = (value ?? {}) as { asset?: string; alt?: string; crop?: Json };
  const id = useId();
  // A description belongs to one image, or to the first one chosen if it was typed before. So does framing. Arrowing through the list must not carry them over, or lose them.
  const replace = (asset: string, suggested?: string) => {
    if (v.asset) left[v.asset] = { alt: v.alt, crop: v.crop };
    const { alt: _, crop: __, ...rest } = v, { alt = v.asset ? suggested : v.alt || (suggested ?? v.alt), crop } = left[asset] ?? {};
    set({ ...rest, asset, ...(alt === undefined ? {} : { alt }), ...(crop === undefined ? {} : { crop }) });
  };
  const library = useContext(PictureLibrary), pick = useRef(replace);
  pick.current = replace; // The value can change while a library is open.
  const chosen = field.options.find(o => o.value === v.asset);
  const crop = cropOf(v.crop), now: Crop = crop ?? { x: 50, y: 50, zoom: 100 };
  const reset = () => { const { crop: _, ...rest } = v; if ('crop' in v) set(rest); };
  // Someone else can clear the picture while the keyboard is on its framing, which then goes. Stay in the field.
  const list = useRef<HTMLSelectElement>(null), framing = useRef(false);
  useLayoutEffect(() => { if (!v.asset && framing.current && document.activeElement === document.body) list.current?.focus(); framing.current = false; }, [!v.asset]);
  return (
    <div className="wb-image">
      {chosen?.src ? <span className="wb-thumb"><img src={chosen.src} alt="" style={crop ? { objectPosition: `${crop.x}% ${crop.y}%`, transform: `scale(${crop.zoom / 100})`, transformOrigin: `${crop.x}% ${crop.y}%` } : undefined} /></span> : <span className="wb-noimage">{chosen ? 'Reading the picture…' : v.asset ? missing : 'No image'}</span>}
      <div>
        <select {...common} {...(alt ? { 'aria-describedby': undefined } : {})} ref={list} disabled={locked} value={v.asset ?? ''} onChange={e => replace(e.currentTarget.value)}>
          {!chosen && <option value={v.asset ?? ''}>{v.asset ? missing : 'Choose an image'}</option>}
          {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {!locked && library?.({ field: field.id, chosen: v.asset, onPick: (asset, alt) => pick.current(asset, alt) })}
        <label htmlFor={`${id}-alt`}>Description for people who can’t see it</label>
        <input id={`${id}-alt`} type="text" aria-describedby={alt} readOnly={locked} value={v.alt ?? ''} onChange={e => set({ ...v, alt: e.currentTarget.value })} />
        {v.asset && <div className="wb-framing" role="group" aria-labelledby={`${id}-framing`} aria-describedby={`${id}-only`} onKeyDown={common.onKeyDown}
          onFocus={() => { framing.current = true; }} onBlur={(e: React.FocusEvent<HTMLElement>) => { if (e.target.isConnected && document.activeElement !== e.target) framing.current = false; }}>
          <h3 id={`${id}-framing`}>Framing here</h3>
          <p id={`${id}-only`}>{crop ? 'Set for this use only.' : 'The page’s own framing.'} The picture stays as it is everywhere else.{!locked && ' Zoom in to move it further.'}</p>
          {PARTS.map(([part, label, least, most]) => <div key={part}>
            <label htmlFor={`${id}-${part}`}>{label}</label>
            <input id={`${id}-${part}`} type="range" min={least} max={most} step={1} disabled={locked} value={now[part]} aria-valuetext={`${now[part]}%`} onChange={e => set({ ...v, crop: { ...now, [part]: e.currentTarget.valueAsNumber } })} />
            <span aria-hidden="true">{now[part]}%</span>
          </div>)}
          {!locked && <button type="button" className="wb-plain" aria-disabled={v.crop === undefined} onClick={reset}>Reset framing</button>}
        </div>}
      </div>
    </div>
  );
}
