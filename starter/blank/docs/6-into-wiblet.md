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

Someone who looks after the Wiblet does this once. [How to set one up](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md) is in Wiblet’s own guide. One Wiblet has one site, so it has to be one that has none yet. After they claim it, they choose **Bring one in from Git** and give the address of your repository. Wiblet runs the same check, shows the first page, and says what is wrong if there is something. Then people can sign in and change the words.

**A private repository** needs an SSH key: one that opens it already, or one that Wiblet makes and you add to the repository’s deploy keys. The screen has the steps.

**With commands,** in the folder of that Wiblet, run `docker compose exec wiblet wiblet connect <address>`. Each time it says what comes next, up to the command that brings the site in.

**Then make the collections** that your code asks for: **Settings → Collections and fields**. Nobody sees the site until someone publishes it.

## Send a change

Work on it here, run `npm run check`, commit and push. Then an owner chooses **Settings → Source → Look for changes**, or runs `docker compose exec wiblet wiblet pull`.

**This changes nothing yet.** It says what would be new and what would go. **Bring them in**, or the command it gives, does it.

- **What people wrote stays.** Your words never go over theirs.
- **Keep an ID, and everything under it stays,** also when you change the label or move the field. A new ID is a new field: it starts with your words on the pages in your list, and empty on those that people made. What was under the old ID no longer shows.
- **A field that you take out** leaves the form. What was in it isn’t lost, and comes back with the field.
- **A page or a field that you add** comes with what you start it with.
- **Visitors see the change when someone publishes it.**
- **To go back,** undo the commit with `git revert`, push, and bring that in the same way.

## Which Wiblet it is for

`package.json` names the version of the `wiblet` tools. If the Wiblet that takes the site is another one, it says so in a sentence and goes on. To work with a newer one, put its version in the address there, run `npm install`, and then the check.
