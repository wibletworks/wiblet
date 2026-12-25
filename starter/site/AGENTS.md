# Working on this site

This folder is one website for Wiblet. The instructions in the folders above are for people who change Wiblet itself: **they don’t apply here, and nothing outside this folder is yours to change.**

The guide is `docs/react-pages.md`, two folders up. In short:

- Pages are React components in TypeScript, drawn to HTML once. There is no script for visitors: no `useState`, no `onClick`, no `'use client'`. There are no packages from npm. A site has `<a href>` for links, and pages are listed in `template/site.tsx`.
- Words that people should edit are fields, written where the page shows them: `{text('lead', 'What it says at first.')}`. Import `text`, `longText`, `date`, `picture`, `option`, `menu`, `details` and `design` from `'wiblet'`.
- **Ask for a field at the top of a component, like a hook,** then use it in any condition. `lead.filled` says whether to draw what is round it, and `lead.value` is what is in it. `lead` itself is an object, so `lead && …` is always true.
- Print the field itself, `{lead}`, so that people can press it on the page. `` `${lead}` `` is only for attributes and `<title>`.
- The fields of an entry are in `wiblet.json`: `entry.date('day')`.
- **IDs are for good** once the site is in use. Change a label, never an ID. What a field starts with doesn’t reach a site that is in use, as those words belong to its editors.
- Styles are in `template/site.css`. Pictures and fonts are files of this folder, and imported.

After each change run this from Wiblet’s folder, and mend all it says, also under “Worth a look”:

```sh
pnpm wiblet check projects/<this folder>
```

Run the ordinary check only. Never add the trusted local TypeScript option: its compiler can read outside this folder, and that choice belongs to the local developer.

Never run `wiblet import` or `wiblet update` unless you were asked to. They change a site that people use.
