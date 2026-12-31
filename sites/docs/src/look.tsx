// The parts that every page shares: Wiblet's own drawings, which come in one file for each look, and what's in the head and the header.

const Pair = ({ name, alt = '', width, height, late }: { name: (look: 'day' | 'night') => string; alt?: string; width: number; height: number; late?: boolean }) => (
  <>{(['day', 'night'] as const).map((look) => <img key={look} className={look === 'day' ? 'for-day' : 'for-ink'} src={name(look)} alt={alt} width={width} height={height} loading={late ? 'lazy' : undefined} />)}</>
)
export const DRAWINGS = { compositor: 'Someone setting type', pages: 'Pages', spanner: 'A spanner', lantern: 'A lantern' }
export type Drawing = keyof typeof DRAWINGS
/** It says nothing that the words beside it don't, so it has no words of its own. */
export const Art = ({ name, size, late }: { name: Drawing; size: number; late?: boolean }) => <span className="art"><Pair name={(look) => `/brand/${name}-${look}.svg`} width={size} height={name === 'compositor' ? Math.round(size * 900 / 1025) : size} late={late ?? false} /></span>
export const Lockup = () => <Pair name={(look) => `/brand/lockup-product${look === 'night' ? '-night' : ''}.svg`} alt="Wiblet" width={102} height={28} />

/** Runs before anything is drawn, so a page never shows in one look and then the other. */
export const LOOK = `try { const look = localStorage.getItem('look'); if (look) document.documentElement.dataset.look = look } catch {}`
