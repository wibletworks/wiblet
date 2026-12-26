# First draft storage check

This is an internal, synthetic database test, not a server or an installation. From the repository root use Node 24 (tested 24.24.0, native TypeScript stripping, not a typecheck), pnpm 12.30.1 and Docker Compose with `up --wait` (tested v5.8.1 on Linux x86-64). No application dependencies. Prepare the pinned PostgreSQL image in compose.test.yaml and the pnpm cache first. An empty cache needs an approved connected preparation step (`pnpm install --frozen-lockfile --ignore-scripts`); the test never pulls an image.

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm test
```

With the image loaded, `node --test internal/persistence/draft.test.ts` also works without pnpm. Run once at a time per checkout on a local, trusted Docker engine. The test uses a checkout-specific Compose project, a new schema per run and a retained test volume. It restarts and stops its own PostgreSQL service. No TCP listener, network or host port. Local trust inside this test container is for synthetic data only. Never use this configuration for an installation. If interrupted, check `docker compose ls`, match the project to this checkout and stop it with `docker compose -p <project> -f compose.test.yaml stop`. Keep the volume for diagnosis. If the image is missing, load the exact digest before retrying.

## Access decisions

The owner approved these for G1A on 23/12/2026:

1. **Grants** live in the same PostgreSQL database as drafts, so one transaction can check a grant and save.
2. **Draft IDs** inside the server are unique and opaque. The database enforces which site each belongs to.
3. **Revocation** takes turns with saves. Every wait has a limit, and a timeout never saves or grants anything.
4. **Field permissions** follow one policy. Admin, HTTP and MCP must all call it, with no separate rules of their own.

The owner decided how agents get access on [24/12/2026](../../docs/architecture/16-identity.md#agent-and-service-access). Actors here are synthetic names. The sections below say which parts exist.

## Which site a draft belongs to

`create_draft` creates a draft and returns its stored ID, a random UUID. **For a draft people will edit, always pass its [field IDs](#starting-a-draft-with-empty-fields).** In `create_draft('north', 'spring', ARRAY['title'])`, `north` is the site and `spring` is the ID clients use. The same name on another site is a separate draft. Never send the stored ID to a client.

The database refuses a second draft with the same site and name, a stored draft mapped twice, and any change to or removal of a mapping, including `TRUNCATE`. Someone who owns the tables could still remove that protection. There is no way to rename, move or delete a draft yet. Each needs its own design, because grants and receipts depend on the mapping.

### Starting a draft with empty fields

```sql
SELECT create_draft('north', 'spring', ARRAY['title', 'opens', 'closes', 'artist', 'cover', 'summary', 'fee']);
```

Pass every field ID in the entry's schema, including those some people may not see. The draft starts at revision `0` with `null` in each. An editor's first read can then offer the fields they may save, and show the others they may read as locked.

- **It takes names only.** No title, default or sample content can be supplied, and Wiblet ships no list of its own. The IDs above are synthetic.
- **It gives nobody access.** Add [grants](#who-may-read-and-save) in the same transaction. A field without a `read` grant is never named in a read.
- **It is not an edit.** There is no edit row or receipt until someone saves, and the first save uses base revision `0`. That save also stores `null` for fields its sender could not see. `save_edit` does not: it stores exactly the body it is given, so server code calling it directly must send every declared field.
- **The list never changes.** The database refuses, because the first edit and its retries are checked against it. A field [added to the draft’s collection later](#a-sites-structure) isn’t in this list. It reads as `null` until someone fills it in.
- **Mistakes create nothing.** A `NULL`, empty or nested list is refused. So is an empty or `NULL` name in it, and so is a name the site already uses. If the reply is lost, repeating the call says `duplicate key` when the draft was created, and creates it when it was not.

`create_draft` does not check who is asking or whether an ID belongs to a schema. The server must do both, and take the IDs from its own copy of the schema, never from a request.

**Do not use the two-argument form for an editor.** `create_draft('north', 'home')` is kept for storage tests and existing callers. It succeeds without a warning and the draft starts as `{}`, so the admin shows every field as unavailable and can save nothing. The database cannot tell that the list was forgotten. Refusing this form would change an existing contract and is not decided. Drafts that already exist keep that behaviour, with their edits and receipts, when setup runs again. `draft_fields` holds the list, and `empty_body` turns it into revision `0`.

### Letting someone create drafts

Being able to edit a draft does not include creating one. That takes a row in `draft_creators`:

```sql
INSERT INTO draft_creators (site, actor, declared, granted)
  VALUES ('north', 'jo', ARRAY['title', 'opens', 'fee'], ARRAY['title', 'opens']);
SELECT create_own_draft('north', 'jo'); -- a new random name, or NULL without the right
```

- **`declared`** is every field a new draft has. **`granted`** is the part its creator may read and save. Here `fee` exists, but `jo` is never shown it.
- **Only the creator gets access.** Give anyone else their own [grants](#who-may-read-and-save).
- **An expiry covers both:** the right to create, and the access given to each draft created under it.
- **Removing the row** waits for a creation already under way, and stops any later one. It does not remove access to drafts that already exist.
- **The name is chosen by the database,** so nobody can pick or guess one. It is not the stored ID.
- **Each call makes a draft.** It has no operation ID, so repeating it after a lost reply makes a second one. The local server calls it through [`create_once`](../../apps/server/README.md#creating-one-once), which keeps one for each request. Do the same in another server.

`create_own_draft` runs with its owner's rights, and `PUBLIC` cannot call it. Give `EXECUTE` to the server's login and nothing more: not the table, not `create_draft`. The caller must pass the signed-in actor and its own site.

A draft without a mapping cannot be reached through the gateway. Storage tests add such drafts, and so did every schema set up before the mapping existed. Setup keeps those drafts but does not map them, and there is no migration for it. Those schemas hold synthetic data only: start a new one.

## A site's structure

A **collection** is a kind of entry, such as Exhibition. A site's project brings one, with its fields. [An owner makes others](#changing-the-structure), such as Artist. The tables are in [`draft.sql`](draft.sql), beside the drafts that use them. [`structure.sql`](structure.sql) has the functions that fill them, and runs after it.

| Table | Holds |
| --- | --- |
| `collections` | One row for each, with a permanent ID and the field that names an entry |
| `collection_fields` | Every field, by an ID used once on the whole site, with its type and what it links to |
| `schema_revisions` | Labels, order and help, as one whole definition for each change. The newest counts |
| `entry_collections` | Which collection a draft is in |
| `edit_schemas` | Which revision each edit was checked against |
| `entry_links` | Which entries each edit links to, once a field can link to an entry |
| `menu_links` | The same for a menu, which goes to several |
| `site_parts` | Which collections hold [the site's own pages, menus and settings](#pages-menus-and-settings) |

All of them are only added to. The server's login can read them and write none. `edit_schemas` and the two tables of links are written by a trigger on `edits`, so no way of saving leaves them out.

```sql
SELECT record_project('north', '{"label": "Exhibition", "titleField": "title", "fields": [{"id": "title", "label": "Title", "type": "text"}]}');
```

**`record_project` runs once for each site.** It writes the project's fields down as revision 1 and puts the drafts there are in that collection. Repeating it changes nothing, whatever it is given. It gives and takes no right and touches no edit. An import calls it, and so does every start, for a site imported before this existed. From then on `create_draft` puts new drafts there by itself. An edit from before has no row in `edit_schemas`, because nobody wrote down what it was checked against.

**A field added later reads as `null` in older entries,** for everyone who may read it. No edit is changed. `fill` does this in one place, and reads, saves and both kinds of repeat ask it:

- Someone who can only read the new field can still save the others.
- A save that got no answer before the field was added can be repeated after it.
- A page opened before then leaves the field out, so its save is `stale` and it reads again.

A draft on a site with no collection stays exactly as it was. Storage tests use such drafts.

**`fill` looks one row up at a time, by its key.** It runs for every draft that is read. As one join of three tables it depended on what PostgreSQL knew of them, and PostgreSQL gathers no statistics by itself on a table of a few rows, such as a site's fields. With 300 entries it then read all of them again for each field, a minute after an import and from then on: ten times slower. So don't join `collection_fields` to entries for one draft. A site that is there already gets this when its server starts, as with every function here.

`apps/server/test/structure.test.ts` checks all this through the gateway and the server's login.

`apps/server/test/many.test.ts` has 300 entries and only those statistics. It counts the rows that are read, not the time.

### Changing the structure

`change_structure` makes a collection, adds a field, changes a label, puts fields in order, or [puts something away](#putting-something-away) and brings it back, for an owner of the site. After the import, only it and [a newer version of the project](#a-newer-version-of-the-project) write these tables.

```sql
SELECT change_structure('north', 'ana', 'op-1', '{"make": "collection", "label": "Artist", "plural": "Artists",
  "nameLabel": "Name", "seenBy": "everyone", "keptBy": "creators"}');
