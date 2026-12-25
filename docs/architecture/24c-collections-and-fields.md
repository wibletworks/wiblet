# 24c · The screens for collections and fields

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
| Keep something new | **New collection**, on the list. It opens on its own screen, ready for its fields |
| Know which template draws its pages | Read **Template** and **Address**, under **What visitors see** |
| Find out why visitors don’t see any | Read **What visitors see**. If nothing links to them, **Link to them from exhibitions** opens the form for that field, filled in |

Nothing on the list or beside it moves when a field is opened, on a computer. On a phone its details come from below, over the list.

## Decisions

- **This is where a collection’s settings are.** The list of its entries is a screen of its own, under **Content**, and is never repeated here. Each leads to the other: **Open exhibitions** here, and the address `#/structure/<collection>` from there.
- **Two groups in the site’s own collection.** What came with its project can only be changed there, so it stands apart, without buttons that would refuse.
- **A kind is chosen by what it is for.** Four choices with a line each, in place of a list of names. A link then asks what it links to.
- **What can’t be undone is said before it is done,** beside the choice it is about: a field and a collection can’t be removed yet, and what a field holds and who gets it can’t be changed later. What can be changed later is said too.
- **Access is a sentence about people:** everyone who can see an exhibition, everyone who can create exhibitions, or only owners.
- **Whether visitors see something comes from the page design itself.** [`on-site.ts`](../../apps/admin/README.md#whether-an-entry-has-a-page) draws the pages and looks. Nobody writes it down, so it can’t go out of date. While it can’t be told, nothing is claimed. Only the name of an artist can go to the site at all, so of its other fields that is known at once.
- **The order is the owner’s for the fields they added.** The project’s fields come first, in the project’s order, and the field that names an entry comes before the rest. The order is the same in the form, for everyone.

## What isn’t here yet, and what it would take

Each of these changes what is kept, so each is the owner’s decision and none is built.

| Limit | What it would take | What could be lost |
| --- | --- | --- |
| **A field can’t be removed** | **Put it away** first. A field that a newer project no longer has is [already treated so](../../internal/persistence/README.md#a-newer-version-of-the-project): it leaves the form, every value stays, and it can come back. The same for a field an owner added needs a change of its own, a list of what was put away, and a word on the page design that shows it. Small to medium | Nothing, if put away. Removing it for good loses its values in every entry and its history |
| **A collection can’t be removed** | Put it away too, only once no field links to it, or together with those fields. Its entries can be part of releases that may be brought back, so they have to stay. Medium | Nothing, if put away. For good: every entry, and older releases that name them could no longer be brought back whole |
| **What a field holds can’t change** | One line and longer text can take each other’s place without a loss, and a newer project may already do that. Anything else needs a new field, a trial run that lists each value that doesn’t fit, and then putting the old one away. Small for text, large for the rest | A value that doesn’t fit, such as “spring” in a date |
| **Who can use a collection, or gets a field, can’t change** | Opening it to more people is adding rights to every entry there is. Closing it has to end access people already have, also while they have unsaved words, and approvals already given by someone who then can’t see it have to be looked at again. Medium | No content. People can lose sight of words they were writing |
| **A picture field can’t be added here** | Projects bring such fields already, so values, entries and releases know them. It needs the server to accept one from an owner, a place in the form, and the same checks as a project’s picture gets. Medium | Nothing |

**Pages for any collection** were decided on 25/12/2026 and are built separately. Until then only the site’s own collection has them, and **New collection** says so. **Template** has its place on every collection already, and what it says comes from the pages the template makes.

**Putting a field away** is the one to do first: it is what people mean by removing, and nothing is lost.
