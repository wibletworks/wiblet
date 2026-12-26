# What a site in React is built with

**The files here that end up in a site are under the [MIT licence](LICENSE), and the rest of Wiblet is under the AGPL.** So whoever makes a site owes nobody their code. Each of those files says so in its first line. `bundle.ts` and `name.ts` don’t: they are the part of the server that puts a site together, and stay under the AGPL.

Take nothing from outside this folder into a file under the MIT licence, other than from React. [The whole list, and the test that keeps it true](../../../../docs/architecture/33-licensing.md#what-wiblet-builds-into-a-site).

| | |
| --- | --- |
| `wiblet.ts` | What a site imports from `'wiblet'`, and how its pages are drawn |
| `fields.ts`, `entries.ts` | Fields, menus, entries and collections |
| `jsx-runtime.ts`, `react.ts` | JSX and `'react'`, which tell someone what can’t work on a page |
| `now.ts`, `words.ts` | What is being drawn just now, and the words of its messages |
| `contract.ts`, `*.d.ts` | Types |
| `bundle.ts`, `name.ts` | Not in a site. The server’s side |

[How it works, and why](../../../../docs/architecture/01e-pages-in-react.md).

## A shared frame on two cards

Import `componentDesign` from `wiblet` and declare the settings, variants and placements once in site code. Put the returned style on the card itself. The site’s stylesheet can use `border: var(--frame) solid currentColor` on the card and `color: var(--ink)` on the featured variant.

```tsx
import { componentDesign } from 'wiblet';

const card = componentDesign([
  { id: 'frame', type: 'px', css: '--frame', choices: [0, 2, 6], start: 2, label: 'Frame width' },
  { id: 'ink', type: 'colour', css: '--ink', start: '#123456' }
], [
  { id: 'art', variants: { featured: ['frame', 'ink'], compact: ['frame'] } }
], [
  { id: 'feature', component: 'art', variant: 'featured', region: 'body', edit: { frame: 'feature-frame' } },
  { id: 'grid', component: 'art', variant: 'compact', region: 'body' }
]);

function ArtworkCard({ place, credit }: { place: 'feature' | 'grid'; credit: string }) {
  const { style, variant } = card(place);
  return <article className={variant} style={style}>
    <details><summary>Artist</summary>{credit}</details>
  </article>;
}
```

Choose **Frame width** in Design to change every inheriting card. On a page that draws the feature, set **Feature frame** to 0px. Change the site width to 6px. Every grid card follows it and the feature stays frameless. Choose **Use inherited value** to let the feature follow again. Choosing 2px explicitly keeps it at 2px even when that was the site width. Each repeated use of one placement on the same page shares its choice. The artist disclosure uses native HTML and needs no client script.

A placement takes values from the site, then its optional `shell`, `template`, `page` and `placement` maps in that order. For example, `shell: { frame: 0 }` supplies a shell default. These maps are fixed in site code. A `shell` region accepts only shell and placement maps. In a body, `edit` gives a width its own page option instead of a fixed placement value. The returned `sources` reports which level won for each setting. CSS still inherits through the DOM, so keep unrelated wrappers separate.

Use distinct lower-case IDs starting with a letter, with digits and hyphens allowed, and prefix CSS names with `--`. Supply six-digit hex colours or up to 16 distinct whole pixel choices from 0 through 1024 including the starting width. The renderer writes only declared properties and checked values. Page choices store `inherit` or a value such as `px2`. Keep saved choices valid when revising a site. The helper uses existing Design and page fields with their existing permissions.

## Follow a setting across components

Add `{ id: 'edge', type: 'alias', target: 'frame', css: '--edge' }` to the settings above. Use `['edge']` for the compact variant and `var(--edge)` for its border. A grid card now follows the frame setting without a second Design control. Set `template: { frame: 0 }` on the grid placement to give it a frameless default. Only `--edge` is written on its wrapper.

An alias reads its target in the current placement. An explicit value for the alias itself takes precedence over the target. Chained aliases work in either declaration order. A missing target or a cycle stops the build, even on an unused variant. An editable width must be named directly in the variant. Specify the alias in `edit` to change just that role.

Run `wiblet check` in the site folder. Look for the component report after the editable fields. For example, when a page with the template ID `front` draws the grid twice at `/`, these lines appear once each.

```text
Alias edge uses frame
Variant art/compact uses edge
Placement grid in body uses art/compact
Observed grid on front at /
```

Below that are the files, each with whatever a change to it can reach. The files that import it come first, then those that import one of them. Here a button is used on an artwork card, and the card on the site’s pages:

```text
Files that use each file, directly or through another:
  components/artwork-card.tsx: site.tsx
  components/button.tsx: components/artwork-card.tsx, site.tsx
```

The bundler finds these from the imports, so an ordinary helper needs no declaration. An import of types alone isn’t listed, because nothing of it is in a page. A file with `import(name)`, where the path is worked out while the code runs, stands under **Can’t be followed**. Look in it yourself. This list is only in the check, never in a page, an import or the site’s digest. It appears once a component is declared. At most 200 files are listed, with 20 users each, and the check says how many it left out.

The check lists declarations from each library it encounters and marks placements it sees while drawing sample pages. The declared region, template and coded page path help locate a use. Entry samples and templates without a coded page do not supply a real route. Conditional code can hide additional uses. Review the imports before changing or removing a component. The report is site-supplied diagnostic text with a limit of 200 lines and 400 characters per line. The check flags omitted lines. It adds no visitor markup, agent operation or script loader. After an import, an owner finds the same components in the admin under **Settings → Components**, with the pages that each one is on. A site that declares none has no such entry.
