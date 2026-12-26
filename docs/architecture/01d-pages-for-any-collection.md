# 01d · Pages for any collection

Design, 25/12/2026. **Built.** The owner asked for it that day: any collection can have its own pages, also one that somebody made in the admin. Extends [01a](01a-collections.md) and [01c](01c-fields-in-code.md), which stay in force but for one sentence of 01a: more than a name can now go out, if the site’s code asks for it.

**A developer names the collection in the page’s code, with the fields where the page has them.** That is all there is to declare.

```ts
const works = collection('work', { plural: 'Works' });
export const work = works.pages('/work', html`<h1>${title}</h1><p>${works.text('client')}</p>`);
export const all = page('works', '/work', 'Work', html`<ul>${works.each(html`<li><a href="${address}">${title}</a></li>`)}</ul>`);
```

## How code names one

**By its permanent ID,** which **Collections and fields** shows beside the collection and beside each field. An owner can rename both at any time, and nothing in the code changes. `label` and `plural` are the code’s own words for it, for messages about a collection that isn’t there.

| Instead of | Because |
| --- | --- |
| The name that people see | Renaming is an ordinary thing to do in the admin. It would take the pages off the site |
| A collection that the project brings | That is one owner fewer, and [a project owns only its own](27-data.md#one-owner-for-each-definition). The person who made it couldn’t change it any more |
| Pages that somebody switches on in the admin | Wiblet would have to know what one looks like. It has no page design of its own |

It becomes `parts.collections` in the stored schema, as the other parts do: an ID, the two names, `path`, `address` and the fields. **A project that asks for none has no such key,** so its digest and its page design are what they were.

| On an installation | What happens |
| --- | --- |
| The collection isn’t there | No pages, and empty lists. `wiblet update` says so. **Collections and fields** offers to make it, with that ID and the fields that the code asks for, in one go. Then it has its pages, without another import. An import names those that are still to be made |
| It is there without one of the fields | Nothing shows in that place. `wiblet update` says which, and the collection’s own screen offers to add them all, with the IDs in the code. A field that is empty shows nothing either |
| A field is of another kind, belongs to something else or leads to another collection | `wiblet update` refuses it, with the line in the code. An ID is used once on a site, so that holds for the fields of a collection that isn’t there yet too. Should somebody make a field of another kind later, a copy refuses it. One that belongs to something else then is like one that isn’t there |
| Two entries come to one address | The update says so and goes on, because only one of them can be out |
| Somebody renamed it | Nothing. The ID is the same |
| An owner [put it away](24c-collections-and-fields.md#putting-something-away), or a field of it | Nothing new of it goes out. What is on the site stays until somebody takes it off under **Changes**, a page at a time, as for an exhibition’s fields. An entry goes whole: its name is the line that is ticked, and the copy lists the rest. `wiblet update` says that it is away |

## What goes out

**A release has the name of an entry and the fields that the code asks for, and nothing else of it.** Not one more is compared, copied or kept: a line of notes that no page shows stays in the draft, for whoever may read that. A field that only chooses or orders the entries of a list isn’t printed, so the code asks for it by itself, in `declare`. `check` finds one that the code reads and never asks for.

- **A field that only owners get never goes out,** and a collection that only owners can see has no pages and is in no list, whatever the code asks for. A name still goes out where something links to it, as before. Neither can be opened to more people later, so this can’t change under a published page. The update says so, and so does the collection’s own screen. The preview leaves them out as well, for whoever is told that a field is the owners’ own.
- **An entry needs its name.** Without it, a copy with something else of that entry is refused.
- **An entry that was only a name until now,** because an exhibition links to it, is there as a page from the first copy with the new design. Its name isn’t asked about again. Its other fields are, like any that are new.
- **What a design doesn’t ask for leaves the content with it.** The first copy with a design that shows less lists what goes, and whoever reviews that reads it. An entry without pages is a name again, for as long as something links to it. Nothing stays behind out of sight: it would be public again as soon as a later design asked for it, without anybody having read it. The same holds when an earlier design comes back, and for a stage that keeps its own design while other changes are brought to it.
- **A copy is still whole.** Whoever reviews it can read every value that it changes, or can’t open it, and on a private stage every value it has. That is as before, but there is more: someone who can’t see artists can’t approve a copy that changes a page of one. A draft-only agent cannot publish. Apply [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) to owner decisions.

Kept in a release as `content.entries`, by collection: which field is the name, and the entries. A release from before has none, and means what it did. An older release that comes back brings the entries it had.

## Addresses

**`/work/the-long-table`: the path in the code, and then the entry’s name** in small letters, digits and hyphens. A code can say `{ address: works.text('code') }` to use a field of one line instead. Letters such as ø and ł are spelt out. When most of the letters can’t be in an address, as with a name in Japanese, the entry’s ID stands there, because what is left would say nothing.

| | |
| --- | --- |
| Two entries come to one address | Both say so in the admin, on **Home** too. A copy with both is refused, and names both. So is one with an entry and a page of the site there. Nobody gets `-2` at the end of an address without having asked: the next change of a name would move it again |
| The name changes | The page moves. The copy says which address ends, and somebody ticks that, as for a page of the site. Nothing answers at the old one. Sending visitors on from old addresses is [planned for every page](12-seo.md), and this adds nothing of its own |
| The path or the field for the address changes in the code | All of them move. The update says so, and the copy lists them |
| The code stops asking for them | The pages go when somebody publishes the design and agrees to that. Everything stays in the admin |

## In the admin

An entry of such a collection is worked on like an exhibition: its page is beside its fields, follows what is typed, and can be pressed. It has **Review and publish**. The full screen preview knows its address. Lists, **Home** and **Collections and fields** say what is so from the code’s own list, and need no trial drawing: **Has pages**, or **On the site’s pages** for one that is only listed on others. Bulk import and agents write drafts as for any collection, and what they write waits to be published.

The site’s code gets `site.collections` and, on such a page, `entry`. A preview and a release make both in one place, [`entry-pages.ts`](../../apps/admin/src/entry-pages.ts), so they can’t differ.

**An owner makes what the code asks for, and nothing makes itself.** Bringing in a project is a developer’s act, and who can use a collection is for its owner to choose. So the admin says what is missing, and one press makes it. The IDs come from the code, because it finds everything by them. The names come from there too, and can be changed before and after. Whoever could see less than that couldn’t see the page either, so all of these fields are for everyone who can see the collection. A link waits until what it goes to is there. An ID that something else on the site has is refused with a reason, and has to change in the code. So that this stays rare, a name that somebody gives never gets an ID that the code means for something else.

## Limits

- **A menu item can’t lead to such an entry** by choosing it. An address does.
- **One entry can’t be taken off the site** by itself, as an exhibition can’t.
- **The site’s own collection stays with `records`.** Its pages are listed in the site’s code as before.
- **Only one page for each entry,** and no pages that go through a long list ten at a time.

[`page-code-collections.test.ts`](../../apps/server/test/page-code-collections.test.ts) has the rules for the code, [`entry-pages-site.test.ts`](../../apps/server/test/entry-pages-site.test.ts) publishes, renames, corrects and brings back on an installation, [`entry-pages-change.test.ts`](../../apps/server/test/entry-pages-change.test.ts) changes what the code asks for, and [`entry-pages.test.ts`](../../apps/admin/test/entry-pages.test.ts) has what the admin says.
