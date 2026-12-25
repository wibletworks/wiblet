// SPDX-License-Identifier: MIT
/** Of a field that Wiblet didn’t find when the template loaded. */
export const hidden = (id: string, as = 'text'): { says: string; fix: string } => ({ says: `${id} is in a component that isn’t always drawn, so Wiblet doesn’t find it and nobody could edit it.`, fix: `ask for it at the top of the page’s own component, and hand it down: const words = ${as}('${id}', …), then <Panel words={words} />.` });
