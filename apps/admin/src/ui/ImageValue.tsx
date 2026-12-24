import { useId, useRef } from 'react';
import type { Field, Json } from '../contracts.ts';

/** One use of a picture: which one, and its description here. The picture itself is shared. */
export function ImageValue({ field, value, missing, locked, common, set }: { field: Field & { type: 'image' }; value: Json | undefined; /** What to call an image we can’t find. */ missing: string; locked: boolean; common: object; set(v: Json): void }) {
  const v = (value ?? {}) as { asset?: string; alt?: string };
  const altId = useId();
  // A description belongs to one image, or to the first one chosen if it was typed before. Arrowing through the list must not carry it over, or lose it.
  const written = useRef<{ [asset: string]: string }>({});
  const replace = (asset: string) => {
    if (v.asset && v.alt !== undefined) written.current[v.asset] = v.alt;
    const { alt: _, ...rest } = v, alt = written.current[asset] ?? (v.asset ? undefined : v.alt);
    set({ ...rest, asset, ...(alt === undefined ? {} : { alt }) });
  };
  const chosen = field.options.find(o => o.value === v.asset);
  return (
    <div className="wb-image">
      {chosen ? <img src={chosen.src} alt="" /> : <span className="wb-noimage">{v.asset ? missing : 'No image'}</span>}
      <div>
        <select {...common} disabled={locked} value={v.asset ?? ''} onChange={e => replace(e.currentTarget.value)}>
          {!chosen && <option value={v.asset ?? ''}>{v.asset ? missing : 'Choose an image'}</option>}
          {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label htmlFor={altId}>Description for people who can’t see it</label>
        <input id={altId} type="text" readOnly={locked} value={v.alt ?? ''} onChange={e => set({ ...v, alt: e.currentTarget.value })} />
      </div>
    </div>
  );
}
