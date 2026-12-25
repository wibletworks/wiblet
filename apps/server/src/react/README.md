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
