# Change a site that is in use

For a developer, or an agent, who changes a site that people already write in. This adds a field to every exhibition, from the code to what visitors see. The other changes at the end go the same way, and [`guides.test.ts`](../apps/server/test/guides.test.ts) does the edits of steps 3 to 5 with what is written here. [Update a site](setup.md#update-a-site) says what each kind of change keeps, and what every refusal means.

It writes commands as `wiblet …`. [What to type](reference/commands.md#how-to-type-them) depends on whether the site runs with Docker or with Node. Use the one it runs with, because the two know nothing of each other.

**Does Wiblet get the site from a Git repository?** Then clone it into `projects/` here, so that `check` and `preview` find it, and work in that clone. Where this page says `wiblet update projects/my-site`, commit and push, then run `wiblet pull`, or choose **Settings → Source → Look for changes**. `wiblet connect` without anything after it says which repository that is. In step 1, `pull` has to answer `… is here already, as it is from …`.

**Does the site’s template end in `.tsx`?** Then it is in React: read [its way](#in-a-site-written-in-react) first, which is shorter in steps 3 to 5.

## Add a field

1. **Check that this folder is the site.** Change nothing in it yet, and run:

   ```sh
   wiblet update projects/my-site
   ```

   It has to answer `… is here already, from these same files.` It may add that Wiblet looks for changes in this folder from now on, so name the site’s own folder there and never a copy of it. If it lists changes instead, the site was made from another version of the folder. Find that one first, or read the list with the person whose site it is. `There is no site here yet` means that this isn’t the installation with their site.

2. **Keep what you have,** in a Git repository of the folder’s own. Wiblet keeps no earlier version of it. If Wiblet made the folder, or you cloned it, it has one already: leave out `git init &&`, or keep it if you aren’t sure, because it does no harm there. If Git then says `nothing to commit`, all of it is kept already.

   ```sh
   cd projects/my-site && git init && git add -A && git commit -m "As it is on the site"
   ```

3. **Add the field** to `"fields"` in `wiblet.json`, where it should be in the form. [Its keys and types](reference/project-files.md#fields):

   ```json
   { "id": "price", "label": "Price", "type": "text", "help": "What a visitor pays, such as £6, or free." }
   ```

   Choose the `id` with care: what people write is kept under it for good. The label can change at any time.

4. **Give it to every fixture,** in `fixtures.json`. Use `null` where it is empty, and leave one empty to see that on the page too.

5. **Draw it.** In the gallery’s template that goes straight after the room’s `</p>`, inside the same text:

   ```ts
   <p class="price"${m.at('price', id, 'price')}>${m.value(body, 'price', 'No price yet')}</p>
   ```

   `m.at` lets an editor choose it on the page. `m.value` writes it safely. The words for an empty one are only for the editor.

   Words that belong to the field but aren’t in it, such as “Entry: ”, are yours. Write them only if there is a value: `${body.price ? 'Entry: ' : ''}`.

6. **Check it, and look at it:**

   ```sh
   wiblet check projects/my-site
   wiblet preview projects/my-site
   ```

   `No page shows Price` means that step 5 is missing.

7. **See what it would do,** and show that to whoever looks after the site. This changes nothing:

   ```sh
   wiblet update projects/my-site
   ```

   ```text
   Fields
     New: Price, one line of text. It is empty in 1 exhibition.
   Pages
     Different, with the same content: /exhibitions/<Paper weather>.
   ```

8. **Do it,** when they agree, with the line that it ends with. Then commit in the folder.

Now everyone who can change exhibitions has **Price** in the form, within a few seconds and without a reload. Visitors have nothing new yet.

9. **Someone fills it in and publishes,** as [the user guide](user-guide.md#send-a-change-for-approval) says. Under **Changes** the new page design stands beside the prices, and one copy can have both. [From your code to the test site](#from-your-code-to-the-test-site) has every screen on the way. Older exhibitions show no price until someone writes one.

## In a site written in React

A template that ends in `.tsx` is in React. There a field is written in the page’s own code, so steps 3 to 5 are one. Ask for it at the top of the page’s component, beside the others:

```tsx
const price = text('price', undefined, { label: 'Price', help: 'What a visitor pays, such as £6, or free.' });
```

Then print it where it belongs, only when there is something in it:

```tsx
{price.filled && <p>Entry: {price}</p>}
```

All other steps are the same, also for [a site with a repository of its own](site-project.md): there the developer runs `npm run check` and pushes, and whoever looks after the Wiblet [pulls and updates](../starter/blank/docs/6-into-wiblet.md#send-a-change). If you forget to print it, `check` says `price is asked for, and nothing is drawn or decided with it`. The field is on the pages that are made with that component. [Every kind of field](../starter/blank/docs/3-fields.md).

**A field of a collection needs one step more.** After the update an owner adds it, under **Collections and fields**. Until then nobody has it in the form. [All the steps](../starter/blank/docs/4-collections.md#add-a-field-later).

**Only entries that come with the project** have their fields in `wiblet.json`, as in the starter with workshops. For those, do steps 3 and 4 as they are, and print the field [with `entry`](react-pages.md#3-entries-with-fields-in-wibletjson).

## From your code to the test site

The same way in the browser, for an owner. It takes one line on the front page from the code to a visitor, and says at each step who can see it. Try it first on a new site that holds nothing yet. One Wiblet has one site, so this needs one that has none: choose **Start a new site** [the first time you open Wiblet](setup.md), and it makes the folder in `projects/`. [`source-to-test.check.ts`](../apps/server/browser/source-to-test.check.ts) goes this way on a real server, for a site in a folder with one test site and an owner who publishes alone.

You need two things first. The card in step 4 says if one of them is missing, but not whether the test site runs.

- **Publishing.** `wiblet publishing` turns it on, once. With Node, also keep `pnpm wiblet site` running in another terminal. With Docker the test site runs already.
- **A first release** on the test site. Choose **Changes**, tick what should go out, and publish. If **Use the new page design** is there, tick it too.

The example has no **Look for changes**, because it is part of Wiblet. Use a site of your own. A site from a folder that isn’t directly in `projects/`, or that came in before Wiblet kept its folder, has none either. [What to do then](setup.md#connect-a-repository-later).

1. **Change the code.** In `template/pages/home.tsx`, put a line under the heading:

   ```tsx
   <h1>{heading}</h1>
   <p>Open at low tide</p>
   ```

   Run `wiblet check` and `wiblet preview` on the folder, as in [step 6](#add-a-field). With Docker, the preview is `PROJECT=projects/<its folder> docker compose up preview`. If the site comes from a repository, commit and push. *Nobody has it in Wiblet yet.*

2. **Look for changes.** Open **Settings → Source** and choose **Look for changes**. Under **Changes there** it lists what would change. Here that is `Different, with the same content`, with the front page’s address. *Nothing has changed on the site.*

3. **Bring them in.** Wiblet may ask for your password first. What people wrote stays. *Everyone who writes on the site has it now, in the drafts. Visitors don’t.*

4. **Look at the pages.** That is under **On its way to visitors**, on the same screen. It opens the front page in a new tab, with your line and what people wrote. **Edit**, in the corner, changes words right there. Close the tab to go on.

5. **Review and publish.** On **Source**, the same card says **The newest page design isn’t on Test site yet**, and leads on. Tick **Use the new page design**. It is never ticked for you, because it can change every page. What you changed yourself in the drafts is ticked already: take the tick off what should stay behind. Then choose **Publish**. To see whole pages first, choose **Look at the copy before publishing** instead: that makes a fixed copy, and on its screen you choose **Approve**, then **Publish**. *Visitors to the test site have it once it says* **Published and checked**.

6. **See it as they do.** **Source** now says **Test site has everything**, and **Open Test site** is beside it. If other changes still wait in the drafts, it says **Test site has the newest page design** instead.

| The card says | Do |
| --- | --- |
| **You can’t publish from here yet** | Look at **General**. If publishing isn’t on, whoever runs this Wiblet runs `wiblet publishing`. If it is, they give you a part in it |
| **Can’t tell what is published** | Nothing. It tries again by itself |
| **Others send changes to Test site** | You can’t prepare a release there. Ask whoever runs this Wiblet |
| **Nothing is on Test site yet** | Publish the first release. If the card says to tick **Use the new page design**, do: without it, your newest code stays behind |
| **Can’t compare the drafts with Test site** | Nothing. It tries again by itself. What you brought in is safe |
| **You can’t compare the drafts with Test site any more** | What you may do there has changed. Ask whoever runs this Wiblet |
| **Test site has the newest page design** | Your code is out. Words that people changed aren’t yet |

With [several stages](user-guide.md#several-stages) the card is about the one you chose last in this tab, or Test site if you chose none and may prepare a release there. `wiblet stages` turns publishing on there, and with Node you keep `pnpm wiblet site all` running. With Docker, [tell it once that there are three](setup.md#three-stages). If another stage comes next, step 6 has **Releases** in place of **Open Test site**: it shows how the next stage stands, and opens each.

If someone else has to approve, the button is **Review changes**. Tick the new page design there, and choose **Send**. Then [they approve and publish it](user-guide.md#approve-and-publish).

If the new look is wrong, open **Releases**, and with several stages the stage’s own **Releases**. The newest release is at the top. Take the first one down that says **It has another page design**. Under its three dots, choose [**Use only the page design**](user-guide.md#go-back-to-an-earlier-release) of that release. Then the copy it makes is approved and published like any other. Then put the code right, and go from step 1 again.

## Other changes

| To | Do | Mind |
| --- | --- | --- |
| Change a label, a help text or the order of the form | Edit `wiblet.json`, or the field where the page’s code has it | Keep each ID |
| Change how a page looks | Edit the template | It goes out as **the new page design**, on every page at once |
| Change words that are written in the code | Edit the template | The same |
| Change words in a field | Leave the code alone. Someone changes them in Wiblet | What the project starts a field with is used once. Editing it there does nothing to a site in use |
| Let people edit words that are in the code now | [Put them in a field](editable-pages.md) | The words that are there become its first value |
| Add a page that people edit | [Give it an ID, an address and a template](editable-pages.md) | It is in no menu. Someone puts it in one under **Menus**, and publishes both |
| Take a field away | Take it out of the template, and out of `wiblet.json` and every fixture if it is there | What people wrote stays in their drafts, and comes back with the field |
| Replace a picture of the project | Add it with a new `id` | The file under an `id` that is in use can’t change. People then choose the new one wherever the old one is |
| Go back | `git checkout` the earlier files, then `update` with them | The site’s content stays as it is. Visitors have the earlier look once someone publishes it. To take back a look without `update`, choose [**Use only the page design**](user-guide.md#go-back-to-an-earlier-release) of an earlier release |

A field that only this site’s owner needs, and that no page has to show in a special place, needs no developer. [They add it themselves](user-guide.md#add-a-collection-or-a-field).