-- {"status": "saved", "collection": "artist", "revision": 1}
SELECT change_structure('north', 'ana', 'op-2', '{"make": "field", "collection": "exhibition", "base": 1,
  "label": "Artist", "type": "choice", "target": "artist", "shared": true}');
-- {"status": "saved", "collection": "exhibition", "revision": 2, "field": "artist-k3f9a"}
SELECT change_structure('north', 'ana', 'op-3', '{"make": "label", "collection": "artist", "base": 1, "label": "Maker", "plural": "Makers"}');
SELECT change_structure('north', 'ana', 'op-4', '{"make": "label", "collection": "exhibition", "base": 2, "field": "artist-k3f9a", "label": "Made by", "help": "Whoever signed it."}');
SELECT change_structure('north', 'ana', 'op-5', '{"make": "field", "collection": "exhibition", "base": 3, "label": "Lender", "type": "text", "shared": true}');
-- {"status": "saved", "collection": "exhibition", "revision": 4, "field": "lender"}
SELECT change_structure('north', 'ana', 'op-6', '{"make": "order", "collection": "exhibition", "base": 4, "fields": ["lender", "artist-k3f9a"]}');
```

| Answer | Means |
| --- | --- |
| `saved` | Done, or done already by this same request |
| `stale` | `base` isn't the collection's newest revision. Read it again |
| `mismatch` | This person used the operation ID for something else |
| `invalid` | Nothing changed. `issues` names each part that is wrong |
| `denied` | They don't own the site, or this is an agent |

- **An ID is made from the first label and never changes.** If a collection, a field or a kind of link on the site has it, a few random letters follow. That goes for the project's own collection too. Labels can change as often as someone likes, and no entry or link is touched. What came with the project can only be renamed there.
- **A field's type and target can't change,** and nothing can be removed for good. A field an owner adds can be `text`, `long-text`, `date`, `choice`, `image`, `document` or `video`. A choice links to a collection, an image to a picture and a document to a file in Media. The project's own collection gets image fields only from the project.
- **`help`** goes with a field's label. Left out, it stays as it is. An empty one takes it away.
- **`order` names every field that was added here,** once. The project's fields stay before them, in the project's order, and so does the field that names an entry. That is where [a newer version of the project](#a-newer-version-of-the-project) puts them too, so an update never undoes someone's order. Anything else in the list is `invalid`. The order there is already makes no new revision.
- **What the site's code asks for gets the IDs it has there.** `{"make": "collection", …, "id": "work", "fields": [{"id": "client", "label": "Client", "type": "text"}]}` makes a collection with its fields, and `{"make": "fields", "collection": "work", "base": 1, "fields": […]}` adds some to one that an owner made. A choice has its `target` too. All of it is done or nothing. An ID that anything on the site has or had is `invalid`. The server puts what the code asks for in the setting `wiblet.asks`, and no other name gets an ID out of that by chance. Everyone who can see the entries gets these fields, as with `shared`.
- **`ready`** gives a field exactly the ID that the site's page design is waiting for. The design's list is part of what the project brought.
- **A new field starts closed.** Owners get it in every entry whose name they have. With `shared`, so does everyone else who has that name: the same right, with the same end. Agents never do.
- **A refusal is on record** in `refused_saves`, without what was asked.

#### Putting something away

An owner can take a field, or a whole collection, out of everyone's sight and bring it back. **Nothing in any entry changes:** no value, edit, grant or link, and no release.

```sql
SELECT change_structure('north', 'ana', 'op-7', '{"make": "away", "collection": "exhibition", "base": 5, "field": "lender"}');
SELECT change_structure('north', 'ana', 'op-8', '{"make": "back", "collection": "exhibition", "base": 6, "field": "lender"}');
-- A whole collection, naming every field elsewhere that links to it. They go away with it, and come back with it.
SELECT change_structure('north', 'ana', 'op-9', '{"make": "away", "collection": "artist", "base": 2, "links": ["artist-k3f9a"]}');
SELECT change_structure('north', 'ana', 'op-10', '{"make": "back", "collection": "artist", "base": 3, "label": "Maker", "plural": "Makers"}');
```

- **It is kept in the definition.** A field goes from `fields` to `away`, whole, with who did it, when, and which fields came `before` it. A collection gets `putAway`. Every earlier definition stays, so there is a history of it.
- **`links` has to name them all,** or the answer is `stale`. So nobody takes a field out of another form without having been told.
- **What came with the project stays,** and so does a collection that one of the project's fields links to. The page design counts on them. So does the field that names an entry.
- **Its name is free meanwhile.** If something else has it by then, `back` needs a `label`, and for a collection a `plural` too. A field that would come back with its collection, but whose name is taken, stays away on its own. An ID is never given out again.
- **Until it is back, nothing else about it can change.** A field that links to a collection that is away comes back only after that one.
- **A person's open form can still save such a field,** for the same reason as [a retired one](#a-newer-version-of-the-project). An agent can neither read nor write one. Nobody can make an entry in a collection that is away.
- **`read_schema` gives it to owners only,** as `away`: the collections there, with `at` and how many `entries` they have, and in each collection its fields. `entry_uses` leaves out what is away.
- **A newer version of the project** leaves it as it is.

`apps/server/test/put-away.test.ts` checks this, with changes that wait for each other. What [publishing](../publishing/README.md#what-an-owner-put-away) does with it has a test of its own.

**Who gets a new entry** follows the collection's two choices, when it is made. Owners get everything. With `keptBy` `creators`, everyone who can create drafts can read and save its shared fields. With `seenBy` `everyone`, so can everyone who can read the name of an entry in the project's collection, to read. Each end is copied too. Someone who joins later gets nothing by themselves. `create_entry` does this. An entry of the project's own collection still goes [only to whoever made it](#letting-someone-create-drafts). Once an owner has given someone [a job](#giving-people-a-job), the team gets every new entry as well.

**End someone's access with `end_access`, not a `DELETE`,** as soon as a site has an owner who can add fields:

```sql
SELECT end_access('north', 'ed', '{home}'); -- leave out the list for every entry on the site

