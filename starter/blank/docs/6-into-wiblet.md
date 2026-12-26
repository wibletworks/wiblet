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

- **Did you clone a site that was there?** Then it has its address already. Leave out `git remote add`, and push as its team does.
- **Commit `wiblet.json`.** The site’s ID is in it.
- **There is nothing to build,** and no build result to commit. Wiblet compiles the pages itself. It installs nothing and runs no script of yours.
- **Real files only.** Links to other files, submodules and Git LFS aren’t followed.

## Bring it in

Someone who looks after the Wiblet does this once. [How to set one up](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md) is in Wiblet’s own guide. One Wiblet has one site, so it has to be one that has none yet. After they claim it, they choose **Bring one in from Git** and give the address of your repository. Wiblet runs the same check, shows the first page, and says what is wrong if there is something. **Nothing is in until they choose Bring it in.** [What they see before that, and what it settles](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#before-you-choose-bring-it-in). Then people can sign in and change the words.

**Did that Wiblet make the folder?** Then nobody needs an address, and you can push it later or never. It shows the site from where it is, with **See its first page**. To have it look in your repository from then on, [connect it](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#connect-a-repository-later).

**A private repository** needs an SSH key: one that opens it already, or one that Wiblet makes and you add to the repository’s deploy keys. The screen has the steps.

**With commands,** in the folder of that Wiblet, run `docker compose exec wiblet wiblet connect <address>`. Each time it says what comes next, up to the command that brings the site in. If that Wiblet made the folder, begin with `wiblet pull` instead. Wherever it runs with Node, type `pnpm wiblet …` in place of `docker compose exec wiblet wiblet …`.

**Then make the collections** that your code asks for: **Settings → Collections and fields**. Nobody sees the site until someone publishes it.

## Send a change

Work on it here, run `npm run check`, commit and push. If the site comes from its folder in `projects/`, there is nothing to push: Wiblet takes the files as they are there. Then an owner chooses **Settings → Source → Look for changes**, or runs `docker compose exec wiblet wiblet pull`.

**This changes nothing yet.** It says what would be new and what would go. **Bring them in**, or the command it gives, does it.

- **What people wrote stays.** Your words never go over theirs.
- **Keep an ID, and everything under it stays,** also when you change the label or move the field on its page. A new ID is a new field: it starts with your words on the pages in your list, and empty on those that people made. What was under the old ID no longer shows.
- **A field that you take out** leaves the form. What was in it isn’t lost, and comes back with the field. The last one in `details` or in `design` can’t go: the update is refused, and the check here can’t know of that.
- **A page, or a field on one, that you add** comes with what you start it with.
- **A field of a collection doesn’t come by itself.** An owner [adds it](4-collections.md#add-a-field-later), and people fill it in.
- **A page that you add is in no menu.** Someone puts it there under **Menus** in Wiblet. What you write in `menu(…)` is only for a new site.
- **A page can’t just go, or get another ID.** Each `page(…)` and each `template(…)` is a template, and the update is refused as long as a page in Wiblet uses it. The check here can’t know of that. In Wiblet someone gives the page another template first. Or they take it off the site, and you keep its code.
- **If you take out only a `words.page(…)`, and keep its `template(…)`,** nothing is refused, and the page doesn’t go either. It stays on the site until someone takes it off there. With another ID you get a second one, without an address.
- **Another picture, or another label for it, needs another ID** in `wiblet.json`. The update refuses it under the same ID, because it would change wherever people use it. People then choose the new one where they want it. The same goes for what is in a list under `records`.
- **A field can’t become another kind,** but for `text` and `longText`. One of those can become the other under the same ID, and its words stay. From `longText` to `text` only while nobody has a line break in it. For any other kind, give the new one an ID of its own. [More that an update refuses](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#update-a-site).
- **Visitors see the change when someone publishes it.**
- **To go back,** undo the commit with `git revert`, push, and bring that in the same way. That is refused, as above, if you added a `page(…)` or a `template(…)` since and a page in Wiblet uses it. It is refused too if there is then nothing in `details` or in `design`, and the site has something there.

## Which Wiblet it is for

`package.json` names the version of the `wiblet` tools. If the Wiblet that takes the site is another one, it says so in a sentence and goes on. To work with a newer one, put its version in the address there, in both places, run `npm install`, and then the check.
