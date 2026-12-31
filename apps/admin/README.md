# Wiblet’s admin

Where people and agents edit a [Wiblet](https://wibletworks.com) website. You don’t install this by itself. `npm create wiblet` makes a website that has it, and `npm run dev` in that website’s folder starts the two together, for that computer only.

It’s a program of its own, under AGPL-3.0-only. The website only talks to it over HTTP, and nothing of it ends up in a live website. `source` has the code that this was made from.

On a server, the admin runs from [Wiblet’s own repository](https://github.com/wibletworks/wiblet), and not from this package. [The admin on a server](https://wibletworks.com/guides/on-a-server) says how.