BEGIN; -- everything there, the right to make entries, and the pictures
SELECT end_access('north', 'ed');
DELETE FROM link_grants WHERE site = 'north' AND actor = 'ed';
DELETE FROM draft_creators WHERE site = 'north' AND actor = 'ed';
COMMIT;
```

It waits for a change to the structure or a new entry that is under way, locks the drafts in order, then removes the grants. A `DELETE` beside a field being added leaves that field's grants behind, and one beside a new entry leaves that entry's. To stop someone making entries too, delete their `draft_creators` row after it in the same transaction. The other way round can deadlock with a change to the structure, and apart from each other they leave a gap.

### Giving people a job

[`members.sql`](members.sql) keeps who an owner gave access to a site, as one or two jobs, and gives exactly what follows. It runs after `draft.sql` and before `structure.sql`.

| Job | In every entry, now and later, whoever makes it |
| --- | --- |
| `editor` | Reads every shared field and saves it, and creates. In a collection that only owners add to, reads |
| `reviewer` | Reads every shared field |
| `owner` | Reads and saves everything, and owns the site. It covers the other two |

A field with `shared = false` and a collection with `seen_by` `owners` are in nobody else's job. `due` has this rule, once.

- **`give_jobs(site, person, jobs, boss)`** sets them, and works out every grant again: field grants, the right to create, and the right to use each imported picture and record. An empty list ends their access, with `end_access`, and ends the agents they let in, with `boss` on record. What they wrote keeps their name.
- **`members` has a row for each person given a job here.** The row stays without jobs when access ends. An owner has none in it, because `site_owners` says who owns the site, and nothing else does.
- **`team(site)` is everyone who gets what is made next.** It is empty until an owner first gives someone a job. Until then an entry goes only to whoever made it, as before. From then on it goes to the owners too, and that first time they also get what others had made.
- **Someone with access from before has no row** and stays as they are. Setup gives and takes nothing. `add-colleague` adds none either. It takes away one without a job, so that new things reach that person again, and gives the owners theirs first if anyone here ever had a job.
- **`share_target(site, kind, id)`** gives the team and the owners something that fields can link to, such as [a new picture](#adding-pictures-and-correcting-their-words). Call it in the transaction that adds the row in `link_targets`. It takes the site's turn, like making an entry. Someone with access from before, who has no row in `members`, gets it too if they may make entries, or can open one and use another of that kind, with the same end. Without that, they would lose sight of a field as soon as a colleague put the new picture there.
- **It decides nothing about who may ask.** No login but the administrator's can call it. The [local server](../../apps/server/README.md) has the functions that do.
- **Someone joining or leaving waits** for an entry, a field or a picture that is being made, and they wait for it. So nobody gets half of one. Take the site’s turn first, then lock rows of `site_owners`, then the drafts by ID, then the grants. A change to the structure shares its owner’s row in `site_owners` before the turn. That is safe, because everyone else only shares it too or has ended what that owner had under way.

`apps/server/test/members.test.ts` checks these, with entries, pictures and saves made at the same moment.

**Reading it.** `read_schema` gives one person the collections and fields they have a use for, and a `mark` that changes when that answer does. Only an owner gets revision numbers. `read_entry_schema` gives the same for one entry, with what each link may hold. `entry_uses` lists the entries that link to one, in fields this person can read. None of them says that something was left out: a date that has to follow another names it only to someone who can read both.

`apps/server/test/collections.test.ts` checks these, with changes, saves and ends of access that wait for each other.

### A newer version of the project

`update_project` puts the project’s fields as they are now in place of the ones it brought before. It is for [the operator’s command](../../docs/setup.md#update-a-site), as the administrator. The server’s own login can’t call it.

```sql
SELECT update_project('north', '{"label": "Exhibition", "titleField": "title", "fields": [
  {"id": "title", "label": "Title", "type": "text"}, {"id": "room", "label": "Room", "type": "text"}]}', '{}');
```

The second value says what each choice and picture field links to, as in `{"cover": "asset"}`. The answer is the collection’s newest revision. The same again adds none. **It changes no entry.**

| The project’s version now | What happens |
| --- | --- |
| Has a field with an ID it had before | It carries on, with its values, grants and links. Its label, help and place can differ. `text` can become `long-text` and the other way round, because both hold text |
| Has a new ID | The field is added empty. Whoever has the entry’s name gets it: the same right, with the same end. That includes the right to make entries. An agent gets nothing |
| Leaves one out | The field is **retired**. It goes from the definition’s `fields` to its `retired`, so no form shows it. Every value, grant and edit stays. A later version that has it brings it back with what was in it |
| Gives an ID another type or target, names entries by another field, or uses an ID that an owner’s field has | It stops with an error and changes nothing. The command finds these first and says why |

- **What an owner added stays,** after the project’s own fields, in the order it had.
- **Someone with [a job](#giving-people-a-job) gets a new field and a new picture as their job says,** because `open_field` goes by who has the entry’s name and the job gave them that. Whoever lost their access has no name left, so nothing reaches them.
- **A [picture that someone added](#adding-pictures-and-correcting-their-words) isn’t the project’s.** The command doesn’t compare it, name it or take it away.
- **No new field gets the ID of one that any version was `ready` for,** because a release made with that version can come back.
- **`read_schema` leaves a retired field out,** and a collection of which someone could only read such fields.
- **A retired field can still be saved by a person.** Their page may have been open when it went, and what they had typed must not be lost, or hold back the rest of what they sent.
- **An agent can’t read or write one,** because nobody would see what it wrote. It can again once the field is back.
- **It waits for saves, and they wait for it.** `hold_entries` takes the locks for this and for `change_structure`, in one order. `open_field` says who gets a new field, for both.

`apps/server/test/structure.test.ts` checks this, and `apps/server/test/update.test.ts` checks the whole command.

### Entries that came from a file

`brought_entries` says which entries [came from a file](../../docs/import.md) and what they were called there. One `source` makes one entry on a site, for good, so the same file again makes nothing twice. `sum` is of what the file said then. The table says nothing about access, and the server’s own login can’t read it. An entry from a file is made by `create_entry`, so [everyone with a job](#giving-people-a-job) has it. Rows are only added.

### Pages, menus and settings

A project can declare [the pages, menus, details and design settings](../../docs/architecture/01b-site-parts.md) that people edit. `put_parts` in [`parts.sql`](parts.sql) puts them on a site. An import calls it, and so does an update. The server's own login can't.

```sql
SELECT put_parts('north', 'ana', '{"menus": [{"id": "main", "label": "Main menu", "start": [{"label": "Home", "href": "/"}]}]}', '{}');
```

`given` is `parts` in the project's schema. The last value says what each picture and choice links to, as for `update_project`. `ana` has to own the site already, and be able to use the pictures, because what the project starts with is stored as her own first edits.

| Part | Collection | Entries | Who gets a new one |
| --- | --- | --- | --- |
| `pages` | `site_pages` | The project's IDs, and random ones for pages made later | Owners, everyone who can create drafts, and to read, everyone who can read a name in the project's collection |
| `menus` | `site_menus` | `menu_<id>` | The same |
| `details` | `site_details` | `site_details` | Owners. To read, everyone who can create drafts or read a name in the project's collection |
| `design` | `site_design` | `site_design` | The same as the details |

- **Each is an ordinary collection,** so everything else here holds for it: grants, saves, history, links and lending it to an agent. What a menu holds can’t be lent: `issue_agent` answers `invalid`, because the agent would see nothing of a menu that goes to a page it wasn’t lent.
- **Everyone with [a job](#giving-people-a-job) gets each one as well,** whether the project brings it or someone makes it. An editor saves pages and menus, and reads the details and the design. A reviewer reads all four. Whoever lost their access gets none.
- **Its locks come in the usual order:** the site's turn, the entries there are by ID, then the grants. The turn for addresses is always the last.
- **Repeating it changes nothing.** With a newer project it makes what is missing. It never changes a value, and never takes an entry or a collection away. A field that is new gets what the project starts it with, as one more edit: in the details, in the design, and on each page that the project starts and that is there already. A page gets its words too for a field that another page had before, once its template shows it, unless anything was ever in it on that page. Other pages have it empty. A field that is gone is retired, as [above](#a-newer-version-of-the-project).
- **A page that the project adds later goes without its address** if someone's page is there already.
- **Only a page can be made after that.** `may_add` refuses another menu, or a second set of details.
- **Nobody makes the first entry of a project that says nothing of entries** (`none`). `stands_in` says whether its collection is only there because a site always has one. `read_schema` marks it with `unused`, and `agent_site` leaves it out.
- **`change_structure` leaves them alone.** It adds no field there and renames none, because the page design would have no place for it. No field can link to one.
- **`read_schema` marks them** with `part`, and gives the pages' `templates`, with only the fields this person can see. Lists of what people keep leave them out by that mark: **Collections and fields**, the sidebar and [a file of content](../../docs/import.md).
- **The details and the design go by what they are** where something says where it is used, because no field in them is a name.

`apps/server/test/parts.test.ts` checks this through the gateway and the server's login.

## Who may read and save

`draft_grants` holds one row for each actor, site, draft, action (`read` or `save`) and field. The host adds and removes rows with ordinary SQL. Rows can carry an expiry.

```sql
INSERT INTO draft_grants (site, name, actor, action, field) VALUES ('north', 'home', 'ed', 'read', 'title');
SELECT * FROM load_draft('north', 'home', 'ed'); -- 1 | {"title": "Open day"}
```

- Nothing is allowed without a row. There is no "all fields" grant, so a field added to a site later stays closed until someone grants it.
- A grant cannot name a draft its site does not have.
- `load_draft` returns the granted fields only. It gives no row when the actor may read nothing, and does not say whether the draft exists.
- It does not mark that something was withheld. The revision number counts every edit, so a reader can tell that some field changed, but not which.

`save_draft(site, name, actor, operation, base, body)` saves on the same terms. Send every field the actor can read, with their changes:

| The body | Result |
| --- | --- |
| Changes fields with a `save` grant | Saved. Fields the actor cannot read are kept as they are. |
| Repeats a field that may be read but not saved | Allowed while the value is unchanged. Changing or adding it is `denied`. |
| Names a field the actor cannot read | `denied`, whether the value is right, wrong or absent from the draft. This holds even with a `save` grant, so saving a field needs both grants. |
| Is sent by an actor with no field they can both read and save | `denied`, even if the body is empty. |
| Leaves out a readable field that has a value | `stale`, nothing written. The sender's view is out of date, perhaps because access was just widened. Read again and retry. |

Leaving a field out never deletes it. Send `null` to clear one.

A retry is checked against current grants before its receipt. It is `denied` if the actor can no longer read every field it named, or no longer save every field it changed. Otherwise it returns the original revision, even if the actor has gained fields since. `edit_requests` records which fields each request named, because the stored body also holds fields the sender never saw. Do not prune it.

### Lending access to an agent

An external agent never acts as a person. It gets its own identity, lent by one person (its sponsor) on one site until a set time:

```sql
INSERT INTO delegations (site, sponsor, client, expires_at)
  VALUES ('north', 'ed', 'Example agent', now() + interval '1 hour') RETURNING actor; -- a new random ID
