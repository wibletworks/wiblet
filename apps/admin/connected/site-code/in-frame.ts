import { FAILED, HERE, SITE_CODE } from './names.ts';
import type { Line, Open } from './site-code.ts';

/**
 * A frame with an origin of its own, and in it the worker that the site’s code runs in. It is another frame than the one a page is shown in: what a page has in it
 * can’t speak for the code that drew it, and one that never ends leaves on screen what was there. Taking the frame away ends the worker, whatever it is doing.
 */
export const inFrame: Open = on => {
  const box = document.createElement('div'), frame = document.createElement('iframe');
  box.style.display = 'none';
  frame.setAttribute('sandbox', 'allow-scripts'); frame.referrerPolicy = 'no-referrer'; frame.src = SITE_CODE; frame.title = 'Site code';
  let came = false, late: ReturnType<typeof setTimeout> | undefined;
  const hear = (e: MessageEvent) => {
    if (e.source === null || e.source !== frame.contentWindow) return;
    // The worker can turn out not to be there after its line came. Once the code is in it, nobody hears that any more (site-code.ts).
    if (e.data === HERE && e.ports[0] && !came) { came = true; on.here(e.ports[0] as Line); } else if (e.data === FAILED) on.failed();
  };
  // What the server gave instead, or a browser’s own page about it, says nothing.
  frame.onload = () => { late ??= setTimeout(() => { if (!came) on.failed(); }, 1000); };
  addEventListener('message', hear);
  // Out of reach of whatever looks for the page on screen: there is nothing to see in it.
  box.attachShadow({ mode: 'closed' }).append(frame);
  document.body.append(box);
  return () => { clearTimeout(late); removeEventListener('message', hear); box.remove(); };
};
