import { BRAND_AT } from '../brand/at.ts';

/** The small mark, for 16 to 31 px. The same drawing is right in both looks. It says nothing by itself, so the word Wiblet stands beside it. */
export const Mark = () => <img className="wb-mark" src={`${BRAND_AT}marks/wiblet-small.svg`} width={22} height={22} alt="" />;

/** One drawing in both looks, chosen as the colours are: by what the computer is set to. The box has its size before the drawing comes. */
const Both = ({ of: [day, ink], away, ...box }: { of: [string, string]; className: string; width: number; height: number; alt: string; away?: boolean | undefined }) =>
  <picture><source srcSet={BRAND_AT + ink} media="(prefers-color-scheme:dark)" /><img src={BRAND_AT + day} {...box} data-off={away ? '' : undefined} /></picture>;

/** The mark with the word beside it, once, on a screen for someone who isn’t in yet. */
export const Lockup = () => <Both className="wb-lockup" of={['marks/lockup-product.svg', 'marks/lockup-product-night.svg']} width={131} height={36} alt="Wiblet" />;

/** What each drawing stands for. One idea has one drawing on every screen, and `ui-guide.md` says when each is right. */
export const SPOTS = {
  begin: 'ink-pot', nothing: 'tray', search: 'proof', pages: 'frame', people: 'cap', publishing: 'bundle', history: 'drawer', plugins: 'spanner', hosting: 'lantern',
} as const;
export type SpotName = keyof typeof SPOTS;
/** A drawing for an empty screen or a first step, above its heading. It is decoration: the words beside it say everything. Never beside trouble, and never a button. */
export const Spot = ({ name }: { name: SpotName }) => <Both className="wb-spot" of={[`spots/${SPOTS[name]}-day.svg`, `spots/${SPOTS[name]}-night.svg`]} width={112} height={112} alt="" />;

/**
 * Who does the job, for an empty screen that fills the page: `whole` on `Empty`. All are 160px high.
 * An idea that is about access has nobody. The numbers are the drawings’ own proportions.
 */
export const CREW = {
  runner: [1018, 886], editor: [793, 852], compositor: [1025, 900], archivist: [1051, 894], machinist: [933, 907], lamplighter: [878, 850],
} as const;
export const WORKERS: { [idea in SpotName]?: keyof typeof CREW } = {
  begin: 'compositor', nothing: 'archivist', search: 'editor', pages: 'compositor', publishing: 'runner', history: 'archivist', plugins: 'machinist', hosting: 'lamplighter',
};
/** One of the six Wiblets at work, in place of the object that stands for the same idea. One to a screen, never in a dialog or a panel, and nowhere that a `Spot` may not be. */
export const Worker = ({ name, away }: { name: keyof typeof CREW; /** Only the room is kept. */ away?: boolean }) => <Both className="wb-worker" of={[`crew/${name}-day.svg`, `crew/${name}-night.svg`]} width={Math.round(160 * CREW[name][0] / CREW[name][1])} height={160} alt="" away={away} />;

/** The press and three of its workers: once, beside or above how someone makes a new installation theirs. Nothing is set across it. The brand has it at 480px or wider, so in a window narrower than that and the space beside it the Runner stands there. `wb-press` in `connected/first-launch.css` keeps the room for either. */
export const Press = () => <picture><source srcSet={`${BRAND_AT}scenes/press-night.svg`} media="(min-width:544px) and (prefers-color-scheme:dark)" /><source srcSet={`${BRAND_AT}scenes/press-day.svg`} media="(min-width:544px)" />
  <source srcSet={`${BRAND_AT}crew/runner-night.svg`} media="(prefers-color-scheme:dark)" /><img className="wb-press" src={`${BRAND_AT}crew/runner-day.svg`} alt="" /></picture>;
