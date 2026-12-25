# 1 · Start

You need [Node](https://nodejs.org) 22.15 or newer, and [Git](https://git-scm.com). `node --version` says which one you have.

## Make it yours

The folder’s name becomes the site’s name and ID, so choose it with care: `lighthouse` becomes “Lighthouse”.

```sh
git clone https://github.com/wibletworks/wiblet-site lighthouse
cd lighthouse
rm -rf .git && git init -b main    # a history of your own
npm install
npm run name -- "Lighthouse & Sons"
```

Without the last line, the first preview or check takes the name from the folder. Either way it is in `wiblet.json`, with the ID. You can change both there until the site is in a Wiblet. After that **the ID is for good.**

Put your own heading in `README.md`. `LICENSE` is for this starting point, and its notice has to stay with it. For a licence of your own, call that file `LICENSE.starter`, write yours in `LICENSE`, and lead the link in `README.md` to the first.

## See it

```sh
npm run dev
```

It keeps running and prints an address. **Open that address as it is,** and not with `localhost`. The page follows each time you save a file.

The bar at the foot of the page shows the same page in three ways: as visitors get it, as an editor has it, with a mark round each field, and before anything is written. It stays that way until you choose another. For a program that reads a page, put `?as=visitors`, `?as=editor` or `?as=empty` after its address.

## Change something

Put this in `template/pages/home.tsx`, and save:

```tsx
// template/pages/home.tsx
import { longText, text } from 'wiblet';

export function Home() {
  const heading = text('heading', 'A light on the point since 1871');
  const intro = longText('intro', 'Climb the ninety steps, and see three islands on a clear day.');
  return <>
    <h1>{heading}</h1>
    {intro.filled && <p>{intro}</p>}
    <p><a href="mailto:keeper@example.com">Write to the keeper</a></p>
  </>;
}
```

`heading` and `intro` are fields: people can change them in Wiblet. “Write to the keeper” isn’t one, so only you can.

## Check it

```sh
npm run check
```

It draws every page in many ways: as it is, with every field empty, with long words, with each option. Then it says what is wrong, with the file, the line and how to mend it. Under **Worth a look** it lists what stops nothing and is probably a mistake. It also looks at your types. **Run it after each change.**

If something under **Worth a look** is as it should be, begin a comment on the line above it with `on purpose`. Between elements that is `{/* on purpose */}`.

## What is where

| Path | What it is |
| --- | --- |
| `template/site.tsx` | The list of pages. Wiblet starts there |
| `template/layout.tsx`, `template/site.css` | What is round every page, and the styles |
| `template/pages/` | A component for each page |
| `wiblet.json` | The site’s name and ID, and [the pictures that it brings](2-pages.md#pictures) |
| `AGENTS.md` | The rules in short, for a coding agent |
| `package.json`, `tsconfig.json` | For the tools and your editor. No page uses them |

Your editor completes everything from `'wiblet'` after `npm install`.

Next: [Pages](2-pages.md).
