# My website

A website built with Wiblet. You need Node 24 or newer.

```sh
npm install
npm run dev
```

The website opens at `http://localhost:4800` and shows each change as you make it. Its admin, for the content, is at `http://localhost:4700`. Both are only on this computer: code goes up when you push it, and content only comes down.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the website and its admin on this computer |
| `npm run check` | Finds mistakes in the code |
| `npm run build` | Checks it, then makes the live website in `dist` |
| `npm start` | Builds it and runs that build, the way a server would |
| `npx wiblet connect https://admin.example.com` | Says which Wiblet it belongs to, and copies what’s live to this computer |
| `npx wiblet pull` | Copies what’s live again |
| `npx wiblet media add photo.jpg --alt "What it shows"` | Puts a picture in Wiblet’s media library, and names it in `src/media.ts` |

`src/site.tsx` lists the pages, and each page is a file in `src/pages`. The whole guide is in `node_modules/wiblet/docs/building-a-website.md`, with the others beside it.

`wiblet.tgz` and `wiblet-admin.tgz` are this website’s own copy of Wiblet and its admin. Commit them with the code.
