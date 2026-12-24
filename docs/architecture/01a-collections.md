# 01a · Collections made in the admin

Design for [G1](../roadmap.md#collections-made-in-the-admin), 24/12/2026. **Nothing here is built.** Extends [01 · Core](01-core.md) and [27 · Data](27-data.md), which stay in force. Read against `build/g1a-complete` at `6264a4e` and `build/g1b-connected` at `8cb0a6d`. Check those two again once they are joined, before the first line of code.

**An owner makes Artist, links it to Exhibition, and an editor picks an artist straight away.** Nothing is rebuilt or restarted. An external agent reads the same structure. No code knows what an artist is: the same steps make Venue or Publication.

## What someone can do

1. **The owner opens Structure** and makes a collection: what one is called (Artist), what several are called (Artists), and what its name field is called (Name). Two choices follow, each naming the people: who can **see and choose** artists (everyone with access to an exhibition, or only the owner), and who can **add** them (everyone who can create exhibitions, or only the owner). A reviewer who can’t see artists can’t approve a copy that has one, and the form says so.
2. **The owner adds a field to Exhibition:** Artist, a link to Artists. If the site’s page design is ready for such a field, the form offers it. If not, it says that the field won’t show on the page.
3. **An editor adds Iris Calloway under Artists** and chooses that artist in two exhibitions. An artist has fields and no page of its own, so it opens in the field sheet. It lists the exhibitions whose Artist field this person can read. It never says that there are others.
4. **Correcting the name** once corrects both drafts. Visitors keep the old name until a release includes the change, and the review shows every page it touches.
5. **Later the owner renames a field, or adds an optional one** such as Credit. Nothing already written changes.

An agent lent an exhibition asks `core_schema_read_v1` what that draft holds and what it may choose. It gets only the fields and artists it was lent.

**Not in G1:** removing a collection or field, changing a type, making a field required, several links in one field, collections with their own pages, uploading pictures, and turning an imported list into a collection. Say on the form that a field’s type and what it links to can’t be changed afterwards.

## Four decisions

### 1. An artist is a draft like any other

An entry in any collection is a row in `site_drafts`, with the edits, retries, grants, merging, undo, activity and agents that exhibitions already have. Only one fact is new: which collection it belongs to, fixed when it is made.

| Instead of | Because |
| --- | --- |
| Artists in `link_targets`, beside imported ones | Those rows never change by design, so a name couldn’t be corrected. They have no history, author or undo |
| A table for each collection | An ordinary admin action would become DDL. [01](01-core.md#1-what-belongs-where) rejects it |

Imported lists and pictures stay in `link_targets`. A link’s `kind` is either one of those or a collection’s ID, never both, and the database refuses a clash.

### 2. A link asks one question: may this person read the target’s name?

There is no second list of who may use which artist. Choosing one takes the right to save the link field **and** the right to read the target’s name. Losing either ends it. So someone can link an artist they can’t edit, and an agent never sees one its sponsor can’t.

`hold_link`, `link_choices` and the hidden-link rule in `granted_fields` decide this for imported targets today, and `lent_agents` repeats part of it for the Agents screen. One new function answers for both kinds of target, and all four ask it. `issue_agent` lends a read of the name instead of a `link_grants` row. A name is always plain text, so checking it can’t lead to another link and loop.

### 3. Each field has one owner, not each collection

[27](27-data.md#one-owner-for-each-definition) gives every definition one authority. The imported project owns the fields it brought, and the admin can’t change them. The site owns the ones made in the admin, on any collection. The Exhibition an editor sees is both, compiled together.

- **IDs are permanent and used once per site,** across collections. The server makes one from the first label (`name`, then `name-2`, or `field-2` when a label has no letters it can use) and never reuses it. A page design refers to that ID. `asset`, the IDs a design is ready for and every kind of link already here are reserved.
- **A label is only a label.** Renaming touches no entry, link or template.
- **The admin can’t rename an imported field.** That is a change to the project.

### 4. What visitors see changes only through a release

A new field, a new artist and a corrected name are all draft work. Publishing treats an artist as a record of its own:

| Situation | What a copy does |
| --- | --- |
| An exhibition links an artist nobody has published | Stops, and names the artist: include it, or leave the link out |
| The artist is live and the name was corrected in the draft | Keeps the live name and lists the correction as left out |
| The correction is included | Every exhibition page that shows the name changes, and the review lists them all |
| The name changes after approval | The approved copy keeps the old one |
| The reviewer can’t read that artist | Can’t open the copy. There is no version with a part missing |
| An earlier release comes back | Brings its own names. Drafts, receipts and the structure stay |

A name is part of a copy like any other value: listed, compared, and counted for who wrote it. Nobody approves one they can’t see. A copy holds exactly the artists its exhibitions link. Only a name can go out. An artist’s other fields never reach a page in G1, whatever they hold.

## Records

All in `internal/persistence`. Setup still creates what is absent and alters no table.

| Table | Holds |
| --- | --- |
| `collections` | Site, permanent ID, owner (`project` or `site`), its name field. Saves hold its row, and a structure change waits for them |
| `collection_fields` | Site and field ID as the key, so an ID is used once. Its collection, owner, type and target. Never changes |
| `schema_revisions` | Site, space, collection, number, the whole definition with labels and each type’s provider and version, who, when and the operation. Only added to. The highest number in a space is active. `main` is the only space in G1 |
| `schema_requests` | One row per request, with a fingerprint of what it asked and what it was told |
| `schema_managers` | Who may change a site’s structure. Editing or owning entries doesn’t include it. Import gives it to the owner |
| `entry_collections` | Which collection each draft is in. Never changes |
| `entry_creators` | Who may add entries to a collection made in the admin, and what they get on each. `draft_creators` still decides for the project’s own collection |
| `entry_readers` | What others get on each new entry of such a collection. This is how a colleague sees a new artist |
| `entry_links` | For each edit, which entry each link names. The database refuses one that isn’t there. It also answers what uses an artist |
| `edit_schemas` | The structure each edit was checked against |

**Existing sites.** The first setup afterwards records the imported fields as revision 1 of a project-owned collection and puts existing drafts in it. It gives and takes no right. An installation’s fields are in `installation.sites`, whose setup runs after the drafts’, so this step comes last. The local example gets its fields from code and never repeats its fixture command, so its start does the same.

**Access is copied to each new entry,** not looked up through the collection. It keeps one policy and lets one artist be hidden from one person. The cost: taking someone off a collection later doesn’t take existing entries from them. There is no screen for either in G1.

## Changing the structure

One database function, `change_schema`, makes a collection, adds a field or renames something. Everything else calls it.

1. Refuse an agent, and anyone without a live row in `schema_managers`. Hold that row until the end.
2. Take the site’s turn for structure changes. Two at once, or one request sent twice, go one after the other.
3. Find the operation ID. The same request again gets the same answer and changes nothing. A different one gets `mismatch`.
4. If the request was made from an older revision, answer `stale`.
5. Check it: a label of one visible line, not already used in this collection, a known type, and a target collection on this site that this person can see.
6. Lock the creators’ rows, then the collection. Add the fields, the revision, the link declaration, the grants and the receipt in one transaction.

**A new field starts closed,** as [16](16-identity.md#evaluation-in-order) asks. The owner gets it where they have the entry’s name now. The form asks whether everyone else who has a name gets it too. Either way each person’s grant on the name is copied for that entry: the same right, to read or to save, with the same end. Nobody gains an entry they couldn’t open, and an agent never gains anything.

**A field added later is absent from older entries, and everyone must see that the same way.** One function gives an entry’s body at a revision, with nothing in each field it lacks. Reading, saving and both kinds of retry use it. Without it, someone who can only read the new field couldn’t save anything else, and repeating an agent’s lost save would be refused as a different one. A page opened before the change then gets `stale`, reads again, keeps what was typed and sends it once more.

**Locks, always in this order:** the site’s turn, creators, drafts by ID, the collection, then the grants a link relies on. A save asks whether it is allowed before it waits for anything, as now, so waiting tells nobody that an entry exists. Taking away several entries’ grants locks all of those drafts first. Otherwise a save that links an artist and a change that takes both away can each wait for the other. PostgreSQL would end one of them, and nothing would be half done.

## Checking a value

Today only links and pictures are checked by the server. A number sent as a title is stored. **Every built-in type gets one rule in the database, asked by `decide_save` for each changed value,** so the admin, HTTP and MCP can’t differ:

| Type | Accepts, besides nothing |
| --- | --- |
| `text`, `long-text` | Text |
| `date` | A real date as `2027-03-06`. Half-typed ones stay in the browser, as now |
| `choice` | The ID of something this person may choose |
| `image` | As now |

“Nothing” is null or empty text. A repeat of a stored save gets its first answer, whatever the rules are now.

A wrong one is `invalid`, names the field to its sender and stores nothing. The owner’s record says only `invalid`, as for links. It applies to imported fields too. A value already stored is left until someone changes that field. The built-in types are listed once, each with an ID, a version, its rule and its control. That is the shape a [plugin’s field type](02-plugins.md) would give in G3, and it puts a built-in field through that contract as [01](01-core.md#6-first-proof-not-a-completed-implementation) asks. It isn’t a public interface yet.

## Reading it

| Way in | Gives |
| --- | --- |
| `GET /api/schema` | The collections and fields this person has a use for, with labels, types, targets and a mark that changes when that answer does. Only someone who may change the structure gets revision numbers, because a number that jumps tells of a hidden field |
| `POST /api/schema` | One change, with its operation ID and the revision it was made from |
| `GET`, `POST /api/collections/<id>/entries` | The list, and a new one |
| `/api/entries/<id>/draft`, `/choices/<field>`, `/activity`, `/uses` | What `/api/exhibitions/<id>/…` does now, for any collection. `uses` is new. A creation request repeated for another collection is a `mismatch`. The old addresses go, with their callers and tests moved in the same commit |
| `POST /api/agent/schema` and `core_schema_read_v1` | For one draft the agent was lent: its collection, the fields lent, and the choices for each link |

**One compiled definition answers all of them,** then each person’s access filters it. Nobody’s filtered answer is kept for someone else. A field out of sight leaves no trace, not even a count. `GET /api/installation` gives everyone signed in the whole structure today: it stops, and counts each collection by itself for the owner.

Changing the structure through MCP isn’t offered. An agent in G1 is lent one draft, never a site’s structure. That is a recorded exception to [one operation, several ways in](13-operations.md#one-operation-registry), not an oversight.

## The Workbench

- **One section for each collection,** with its own list and create form. The word “exhibition” goes from code and stays only where the site supplies it. An imported project can give `plural`. Without one it is the label and an s.
- **Structure**, under **Owner**: collections, their fields, who owns each, the ID a page design uses, and the three actions.
- **An answer that never came** is handled as creating an exhibition is now: it may or may not have happened, and trying again can’t do it twice.
- **An open page picks up a change** with its next regular look, or at once when it reads a field it doesn’t know. That look now reads the lists of choices too, so a corrected or withdrawn name doesn’t wait for the window to be used. What someone is typing stays.

## The page design

A template gets the main collection’s records only, as now, and asks `look` for an artist’s name. It can’t tell an imported artist from one made in the admin.

It needs a way to say it is **ready for a field the site may not have yet**. A project’s manifest gets an optional `ready` list, each with an ID, a type and a sample for trying it. **Structure** offers those. It is kept inside the stored schema and left out when absent, like `plural`, so a project without them keeps its digest and can still be imported again unchanged. `wiblet check` draws every page with and without them. G1B’s contract gets the same third state beside required and not: today a design naming a field the site lacks can’t publish at all.

The Ninefold Yard example already has an imported artist list, and two of [G1A’s session scripts](https://github.com/wibletworks/wiblet/tree/build/g1a-complete/docs/evidence/g1a) choose from it, so it stays. A second small gallery, `projects/quarry-steps`, has no artists and is ready for them. The checks below use it.

## What G1B’s code needs

| Where | Change |
| --- | --- |
| `Publishing.schema` | Read for each request, not fixed at the start |
| `readDrafts`, `differences`, `compare`, `served`, `gaps`, `titleOf` | Know each record’s collection. For a linked collection, only its name counts |
| `freeze` | Accepts the name of a record that a field of the design links to. Today it refuses every field the design doesn’t name |
| `restore` | Lists changed names in `included`. Today it looks at exhibitions only, so a copy where just a name differs would list nothing: a reviewer who can’t see the artist could approve it, and so could whoever wrote the name |
| `Content` | A new optional part for linked records. Left out when empty, so old releases keep their digests |
| `pin`, `assemble` | A linked record’s name comes from the copy itself. Imported targets stay pinned as now |
| `mismatches` | The third state above |
| `candidates.fixed` | The schema revisions it was made under |

`sees`, `may` and `authors` work through `hold_link`, `granted_fields` and the edits, so they cover artists once those do. Prove it, don’t assume it.

## Order of work

Each line is one commit or a few, with its tests and guide. Storage comes first. Then 4–6 can go side by side, with one writer for each file.

| | Outcome | Files |
| --- | --- | --- |
| 1 | Existing drafts belong to a recorded collection. Nothing looks different | `draft.sql`, `activity.sql`, `installation.sql`, `installation.ts`, `database.ts`, `import.ts`, `local.ts`, `fixture.ts`, `releases/local.ts` |
| 2 | Each type is checked by the server | `draft.sql`, `activity.sql`, `gateway.ts` |
| 3 | The structure can change, entries can be made in any collection and links can point at them | `draft.sql`, `activity.sql`, `colleague.ts`, a new `schema.ts` |
| 4 | HTTP addresses for structure and entries | `serve.ts`, `installation.sql`, `exhibitions.ts` becomes `entries.ts` |
| 5 | Agents can read the structure | `agents.ts`, `mcp/` |
| 6 | Copies and releases carry linked records | `releases/`, `internal/publishing` |
| 7 | Structure, and a section for each collection | `apps/admin/connected` |
| 8 | A design can be ready for a field, and the second example | `project.ts`, `projects/quarry-steps` |
| 9 | The whole journey, evidence, guides and timing | `apps/server/browser`, `docs/evidence/g1` |

**Before 6, publishing has to work for an imported site.** G1B publishes only the local example. If joining the two slices doesn’t change that, it is a step of its own here, and G1 needs it with or without artists.

## What shows that it works

Every row runs on the real server and PostgreSQL. **Three ways** means a signed-in person, an agent over HTTP and the real MCP program, as `authority.test.ts` does now.

| Required by | Check |
| --- | --- |
| [Roadmap](../roadmap.md), [01](01-core.md#6-first-proof-not-a-completed-implementation) | In a browser, on an imported site and with no restart: make Artist, link it, add one artist, pick it in two exhibitions, see it on both pages |
| Roadmap, [13](13-operations.md#what-would-prove-it) | What MCP gives for the lent fields equals what the owner’s admin has for them |
| [02](02-plugins.md#acceptance-cases) | Rename the field and the collection while two exhibitions share the artist: every stored edit, link and page is the same byte for byte |
| 02 | A number as Credit, then a hidden artist, three ways: no edit, and no ID, name or count in any answer |
| 02 | A reviewer who can’t read the artist can’t open, approve or publish the copy. One who can sees all of it. The same for an earlier release where only the artist’s name differs, and nobody approves a name they wrote |
| 02, 13 | Lose the answer to an edit and to a structure change, then repeat: one of each. The same ID with something else is refused |
| 02 | Add a field, or take away the artist or the right to change the structure, while a save or change waits: nothing stale is stored, and what was typed is still there |
| [23](23-security.md) | Someone who edits exhibitions and only reads artists can link one and can’t change it, three ways. After that access ends, open pages stop showing it |
| 13 | Set Credit three ways from equal starts: the same stored edit, answer and record of who |
| [27](27-data.md#evidence-required) | Add an optional field: old entries read as empty, old edits are unchanged. Someone who can only read it still saves the rest. A save lost before it was added can be repeated after |
| [16](16-identity.md#evaluation-in-order) | Adding it opens no exhibition to anyone, and access that ends on Friday still does |
| This page | Someone who can open an exhibition but not its Artist field learns nothing from the artist’s page |
| This page | Two people make a collection and add a field at once, and one request is sent twice: every answer is right and nothing is double |
| 27, [32](32-quality.md) | Correct the shared artist after approval. The release has the old name. Publish the correction: both pages change. Bring the first release back: old name public, new name still in the draft, its receipt still answers |
| Roadmap | Stop management and load both exhibition pages from the test site |
| This page | An installation made before this one keeps every exhibition, right and refusal after setup |

G1A’s and G1B’s own suites must pass unchanged, apart from addresses that moved and any that store a value of the wrong type on purpose. **Stop** on the same conditions as the rest of G1.

## Still open

- **Whether a site’s owner may open what a colleague creates.** G1A asks the owner that. An artist is shared as the form says, so this design doesn’t wait for the answer.
- **How large a list can get.** One menu suits tens of artists, not thousands. Measure before adding search.