INSERT INTO draft_grants (site, name, actor, action, field)
  SELECT 'north', 'home', '<that ID>', action, 'title' FROM unnest('{read,save}'::text[]) action;
```

- **It may do only what both may do now.** Its own rows in `draft_grants` and `link_grants` are a ceiling. `granted_fields` also asks what the sponsor may do, so a right the sponsor lacks, or loses later, is no use to the agent. Being delegated grants nothing by itself.
- **It works on that one site only,** whatever other rows name it.
- **End it** with `UPDATE delegations SET expires_at = now() WHERE actor = …`. That waits for a save already under way, and later saves wait for it, with the [limits below](#taking-access-away). It needs no change to the grants. If you do more in one transaction, change `draft_grants` first, then `delegations`, then `link_grants`, because saves lock in that order. Otherwise PostgreSQL may end one side with a deadlock error, and that side must repeat. A save that waits past the end is `denied`. Taking a right from the sponsor takes turns with the agent's saves in the same way.
- **Its end only moves nearer,** or to what an owner [renewed it to](#an-owner-lets-an-agent-in) while it still ran. The database refuses to change who it names, to delete it or to start one again that has ended, because edits name the agent and this row says who stood behind them.
- **An agent cannot lend.** The database refuses one as a sponsor. It makes entries only [where its reach says so](#how-far-an-agent-reaches). `create_own_draft` answers `NULL` for any agent, even with a row in `draft_creators`.

The host can add these rows with ordinary SQL, as above. Such an agent has no token, so it can't call the server. An owner does it with [a function that also stores the proof](#an-owner-lets-an-agent-in).

`delegated_saves` records each answered save an agent tries, in the same transaction: when, the agent, site, draft, operation ID, base revision and outcome, which is `save_draft`'s reply. Refused ones are there too, and so is each retry. It never holds what was written. Join `delegations` for the sponsor and client. An unknown outcome that was rolled back leaves no record. Neither does input the gateway refuses before asking the database, so the [local server](../../apps/server/README.md#letting-an-external-agent-in) adds those itself. Reads are not recorded. A person's saves are still recorded only as edits, and nothing prunes or limits the table.

```sql
SELECT s.at, d.client, d.sponsor, s.name, s.operation, s.outcome FROM delegated_saves s JOIN delegations d USING (actor) ORDER BY s.id;
```

**Anything that asks who contributed must join `delegations`.** An edit names only the agent, and its sponsor counts as a contributor too when a release needs an independent reviewer. The server's login adds these rows, as it adds edits, so the record is only as trustworthy as the server.

`save_draft` adds that record around `decide_save`. Never call `decide_save` directly.

### How far an agent reaches

An agent is let in in one of two ways. Either it is lent single fields, with rows of its own in `draft_grants` as above, or it has one row in `agent_reaches` and no grants at all. An agent from before there were reaches has none, and nothing changed for it.

| Column | Says |
| --- | --- |
| `whole` | Everything on the site. Otherwise `agent_places` lists the collections and single entries. The site's own pages, menus, details and design are collections too |
| `saves` | It may change drafts. Otherwise it only reads |
| `adds` | It may make entries, in the collections it was let in to. That needs `saves`, and doesn't follow from it |
| `private` | It also gets what is kept to the owners: collections with `seen_by` `owners`, and fields that aren't `shared` |

- **Nothing is copied.** `granted_fields` works out what such an agent has at each call: what its sponsor has now, inside the reach. So an entry made later is in it at once, and one the sponsor loses is out of it at once. A new collection is in a `whole` one, and a new field in any. Neither is when it is kept to the owners, without `private`: that mark is what says that something is sensitive.
- **A link shows a name and little more.** An agent also hears the kind and size of a document, and for pictures that share a name, their size, when they were added and their suggested description. If a field in its reach links to a collection or to pictures, `may_link` lets it know those things by name, as far as its sponsor may, so that it can choose one. `granted_fields` still gives it nothing of them.
- **A reach never changes,** and neither do its places. To give more or less, end the agent and let in another.
- **What an agent makes goes to its sponsor** and to everyone else who would have got it from the sponsor. `may_add` asks whether both may, and holds the delegation, so ending it waits for an entry being made. The first edit names the agent.
- **At most 100 new entries a day for each agent,** which `agent_made` counts and the [server](../../apps/server/README.md#letting-an-external-agent-in) enforces, because no entry can be removed.

| Call | Gives an agent with a reach |
| --- | --- |
| `agent_site(site, agent)` | How far it goes, until when, and those of its sponsor's collections and fields in [`read_schema`](#a-sites-structure) that are in its reach. Null for any other |
| `agent_entries(site, agent, collection, words, after)` | The entries it can read, by title, 50 at a time, or those with every one of these words in text it can read. `mark` is where the last one stands in the order, and the next page is the one after that place, whatever has become of the entry |
| `agent_schema(site, entry, agent)` | What `read_entry_schema` gives, and for a menu the pages it can go to |
| `agent_entry(site, entry, agent)` | One draft as `load_draft` gives it, with what it may save and what each thing it links to is called |

With 800 entries of ten edits each, on the computer this was measured on, a list or a search takes 1.5 seconds and one draft 5 ms.

### An owner lets an agent in

`site_owners` names who owns a site. The host adds the rows. Owning a site gives no access to any field.

| Call | Gives |
| --- | --- |
| `issue_agent(site, owner, client, draft, fields, links, hours, hash)` | A new agent's ID for a finite legacy grant. `denied` if that person isn't an owner, or can't read and save every one of those fields and use every one of those links now. `invalid` if a value can't be used, or `hours` isn't 1 to 720 |
| `let_in(site, owner, client, reach, hours, hash)` | A new agent’s ID for [a reach](#how-far-an-agent-reaches) of `{whole, collections, entries, saves, adds, private}`. A finite term is 1–720 hours. SQL uses `0` internally for an unlimited term when the caller explicitly chooses `never`. Every ancestor’s deadline still applies. `denied` if a collection or an entry in it isn't there or isn't theirs to open. `invalid` for the whole site and a part of it, for neither, or for adding without changing or without a collection |
| `renew_agent(site, owner, agent, hours)` | `renewed`: the requested deadline is that many hours from now, limited by every ancestor. `ended` if it has, `denied` if this person isn't an owner, `invalid` if `hours` isn't 1 to 720 or the agent’s own term is `never` |
| `end_agent(site, person, agent)` | `ended`, also when repeated. `denied` unless that person is an owner or the agent's sponsor. An agent that isn't there is `denied` too |
| `prove_agent(site, hash)` | The agent's ID and `live` or `ended`, or null |
| `list_agents(site, person)` | Every agent on the site for an owner, otherwise the ones that person sponsors |
| `count_unproven(site)` | Nothing. Adds one to this minute's count of calls that proved nothing |

- **The owner who asks is the sponsor.** Lending someone else's access has no function. One call of `issue_agent` covers one draft, with `read` and `save` on each named field. Either call is stored whole or not at all.
- **Renewing keeps the token and the reach.** `agent_renewals` records who did it, when and until when, and the delegation's end moves later only to what such a row says. The 30-day limit applies to these finite requests. SQL can also store [an explicit `never` term](#creator-bound-issuance-records). Only an admitted installed owner can request that term for a granular reach. Full Owner issuance remains unavailable in the UI.
- **`agent_uses` has when each last came with its token,** also only to read, to about ten seconds. It says nothing of what for. What each did is in `delegated_saves`. An agent from before this table has no row until it comes again. The admin then shows the time of its last stored save, and nothing for a refused one.
- **Only a hash is stored.** The server makes the token, shows it once and passes its SHA-256. A lost token can't be recovered: end that agent and issue another.
- **The token has no end of its own.** It works while its delegation does. Ending that waits for a save that already holds it, which then stands, and `agent-storage.test.ts` keeps one open to show it. `prove_agent` only says who is calling. The grants, the sponsor's access and the end are checked again in the save itself.
- **`delegation_events`** records who issued and who ended each agent. Tokens and these records can't be changed. A refused attempt to issue or end is not recorded.
- **Losing ownership** stops someone issuing. Independent scoped grants remain subject to the sponsor's current access. The sponsor or any owner can end them. Demotion or completed owner-assisted recovery permanently ends that creator's Full Owner grants and their descendants.

These functions run with their owner's rights, and `PUBLIC` can't call them. Give the server `EXECUTE` and none of the tables. Pass only a person the server's session proved.

### Taking access away

Delete the grant rows, or update them to narrow or expire them. The database makes the change wait for a save of that draft already in progress, and makes later saves wait for the change. When your transaction commits, no save that relied on the old grant can still land. Everything that can run out by itself is checked again after the last wait, just before the save is written: field grants, the grant for each link the save changes, and for an agent its own time and its sponsor's grants. If any has run out, that request stores nothing. When it repeats a save that was stored earlier, the answer is `denied` and the earlier edit stays. Commit promptly: while it is open, saves to that draft wait.

| What waited | Limit | After the limit |
| --- | --- | --- |
| A save | 3 seconds for the draft | An error, nothing saved. The client repeats the same request. |
| A revocation | 8 seconds for each draft or grant row | An error and **access is unchanged**. Tell the person it has not taken effect and try again. |
| Setup | 8 seconds for each lock | An error, nothing changed. Run it again when no revocation is open. |

Each limit covers one wait. Behind a queue, a call can wait more than once and take about twice as long. Changing grants sets `lock_timeout` to 8 seconds for the rest of that transaction, unless it was already shorter. A shorter limit of your own applies only to the wait for the grant row. The wait for the draft is always 8 seconds, and setup always uses 8 seconds.

Repeat the whole revocation if it fails. One statement that covers several drafts changes all of them or none. When revoking on several drafts, take them in a fixed order. Two revocations in opposite orders can deadlock, and PostgreSQL then ends one with an error. The limits are provisional, to be reviewed against measured saves.

A read does not wait. One that began before the revocation committed may still return what the actor could see then.

`granted_fields` is the single field policy. Any new way to read or save must call it. Do not copy its rule into an API, MCP tool or screen.

For many drafts, ask in one statement: `SELECT id, granted_fields('north', id, 'ed', 'read') FROM …`. A thousand took 0.4 seconds on one computer. It reads each draft once, and no other, and `many.test.ts` counts that too. `read_draft` and `linked`, which it calls, are in plpgsql because PostgreSQL keeps the plans of that. A function in SQL is planned again in each statement that calls it, and here that took longer than its work: 0.7 seconds.

### Linking an image or a record

A field can point at something shared, such as a cover image or an artist. Changing one takes two rights: a `save` grant on the field, and a row in `link_grants` for the thing it will point at.

```sql
INSERT INTO link_fields (site, field, kind) VALUES ('north', 'cover', 'asset'), ('north', 'artist', 'artist');
INSERT INTO link_targets (site, kind, id, label, src) VALUES
  ('north', 'asset', 'tide', 'tide.svg', 'data:image/svg+xml,...'), ('north', 'artist', 'alex', 'Alex Lee', NULL);
