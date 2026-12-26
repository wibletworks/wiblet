# 24c · The screens for collections and fields

**Target for agent access.** Under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) the same operations include discovering requested fields on empty collections, inspecting the diff and directly confirming supported additions whenever an owner can. Offer request and status for narrower grants. Bind the exact fields, collection, source and current schema revision to an idempotent operation. Reject stale revisions and revoked authority before writing. Return a receipt and refresh the schema. Never require an owner to repeat the agent’s confirmation in the admin.

Design, 25/12/2026. Asked for by the owner that day: the one long screen for this was hard to use. **Built.** Extends [24 · Admin and preview editing](24-admin.md). What a collection is, and what the server keeps and refuses, stays in [01a](01a-collections.md).

**A short list, then one screen for each collection.** Before, every field of every collection was in one long column, with a button for each action beside each of them, and the words for access, IDs and rules in between.

## What someone comes to do

| To | They |
| --- | --- |
| See what the site has, and what visitors get of it | Open **Collections and fields**. One line a collection: how many fields and entries, and **Has pages**, **In exhibitions** or **Not on the site** |
| See what is kept about each artist | Open that line. Its fields are at the left, in order, each with what it holds and whether the site shows it |
| Know more about one field | Press it. Beside the list: what it holds, what visitors see of it, who gets it, how many entries have it filled in, its ID |
| Add a field | **Add a field**, at the top right |
| Give it another name, or other help | **Change its name or help**, beside the field or behind its three dots |
| Put it higher or lower | **Move up** and **Move down**, in the same two places. It shows at once |
| Be rid of a field or a collection | **Put away**, beside it or behind its three dots. A window first says what it holds and where visitors still have it |
| Have it again | **Bring back**, in the list **Put away** below the others |
| Keep something new | **New collection**, on the list. It opens on its own screen, ready for its fields |
| Know which template draws its pages | Read **Template** and **Address**, under **What visitors see** |
| Find out why visitors don’t see any | Read **What visitors see**. If nothing links to them, **Link to them from exhibitions** opens the form for that field, filled in |

Nothing on the list or beside it moves when a field is opened, on a computer. On a phone its details come from below, over the list.

## Decisions

- **This is where a collection’s settings are.** The list of its entries is a screen of its own, under **Content**, and is never repeated here. Each leads to the other: **Open exhibitions** here, and the address `#/structure/<collection>` from there.
- **Two groups in the site’s own collection.** What came with its project can only be changed there, so it stands apart, without buttons that would refuse.
- **A kind is chosen by what it is for.** Five choices with a line each, in place of a list of names. A link then asks what it links to.
- **What can’t be undone is said before it is done,** beside the choice it is about: what a field holds and who gets it can’t be changed later. What can be changed later is said too.
- **Access is a sentence about people:** everyone who can see an exhibition, everyone who can create exhibitions, or only owners.
- **Whether visitors see something comes from the page design itself.** [`on-site.ts`](../../apps/admin/README.md#whether-an-entry-has-a-page) draws the pages and looks. Nobody writes it down, so it can’t go out of date. While it can’t be told, nothing is claimed. Of an artist, only the name and what the site’s code asks for can go to the site at all, so of its fields that is known at once.
- **The order is the owner’s for the fields they added.** The project’s fields come first, in the project’s order, and the field that names an entry comes before the rest. The order is the same in the form, for everyone.

## Putting something away

Decided by the owner on 25/12/2026, and built. It is what people mean by removing, and nothing is lost.

**It hides a field or a collection from everyone, and keeps everything in it.** Only owners still see that it is there, in a list of its own. Bringing it back needs no copy of anything, because nothing went.

| Where | What happens |
| --- | --- |
| Forms, lists, choices and the preview | It is gone within a few seconds, for everyone. What someone had typed in an open form is still saved |
| The site | Nothing, until someone publishes. The window says for each stage how many pages still have it, and waits for that answer. A stage that can’t be read says so |
| **Changes** | Each page that still has it is listed, as **Put away** by whoever did that. It can go out or stay, page by page, like any other change. It can’t be sent again |
| A copy that waits for approval | Goes out as it was reviewed. What it still shows is offered in **Changes** afterwards |
| An earlier release that is brought back | Comes back whole, with it. **Changes** offers to take it off again |
| Bringing one stage to another | Carries what the first stage has, as reviewed there |
| A collection that [has pages](01d-pages-for-any-collection.md) | Each of its pages is one line under **Changes**, and goes whole. Who links to one shows its name until that is taken off too |
| A collection that others link to | The fields that link to it go along, and the window names them. They come back with it |
| Agents | They can’t read or write it any more. One let in to a single exhibition, and one let in to the whole site, are the same in this |
| A file of content | New entries for it are refused, with the reason. Entries that came before are recognised, as always |
| An update of the project | Changes nothing about it. It never clashes with a name that is away |
| Two owners at once | The second is told that it changed meanwhile, or that it is put away already |

- **Not for what came with the site’s project.** Its templates are written for those fields, so they can only be taken out there. The same goes for a collection that a field of the project links to, and for the field that says what an entry is called. The screen says why, in place of a button.
- **It counts as empty in every copy made from now on,** rather than as a field that isn’t there. So publishing has one rule for it, whoever put it away counts as having worked on it where someone else has to approve, and no page is left with something that nobody can see or change.
- **It is out of the screens, not a secret.** Whoever could read a value before can still get it in the draft that the server sends, because an open form has to be able to save. What nobody may read belongs in a field for owners only.
- **Its name is free at once.** If something else has taken it, bringing back asks for another.
- **There is no removing for good.** Older releases name these entries, and could then no longer be brought back whole.

## What isn’t here yet, and what it would take

Each of these changes what is kept, so each is the owner’s decision and none is built. **Putting away** was the first of them.

| Limit | What it would take | What could be lost |
| --- | --- | --- |
| **What a field holds can’t change** | One line and longer text can take each other’s place without a loss, and a newer project may already do that. Anything else needs a new field, a trial run that lists each value that doesn’t fit, and then [putting the old one away](#putting-something-away). Small for text, large for the rest | A value that doesn’t fit, such as “spring” in a date |
| **Who can use a collection, or gets a field, can’t change** | Opening it to more people is adding rights to every entry there is. Closing it has to end access people already have, also while they have unsaved words, and approvals already given by someone who then can’t see it have to be looked at again. Medium | No content. People can lose sight of words they were writing |

**[Pages for any collection](01d-pages-for-any-collection.md)** came on 25/12/2026. The site’s code gives them, so **New collection** says that a developer can. **What visitors see**, **Template** and **Address** say it once they are there, and each field says whether the code asks for it. What the code asks for and the site hasn’t has a list of its own, **The site’s code asks for**, with one button that [makes all of it](01d-pages-for-any-collection.md#in-the-admin). An owner can add a picture field to a collection made here since then too. The site’s own collection gets one only with its project, because its page design has no other way to show it.
