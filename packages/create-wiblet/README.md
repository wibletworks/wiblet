# create-wiblet

Starts a website on Wiblet, with a page, a blog, a form and a plugin to build from.

```sh
npm create wiblet
```

It asks three things: which folder, what the website is called, and where its admin is if your company has one on a server already. To say them yourself:

```sh
npm create wiblet my-website -- --name "My website" --admin https://admin.example.com
```

Then:

```sh
cd my-website
npm install
npm run dev
```

You need Node 24 or newer. The website’s own `README.md` says what’s in it, and [Getting started](https://wibletworks.com/guides/getting-started) goes from there to a live website.

**This is an alpha,** so a new version can change how something works.

What it makes is yours. The files that you start from are under the MIT licence. Wiblet’s admin, which `npm install` puts on your computer and not in your website, is under AGPL-3.0-only.
