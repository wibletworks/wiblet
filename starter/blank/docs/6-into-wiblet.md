# 6 · Into Wiblet

## Push it

The site is one Git repository, on GitHub or anywhere else, private or public.

```sh
npm run check
git add -A
git commit -m "The lighthouse’s site"
git remote add origin <the address of your repository>
git push -u origin main
```

- **Commit `wiblet.json`.** The site’s ID is in it.
- **There is nothing to build,** and no build result to commit. Wiblet compiles the pages itself. It installs nothing and runs no script of yours.
- **Real files only.** Links to other files, submodules and Git LFS aren’t followed.

## Bring it in

Someone who looks after the Wiblet does this once. [How to set one up](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md) is in Wiblet’s own guide. One Wiblet has one site, so it has to be one that has none yet, and that someone has claimed already. In the folder of that Wiblet:

```sh
git clone <the address of your repository> projects/lighthouse
docker compose exec wiblet wiblet import projects/lighthouse
```

It runs the same check, and says what is wrong if there is something. Then people can sign in and change the words.

**A private repository** needs nothing more. The computer that you clone on has to be let in by GitHub, with an SSH key or however you do it for your other repositories. Wiblet only sees the folder.

**Then make the collections** that your code asks for: **Settings → Collections and fields**. Nobody sees the site until someone publishes it.

## Send a change

Work on it here, run `npm run check`, commit and push. Then, in the folder of that Wiblet:

```sh
git -C projects/lighthouse pull
docker compose exec wiblet wiblet update projects/lighthouse
```

**This changes nothing yet.** It says what would be new and what would go, and gives the command that does it.

- **What people wrote stays.** Your words never go over theirs.
- **Keep an ID, and everything under it stays,** also when you change the label or move the field on its page. A new ID is a new field: it starts with your words on the pages in your list, and empty on those that people made. What was under the old ID no longer shows.
- **A field that you take out** leaves the form. What was in it isn’t lost, and comes back with the field. The last one in `details` or in `design` can’t go: the update is refused, and the check here can’t know of that.
- **A page or a field that you add** comes with what you start it with.
- **A page that you add is in no menu.** Someone puts it there under **Menus** in Wiblet. What you write in `menu(…)` is only for a new site.
- **A page can’t just go, or get another ID.** Each `page(…)` and each `template(…)` is a template, and the update is refused as long as a page in Wiblet uses it. The check here can’t know of that. In Wiblet someone gives the page another template first. Or they take it off the site, and you keep its code.
- **If you take out only a `words.page(…)`, and keep its `template(…)`,** nothing is refused, and the page doesn’t go either. It stays on the site until someone takes it off there. With another ID you get a second one, without an address.
- **Another picture, or another label for it, needs another ID** in `wiblet.json`. The update refuses it under the same ID, because it would change wherever people use it. People then choose the new one where they want it. The same goes for what is in a list under `records`.
- **A field can’t become another kind,** but for `text` and `longText`. One of those can become the other under the same ID, and its words stay. From `longText` to `text` only while nobody has a line break in it. For any other kind, give the new one an ID of its own. [More that an update refuses](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#update-a-site).
- **Visitors see the change when someone publishes it.**
- **To go back,** update from an earlier commit. That is refused, as above, if you added a `page(…)` or a `template(…)` since and a page in Wiblet uses it. It is refused too if that commit has nothing in `details` or in `design` yet, and the site has.

## Which Wiblet it is for

`package.json` names the version of the `wiblet` tools. If the Wiblet that takes the site is another one, it says so in a sentence and goes on. To work with a newer one, put its version in the address there, in both places, run `npm install`, and then the check.