INSERT INTO link_grants (site, kind, id, actor) VALUES ('north', 'asset', 'tide', 'ed');
SELECT choices FROM link_choices('north', 'home', 'ed');
-- {"cover": [{"label": "tide.svg", "value": "tide"}], "artist": []}
```

| Kind | The field holds |
| --- | --- |
| `asset` | `{ "asset": "tide", "alt": "Two dark lines above a blue sea.", "crop": { "x": 30, "y": 0, "zoom": 150 } }`. The description and the crop belong to this draft, not to the image |
| Any other | The ID, such as `"alex"` |

`null` means nothing is chosen. An image may lack its `asset` or its `alt`, because a draft can be unfinished. Any other shape is `invalid`, with no issue.

**A crop is how this one use frames its image.** Leave it out, and the site's template shows the whole image its own way. With it, all three parts are needed, as whole numbers, and nothing else is accepted:

| Part | From | To | Means |
| --- | --- | --- | --- |
| `x` | 0 | 100 | How far across the image to look, in percent. `0` is its left edge |
| `y` | 0 | 100 | How far down, in percent. `0` is its top edge |
| `zoom` | 100 | 400 | How much larger to draw it, in percent. `100` just fills the frame |

A crop with a missing or extra part, a fraction, text, a number out of range or no `asset` is `invalid`, and nothing in that save is stored. This is the same for people and agents. Saving one draft's crop changes no other draft that uses the image, and never the row in `link_targets`. Covers stored before crops existed stay valid. A database set up before then refuses every crop until [setup](#repeatable-setup) runs again, which the local server does each time it starts.

- **One answer for anything they may not use.** A target that is hidden, absent, expired, of another kind or on another site is refused in the same words, and nothing in that save is stored. `save_draft` answers `link cover`, and the gateway turns that into `invalid` with an issue for that field, so the screen can point at it. A retry of a save that was stored is `denied` instead.
- **A field that points at something hidden is withheld.** The read leaves it out like any other field without access, so the ID and description don't leak. A field that was `null` and is now left out does show that something was chosen. The person can still save their other fields, and what was there is kept. They can't replace it until they may see it.
- **Taking a grant away** waits for a save that is using it, and later saves wait for the change, with the same [limits](#taking-access-away). A retry is checked again too. Drafts keep the link: only access goes. When taking away both kinds of grant in one transaction, delete from `draft_grants` first, because saves lock in that order. When taking away several links, go by kind, then ID. Otherwise PostgreSQL may end one side with a deadlock error, and that side must repeat.
- **A `kind` can be a collection.** Then the targets are its entries, and the right to use one is a `read` grant on its name, with no row in `link_grants`. Its label is its name now, or **No name yet**. The same person may be unable to change it. `may_link` answers for both sorts, and every other function asks it.
- **An ID never changes its meaning.** The database refuses to change or delete a target or a link field, so a different picture needs a new ID. [What is said about a picture](#adding-pictures-and-correcting-their-words) can be corrected.
- **Images are held in the row** as a `data:` URL. Nothing is fetched from elsewhere. A list gives only their names, because hundreds of pictures in one answer are more than a browser, or PostgreSQL’s `jsonb`, can take. The gateway’s `picture` gives the bytes of one, to someone who may use it.

`link_choices` lists what an actor may choose, for each link field they can see. It gives no row when they can see nothing in that draft.

**Declaring a field that drafts already use.** Stop the server first, because a save under way is not checked. The database refuses with `a draft already holds a value in this field that links to nothing` if any draft on that site has another shape there, or an ID with no target. Otherwise nobody could see that value again to correct it. Add the missing targets, or correct the drafts, then declare it. Someone who has no grant for the current target loses sight of the field from then on, so add grants in the same transaction.

**An undeclared field is stored without these checks.** Setup declares nothing by itself, and nothing warns you.

Not built: image revisions, a separate crop for small screens, and changing or archiving a target. An artist that came with the project is a name with an ID. One made in the admin is [an entry of its own](#a-sites-structure).

Not built: custom roles, a job for only some collections or for a limited time, explicit restrictions, and a way for someone other than an owner to lend access. The [identity guide](../../docs/architecture/16-identity.md) needs all of these.

### Adding pictures and correcting their words

[`pictures.sql`](pictures.sql) runs after `structure.sql` and the identity tables. A picture is a row in `link_targets` of kind `asset`, whoever brought it, so every rule above holds for it.

```sql
SELECT add_picture('north', 'jo', 'op-1', 'Harbour', 'data:image/webp;base64,...', 1600, 1200);  -- 'new 0b1f6a52-…'
SELECT correct_picture('north', 'jo', '0b1f6a52-…', 0, '{"label": "Port", "credit": "Iris Calloway", "alt": "Two boats at low tide."}');
```

| Call | Gives |
| --- | --- |
| `add_picture(site, person, operation, name, src, width, height)` | `new` or `again` and the ID. `mismatch` if this person used that operation ID for another name or other bytes. `invalid` or `denied` |
| `list_pictures(site, person)` | `{mayAdd, pictures}`, without the bytes. Each has its words, its `uses`, and for an added one its size, when, and `by` whom |
| `correct_picture(site, person, id, base, {label, credit, alt})` | `{status, revision}`. `stale` if `base` isn't the newest revision of the words. `denied` is one answer for no right, hidden and absent. `issues` names a part that is wrong |

- **A picture never changes.** Another picture has another ID, and replacing one is an edit in each draft that uses it.
- **Owners and people who may make entries** can add pictures and correct words. `may_add_pictures` decides that. An agent can't, whatever rows name it. Adding and correcting hold the row that lets someone, so taking that right away waits its turn.
- **[`share_target`](#giving-people-a-job) decides who gets a new picture:** everyone with a job, and whoever used the site's pictures before there were jobs and can still open something. Pictures that come with a project or [from a file](#entries-that-came-from-a-file) go through `addTargets` in `apps/server/src/update.ts`. They reach everyone with a job as well, and anyone else only if they could use every one before.
- **Taking a job away takes the pictures too.** `give_jobs` holds the site's turn, so a picture being added at that moment is theirs for as long as they have the job, or never. `end_access` by itself doesn't cover pictures: for someone without a job, delete their rows from `link_grants` as well, after taking `pg_advisory_xact_lock(structure_turn(site))` in the same transaction.
- **An update neither changes nor reads** a picture that was added here, however many there are.
- **`pictures` holds what is known of one that was added here:** who, when, the operation ID, width, height, bytes and SHA-256. The database works out the last two itself. A picture that came with the project or from a file has no row.
- **`picture_words` holds the name, the credit and a suggested description,** a new row for each correction, with who and when. The newest counts. `link_targets` keeps the first name.
- **Ask `target_label` for a name,** never `link_targets` alone. `link_choices` does, and so does a new copy for a release. A copy or release that has the picture already keeps [the name it was made with](../publishing/README.md).
- **Both tables are only added to,** and the server's login writes neither.
- **The caller checks the bytes.** The database accepts base64 PNG, JPEG, WebP and SVG of at most 1,000,000 bytes, and believes the width and height it is given, up to 50 million pixels together. [The server](../../apps/server/README.md#pictures) reads both from the file, and hands over an SVG only as [it wrote it itself](../../apps/server/README.md#an-svg).

`apps/server/test/picture-storage.test.ts` checks this, with setup on a database that lacks all of it. `apps/server/test/release-pictures.test.ts` checks what a copy and a release keep.

### Documents

[`documents.sql`](documents.sql) runs after `pictures.sql`. A document is a row in `link_targets` of kind `_file`, a name that no collection can have, so every rule above holds for it. Its bytes aren’t here: `documents` has their SHA-256, and [a folder](../files/README.md) has a file of that name.

```sql
SELECT add_document('north', 'jo', 'op-1', 'Price list', 'pdf', 412000, '9f2c…', 2000000000);  -- 'new 5b0e…'
SELECT remove_document('north', 'jo', '5b0e…');  -- {"status": "removed"}
```

| Call | Gives |
| --- | --- |
| `may_add_document(site, person)` | Whether to begin with an upload at all. The same people as for pictures |
| `add_document(site, person, operation, name, type, bytes, sha256, most)` | `new` or `again` and the ID, `mismatch`, `denied`, or `full` if all of them would then take more than `most` bytes. The same bytes count once |
| `list_documents(site, person)` | `{mayAdd, documents}`. Each has its `uses`, and `mayRemove`. Only with that, `used` says whether any draft has it, also one they can’t see |
| `find_document(site, id, person)` | `{label, type, bytes, sha256}`, or null |
| `name_document(site, person, id, base, name)` | As `correct_picture` |
| `remove_document(site, person, id)` | `removed`, `denied`, or `used` with the places they may know of, and `more` for others |
| `kept_files(hashes)` | Which of these files something still needs: a document that wasn’t removed, one removed less than a day ago, or a release |

- **A removal is a row in `document_ends`,** because nothing in `link_targets` is ever deleted. From then on nobody may choose it, open it or find it in Media: `link_ended` says so, and `hold_choice` asks it for each save, after any wait. A release that has it still shows its name, so it can be looked at and brought back.
- **Removing and putting it in a draft take turns** on the grants of the people who can use it. Either the draft has it and it stays, or it is gone and that save is refused.
- **An owner can remove any, and others what they added.** An agent can’t, and can’t add one either.
- **The caller looks at the file.** [`src/documents.ts`](../../apps/server/src/documents.ts) says what it is.

`apps/server/test/document-storage.test.ts` checks this, with setup on a database that lacks all of it.

## Storage contract

At READ COMMITTED, lock one existing draft before looking up an attempt. A complete JSON object is the next draft value, not a patch. Each successful edit is also its receipt. Retry with the same draft, authenticated actor, operation ID, base revision and JSON value. Return the original revision even after later edits. Reject changed intent (`mismatch`), out-of-date new writes (`stale`), absent drafts (`missing`) and invalid input (`invalid`). Re-read and reconcile stale work rather than retrying over a newer value. Only acknowledge after transaction commit. In a `REPEATABLE READ` or `SERIALIZABLE` transaction, `save_edit` raises an error and saves nothing, because it could not see an edit committed while it waited. Correct the caller's transaction, then repeat the save.

The tests discard a reply, verify a different PostgreSQL start time, retry, then check stored rows and actor/draft isolation. Normal restart is not a power-loss test. The harness uses fixed SQL fixtures only. No public SQL access: integration still needs a database driver, field schema validation and migrations. Do not prune receipt rows.

**A receipt outlives putting the old value back.** Undo is an edit of its own, so the first edit and its operation ID stay. The test changes a title, puts the old one back, restarts PostgreSQL and repeats the first request, as a person and as an agent. Each gets the first edit's revision, the old title stays and nothing is added.

## Reading a draft

`SELECT * FROM read_draft('one')` returns the latest committed revision and its complete body. The function does no authorisation. Outside storage tests, go through the [gateway](#reading-and-saving-for-a-signed-in-actor).

| Result | Meaning |
| --- | --- |
| No row | The draft does not exist. |
| Revision `0` | The draft exists with nothing saved. The body is `null` in every [declared field](#starting-a-draft-with-empty-fields), or null if none were declared. Use base `0` for the first edit. |
| Revision `n`, body | Use `n` as the base for an edit to this body. |

Revision and body come from one snapshot. A read does not wait for a writer and never shows its uncommitted edit. It can therefore be out of date as soon as it returns, so `save_edit` still checks the base.

Do not use a read to decide whether an unacknowledged save failed. The save may still be waiting to commit, or a later edit may have replaced its body as the latest. Repeat the same `save_edit` call instead: it returns the original revision or completes the save.

An edit that can be read must also survive a restart. That needs `fsync` and `synchronous_commit` left `on`. The tests check those two settings, not the crash behaviour: a normal restart would keep the edit with either one off.

## Reading and saving for a signed-in actor

`draftGateway(host, actor, site)` in `gateway.ts` returns `read(draftId)`, `save(request)`, [`setField(request)`](#setting-one-field) and `choices(draftId, fieldId)`. Reads and saves match `DraftGateway` in the admin's [`contracts.ts`](../../apps/admin/src/contracts.ts), without the optional `changedBy`. `issues` is given only for a refused link. A read always has [`readOnly`](#what-a-read-says-about-each-field), which that contract leaves optional. The server takes `actor` and `site` from its own session. Names inside a request are ignored.

```ts
const drafts = draftGateway(host, session.actor, session.site);
await drafts.save({ draftId: 'home', operationId: 'edit-84', baseRevision: 0, body: { opens: '2027-02-12' } });
// { status: 'saved', revision: 1 }, or { status: 'denied' } without a current grant to save
```

`choices` gives `{ status: 'ok', choices }` with what [`link_choices`](#linking-an-image-or-a-record) lists for that field. It is `denied` when the actor can't see the draft, or can't see that link field, and `unlisted` when they can open the draft but the field is not a declared link. Each choice is `{ value, label }`, as `Choice` in the admin's `contracts.ts`. It is advice, like `readOnly`. `picture` gives `{ id, label, src }` for one image, or `null`, the same for one that isn’t theirs and one that isn’t there.

The gateway asks `load_draft` and `save_draft`, so the [grants](#who-may-read-and-save) decide and it has no rules of its own. Admin, HTTP and MCP must each use it with the actor their own session proved. Only the [local server](../../apps/server/README.md) does so far, for the admin.

The `host` supplies `transact`, which runs the work in one `READ COMMITTED` transaction with bound text values, on a connection whose `search_path` is the draft schema. The driver may leave their types open or declare them as text. A test prepares each statement with one text type per distinct parameter; it does not stand in for a real driver. It resolves only after `COMMIT` is confirmed. The tests here use `psql` for this. The [local server](../../apps/server/README.md) uses `pg`. That is a prototype choice, not an adopted one.

The gateway gives each transaction 5 seconds. If a server stalls before committing, PostgreSQL ends the transaction and nothing is saved, so a waiting revocation can finish.

| Result | When |
| --- | --- |
| `denied` | No current grant for this action, or the body changes or names a field outside the actor's grants. Hidden and absent drafts look the same. A retry is denied too, without saying whether the first attempt was stored. |
| `missing` | No draft could have that ID, for example an empty one. An absent draft is `denied`. |
| `invalid` | The operation ID, base revision or body cannot be stored, or a link has the wrong shape. With `issues`, the link named there is not one this actor may use. Nothing was stored. |
| `stale` | The draft moved on, or the body leaves out a field the actor can now read. Read again and reconcile. |
| `saved`, `mismatch` | As in the storage contract. |
| Rejected promise | Unknown outcome, including a timeout. Repeat the same save. |

`invalid` covers NUL characters, broken surrogate pairs, values JSON cannot hold, nesting beyond 100 levels and operation IDs that are empty or over 200 characters. PostgreSQL would raise an error for some of these. The client would have to treat that as unknown and repeat it forever. Only [links](#linking-an-image-or-a-record) have their type checked. Other field types and required fields are not.

A draft with nothing saved reads as revision `0`, with `null` in each declared field the actor may read, or `{}` if there are none. Keep the text of a rejected promise on the server: a database error can quote the body.

**Two sites can use the same names.** One actor may use the same draft ID and operation ID on both. Each save, receipt and retry belongs to one site's stored draft, so an identical request on the second site is new work there. An operation stored only on the other site counts as unknown: it saves if its base revision is current here and is `stale` if not. It is never a `mismatch` or a replay.

If you ever cache replies, include the site in the key. A copy of the gateway with a cache keyed on the actor and the whole request, but not the site, passed every test that existed before the two-site one.

### What each type takes

`fits` in `draft.sql` has the rule for each built-in type. `save_draft` asks it about every value a request changes, so the admin, HTTP and MCP can't differ.

| Type | Takes |
| --- | --- |
| `text`, `long-text` | `null` or text |
| `date` | `null`, empty text, or a real date such as `2027-03-06` |
| `choice`, `image` | What [a link or an image](#linking-an-image-or-a-record) takes |
| `address` | `null`, or a path such as `/about`: letters, digits, `-`, `_` and `/`, at most 200 characters |
| `document` | `null`, or `{"file": "<its ID>"}`, with `"words"` for what the link says, on one line of at most 200 characters |
| `video` | `null`, or `{"from": "youtube", "id": "…", "title": "…"}`, or `vimeo`, and there a `"key"` for a film that isn’t listed. An empty title is a film that isn’t finished |
| `option` | `null`, or a value that the field's newest definition lists in `of`. `listed` checks it |
| `colour` | `null`, or `#` and six hexadecimal digits |
| `menu` | `null`, or at most 50 items, each with a `label` of one line and either an `entry` or an `href` |

