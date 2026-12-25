import { BRAND_AT } from '../brand/at.ts';

/** The small mark, for 16 to 31 px. The same drawing is right in both looks. It says nothing by itself, so the word Wiblet stands beside it. */
export const Mark = () => <img className="wb-mark" src={`${BRAND_AT}marks/wiblet-small.svg`} width={22} height={22} alt="" />;

/** One drawing in both looks, chosen as the colours are: by what the computer is set to. The box has its size before the drawing comes. */
const Both = ({ of: [day, ink], ...box }: { of: [string, string]; className: string; width: number; height: number; alt: string }) =>
  <picture><source srcSet={BRAND_AT + ink} media="(prefers-color-scheme:dark)" /><img src={BRAND_AT + day} {...box} /></picture>;

/** The mark with the word beside it, once, on a screen for someone who isn’t in yet. */
export const Lockup = () => <Both className="wb-lockup" of={['marks/lockup-product.svg', 'marks/lockup-product-night.svg']} width={131} height={36} alt="Wiblet" />;

/** What each drawing stands for. One idea has one drawing on every screen, and `ui-guide.md` says when each is right. */
export const SPOTS = {
  begin: 'ink-pot', nothing: 'tray', search: 'proof', pages: 'frame', people: 'cap', publishing: 'bundle', history: 'drawer', plugins: 'spanner', hosting: 'lantern',
} as const;
export type SpotName = keyof typeof SPOTS;
/** A drawing for an empty screen or a first step, above its heading. It is decoration: the words beside it say everything. Never beside trouble, and never a button. */
export const Spot = ({ name }: { name: SpotName }) => <Both className="wb-spot" of={[`spots/${SPOTS[name]}-day.svg`, `spots/${SPOTS[name]}-night.svg`]} width={112} height={112} alt="" />;
