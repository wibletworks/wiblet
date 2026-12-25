# My site

A website made with [Wiblet](https://github.com/wibletworks/wiblet). You write the pages, and people edit their words in Wiblet.

You need [Node](https://nodejs.org) 22.15 or newer.

```sh
npm install
npm run dev     # see the site. It follows each time you save
npm run check   # what is wrong, with its line and how to mend it
```

Open the address that `npm run dev` prints, as it is. The first time, either command also gives the site a name and an ID, from this folder’s name. They are in `wiblet.json`, and `package.json` takes the same ID. Change them there until the site is in a Wiblet. After that **the ID is for good.**

| Path | What it is |
| --- | --- |
| `template/pages/home.tsx` | The front page. Begin here |
| `template/layout.tsx`, `site.css` | What is round every page |
| `template/site.tsx` | The list of pages |
| `wiblet.json` | The site’s name and ID |

**[AGENTS.md](AGENTS.md) is the guide**, for you and for a coding agent: how to add a page, a field, a picture and a collection.

## Bring it into Wiblet

Commit `wiblet.json` and push to a Git repository of your own. In a new Wiblet, choose to import a site from Git and give the repository’s address. Without that screen, clone it into Wiblet’s `projects` folder and run `wiblet import projects/<folder>` there.

Nothing is built first, and no build result is committed. When you push more, the update in Wiblet says what would change, and waits for a yes. It never writes over what people wrote.

## Licence

This starting point is under the [MIT licence](LICENSE), so the site you make from it is yours.
