# 1 · Start

You begin in one of three ways. **Do what is under yours, and leave out the rest.**

| | You have |
| --- | --- |
| [Wiblet made the folder](#if-wiblet-made-the-folder) | A site with a name and an ID, in `projects/` of a Wiblet on this computer |
| [You clone the empty project](#if-you-clone-the-empty-project) | A folder anywhere, which has neither yet |
| [You clone a site that is there](#if-you-clone-a-site-that-is-there) | Someone’s site with a name and an ID, such as a colleague’s |

**Not yet, on 26 December 2026:** the empty project’s own repository isn’t public, and `npm install` needs a release of Wiblet’s developer tools that isn’t published. Until both are, use a Wiblet on your computer. [Set one up](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#start-it-with-docker) if there is none. Then [start a new site there](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#choose-your-site), or clone the site that you have into its `projects/`. Its commands are in the table below.

## If Wiblet made the folder

Someone chose **Start a new site** there, or ran `wiblet new`. **Don’t name it, and don’t run `git init`.** The name and the ID are in `wiblet.json`, and the folder is a Git repository with one commit. You need [Git](https://git-scm.com) to commit what you change.

There is nothing to install. These guides say `npm run dev` and `npm run check`. Type this instead, in the folder of that Wiblet, two above your site’s, with your folder’s name in place of `lighthouse`:

| Instead of | With Docker | With Node |
| --- | --- | --- |
| `npm run dev` | `PROJECT=projects/lighthouse docker compose up preview` | `pnpm wiblet preview projects/lighthouse` |
| `npm run check` | `docker compose run --rm --no-deps preview wiblet check projects/lighthouse` | `pnpm wiblet check projects/lighthouse` |

That check doesn’t look at your types. A developer who wants that, and an editor that completes what they write, can run `npm install` in the site’s own folder, with [Node](https://nodejs.org) 22.15 or newer. Then `npm run dev` and `npm run check` work there too. A coding agent does that only when it is asked to. If it stops with `404`, [this is why](5-errors.md#it-doesnt-start).

Go on with [Its name and its licence](#its-name-and-its-licence).

## If you clone the empty project

You need [Node](https://nodejs.org) 22.15 or newer, and [Git](https://git-scm.com) 2.28 or newer. `node --version` and `git --version` say which ones you have. The folder’s name becomes the site’s name and ID, so choose it with care: `lighthouse` becomes “Lighthouse”.

```sh
git clone https://github.com/wibletworks/wiblet-site lighthouse
cd lighthouse
rm -rf .git && git init -b main    # a history of your own
npm install
npm run name -- "Lighthouse & Sons"
```

Without the last line, the first preview or check takes the name from the folder. Either way it is in `wiblet.json`, with the ID.

## If you clone a site that is there

It has a history, a name and an ID. **Keep its `.git`, and don’t name it.** If you trust whoever wrote it, run `npm install` in it, with [Node](https://nodejs.org) 22.15 or newer. A coding agent asks first. Then go on with [See it](#see-it).

## Its name and its licence

You can change the name and the ID in `wiblet.json` until the site is in a Wiblet. After that **the ID is for good.**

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