**An `href`** starts with `https://`, `http://`, `mailto:`, `tel:` or one `/`, or is empty while someone is still writing. Anything else is refused, so a menu can't hold a script.

**An `entry` in a menu** is a page, or an entry of the project's own collection, and this actor has to see its name. If they can't, the answer is `link menu_items`, as for [any link](#linking-an-image-or-a-record). A menu that goes to something an actor can't see is out of their sight whole.

**Two pages can't have one address.** The answer is `taken page_path`, which the gateway turns into an issue for that field. It doesn't say whose the other page is. Everyone who gives a page an address takes a turn that lasts until their transaction ends, after every other wait, so it can't hold up anything else. The draft counts, not what is published.

Anything else is `invalid`, with an issue that names the field, and stores nothing. The site's owner reads only `invalid`. **A value already stored stays** until someone changes that field, and repeating a stored save gets its first answer. A draft in no [collection](#a-sites-structure) isn't checked, because nothing says what its fields hold. `save_edit` checks nothing.

### Setting one field

`setField({ draftId, operationId, baseRevision, field, value })` is for a caller that changes one field, such as a tool. `value` is one string, number, boolean or `null`. The answers are those of `save`, decided by `save_draft` in the same way.

```ts
await drafts.setField({ draftId: 'home', operationId: 'edit-85', baseRevision: 4, field: 'title', value: 'Open day' });
// { status: 'saved', revision: 5 }
```

- **Don't build this from `read` and `save`.** A repeat after a lost reply would be made from the newest body. If anyone had edited since, it would be `mismatch` although the first attempt was stored. `save_field` finds what the first attempt was made from, so the repeat is `saved` with its original revision. It waits its turn for the draft before looking, because the first attempt may still be under way.
- **`baseRevision` covers the whole draft.** An edit to another field since that revision also makes it `stale`. Read again and decide again; don't just resend with a newer number.
- **A cover can't be set this way,** because it is a picture with its description and crop: a string there is `invalid`. `null` clears it. An artist is one ID, so it can, with the usual [link checks](#linking-an-image-or-a-record).

### What a read says about each field

```json
{ "status": "ok", "draft": { "draftId": "home", "revision": 4,
  "body": { "note": "", "opens": "2027-02-12", "title": "Open day", "credit": null },
  "readOnly": ["opens"] } }
```

| The field | What it means | Editor |
| --- | --- | --- |
| In `body`, not in `readOnly` | The actor may read and save it. `""` and `null` are real, empty values. | Editable |
| In `body` and in `readOnly` | The actor may read it but not save it. | Show it locked. Send it back unchanged |
| Not in `body` | Withheld, or never declared or saved on this draft. The server does not say which. | Locked. Never send it, and never show it as empty |

This holds from the first read. A new exhibition, for someone who may read three of its fields and save two:

```json
{ "status": "ok", "draft": { "draftId": "spring", "revision": 0,
  "body": { "opens": null, "title": null, "summary": null },
  "readOnly": ["opens"] } }
```

Their first save uses base revision `0` and repeats the locked field as it came: `{ "title": "Tides", "opens": null, "summary": null }`. Leaving out a field that was shown is `stale`, even while it is empty. Compare with `null`, not `""`: they are different values, and sending `""` for a locked `null` is `denied`.

`readOnly` is always present, and `[]` means every field in `body` may be saved. If a reply has no `readOnly`, the server did not say, so do not treat it as `[]`. The list never names a field outside `body`. Do not rely on the order of either. It is advice: grants can change a moment later, and every save checks them again. A grant that expires during the read is reported as gone. If you change that statement, keep it a single one that asks about saving after it has the body.

**Access can change while the revision stays the same.** Always take `body` and `readOnly` from the newest read, even if `revision` has not moved. The admin's `refresh()` does.

**After `denied` on a save,** the reply says nothing more. Read the draft again:

- `ok`: use the new `body` and `readOnly`. Keep the person's unsent text so they can copy it. Do not send the refused request again by itself, and do not trim it to the allowed fields and send that. Nothing from the refused request was saved now, including fields the actor may still change. An earlier attempt whose reply was lost may have been stored, and the new `body` shows it.
- `denied`: the actor can no longer read anything here. Clear the draft.

When the person chooses to save again, use a new operation ID and the new revision. The server cannot tell a person's choice from an automatic resend, so this rule is the client's to keep.

**A field that was never declared or saved cannot be offered for editing.** The read does not name it, even when the actor holds both grants. This affects drafts created without a list, and fields added to a schema later. The server accepts a first value from a client that already knows the field, and later reads then show it.

When changing this code, refuse an actor without a `save` grant before locking the draft, ask for grants again after the lock and before the receipt lookup, and never add a denied result that depends on what is stored. Stay within ES2023, the library level the admin compiles against.

### Still open

- **Losing access while a save is on its way.** If that save names a field that has just been withheld, the whole save is `denied`, other fields too. The admin keeps the text and offers **Save again**, which sends only what may still be saved.
- **Schema changes.** Nothing adds a new field to an existing draft, or checks field IDs, required values, or types other than links.
- **Creating drafts through the gateway.** `draftGateway` cannot. Server code calls `create_own_draft`, as the [local server](../../apps/server/README.md#exhibitions) does. Rights for a whole team or collection are not decided.
- **Roles, teams, restrictions, lending by people who aren't owners, and an audit record of people's actions**, as listed under the grants.
- **Database roles.** Anyone who can run SQL here can call `save_edit` or `read_draft` and skip the grants. The [local server](../../apps/server/README.md#how-access-is-decided) uses a login that cannot create drafts, change grants or rewrite edits, but it can still read a whole draft. Limiting it to `load_draft` and `save_draft` needs those functions to run with their owner's rights, which is not built.
- **Very precise numbers.** JavaScript rounds a stored number such as `12345678901234567890`. The gateway cannot write one, but an import could. An editor would then save the rounded value without touching the field, or be denied if they may only read it. An import must refuse numbers a JavaScript number cannot hold, or store them as text.
- **Request size.** The gateway sets no limit. Each server must, because PostgreSQL refuses very large bodies with an error the client would repeat. The local server answers `invalid` above 200 kB.

## Repeatable setup

Create the schema once:

```sh
psql -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA gallery'
```

Then set `search_path` to that one name and apply `draft.sql`. Repeat only this command:

```sh
psql -v ON_ERROR_STOP=1 -c 'SET search_path TO gallery' -f internal/persistence/draft.sql
```

The file is one SQL statement, so it applies completely or not at all. It needs no surrounding transaction. Applying it again keeps existing edits and replaces the function bodies with those in the file. A changed return type is refused and nothing changes; that needs a migration. An advisory lock makes overlapping setups take turns. Without it, two first-time setups can collide even with `IF NOT EXISTS`.

| Setup says | Do this |
| --- | --- |
| `draft setup needs search_path to name one existing schema` | The path is empty, lists more than one schema, is temporary, or names a schema that is absent or not usable by this role. Nothing was created. Correct the path or create the schema. Setup never picks another schema for you. |
| `relation "drafts" already exists, skipping` | Normal on a repeat. |

The functions name their schema on every table. A caller's own `search_path` or temporary tables cannot redirect a save. Such a caller must name the schema when calling, for example `SELECT gallery.save_edit(...)`.

If the schema is renamed or restored under another name, reads and saves fail with `does not exist` until you run setup there. Nothing is saved or acknowledged meanwhile, and existing drafts are kept.

**One thing is changed in place:** the list of types that `collection_fields` accepts, on a database from before it had the newest ones. The list only grows, so every row fits it, and an earlier Wiblet can still read the database. A repeat finds it done.

Otherwise this is not a migration. An existing table is left exactly as it is, even if its columns differ from the file, and no difference is reported. Changing a table needs a versioned migration, which does not exist yet. Until then use a new schema for a changed table definition.

## Two writers on one draft

The race test keeps two `psql` connections open. The winner saves inside an uncommitted transaction. The loser submits the same base revision. The test continues only once `pg_blocking_pids` names the winner's backend as the one blocking the loser, and checks that another draft still saves meanwhile. After the winner commits:

| Step | Result |
| --- | --- |
| Loser's waiting save, base 0 | `stale`, no row written, winner's body unchanged |
| Loser reconciles and retries the same operation at base 1 | `2`, and `2` again if repeated |
| Loser resends that operation at base 0 | `mismatch`, because its receipt now records base 1 |

A second test races two first saves of a draft with declared fields through `save_draft`. The one that waited is `stale` at base 0, then saves at base 1. Both people's fields are kept, and the winner's retry still returns `1`.

A `stale` reply leaves no receipt, so a client keeps its unsaved body and may reuse the operation ID at the new base. This covers two connections on one server, not multiple management processes or a crash during commit.

## Changing the test harness

An earlier draft of this test hung. Keep these rules:

- Do not find a session by searching `pg_stat_activity.query` for text in your own query. It counts itself, so that check passed only after the lock holder had finished and the writers never overlapped. Compare backend PIDs.
- Send statements to a live session through stdin. `psql -c` sends one message, and PostgreSQL can buffer every reply until the final statement ends. A marker before a sleep is therefore not visible in time. `-q` is not the cause.
- Subscribe to a child's output and `close` when spawning it. A listener added after exit never fires, so the test and its cleanup wait forever.
- Bound every wait. PostgreSQL cancels statements and ends idle transactions after 10 seconds, child processes stop after 30, and session tests time out after 40. Cleanup belongs in test hooks, not after an await that might not settle.

If a run fails, the hooks close its sessions and stop the service. A killed test process cannot run hooks: its sessions close, or at most finish the running statement within its 10-second limit. The container stays up until you stop it as described above. To find it, run `docker compose ls -a` and match the config file path to this checkout.

## Creator-bound issuance records

A new Full Owner grant is explicit. A pre-existing grant, an ordinary scoped selection and a field-only key never become Full Owner through migration. A key issued by an agent records the same human sponsor and its immediate issuing agent. Its effective end is the earliest deadline on that path. A personal term of `never` still ends with a parent. Ending a key ends its descendants. A finite renewal may update live descendants within their own deadlines. It cannot reopen an ended key.

The [storage setup](draft.sql) assigns durable revisions to each ownership tenure and credential generation. New delegations capture those revisions at creation. No earlier delegation is backfilled with current authority. Completing owner-assisted recovery advances the credential revision and ends the owner's trees. Removing and restoring ownership assigns a new tenure. Signing out changes neither revision. Existing independent scoped keys retain their own rules.

The [installed reader](../../apps/server/src/owner-lineage.ts) uses `held_owner_chain` within the caller's transaction. It returns only a live chain of explicit owner grants, ordered from the human-issued root. It rejects missing revisions, mixed creators, stale terms and scoped links. The caller still verifies the authenticated client, current account, installation, workspace, stage and operation. This storage change alone mounts no endpoint. The [storage tests](../../apps/server/test/agent-storage.test.ts) need isolated PostgreSQL before promotion.

At the storage boundary, an owner can explicitly request Never expires by passing zero hours to `let_in`. PostgreSQL represents that term as positive `infinity`. The [draft tests](draft.test.ts) check that a scoped grant stays scoped and revocable, that the database rejects `NULL` and negative infinity, and that a direct edit cannot make a finite or ended grant permanent.

The installed agent list can display records with `preset: 'owner-v1'` and `expiresAt: 'never'`. Reading them does not enable either issuance option. The [legacy issuer](../../apps/server/src/agents.ts) accepts finite scoped requests only. The [installed adapter](../../apps/server/src/agent-credentials.md) additionally admits permanent granular access and same-root rotation with a current MFA session. Rotation appends a new verifier generation, preserves children and retires the old proof. Never roll back to a verifier that accepts only the original key. The [compatibility test](../../apps/server/test/owner-lineage-compat.test.ts) passes scripted rows through both list adapters and checks that unsupported requests stop before a transaction. It does not exercise PostgreSQL. Before enabling issuance, verify the migration against existing finite grants and repeat the database tests for renewal, revocation, recovery and changes of ownership.
