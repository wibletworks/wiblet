# Decide who may use Contacts

**Private Test only, and not mounted.** This is the authority that the [signed-in Contacts route](contacts.md#mount-it-on-a-test-host) asks before it answers. Without a grant from an owner nobody gets anything. Use invented people only. Keep the screen out of the navigation until an owner has accepted the installed exercise.

## What an owner gives

A grant is for one person, one directory of one site on Test, one package version and one purpose. `use` is the directory itself. `review` is only for deciding other people’s links. It names each operation, the plugins whose records may show, optionally the exact contacts, and an end within 30 days. A new grant for the same person and purpose replaces the old one.

Only a current owner in a session that passed the authenticator can give, list or end one. The person must have access to the site already, and agents can’t get one. A grant also stops when the owner who gave it stops being an owner or changes their sign-in, and when the person loses their access.

Someone whose grant lists exact contacts can’t add people, because a new person isn’t on the list. A source shows only when the grant names it and the plugin that owns the record says this person may see it.

## Set it up

As the database administrator, after ordinary setup and strict sign-in, run [contact-authority.sql](../../apps/server/src/contact-authority.sql) and then [contact-reviews.sql](../../apps/server/src/contact-reviews.sql), each once. A file that was run before stops and changes nothing. Ordinary setup runs neither.

```sh
psql -v ON_ERROR_STOP=1 -f apps/server/src/contact-authority.sql -f apps/server/src/contact-reviews.sql
```

Make the authority once at startup, with the connection that the route uses and nothing else does. `scope.installation` is the full installation ID, not the short name.

```ts
const db = new DatabaseSync(path);
const control = contactsAuthority({ db, scope, pool, sources });
const testContacts = installedContacts({ db, scope, files, authority: control.authority });
```

`sources` has one entry for each plugin instance whose records can be linked. Its `visible` answers at once, from data that plugin already holds, whether this person may see this record. Anything but `true` hides it.

An owner’s own session then calls `control.grant`, `control.grants` and `control.end`. There is no route or screen for these yet.

```ts
await control.grant(session, { actor, purpose: 'use', operations: ['contacts_directory_list_v1', 'contacts_directory_read_v1'],
  contacts: null, sources: [{ source: 'bookings', instance: 'tours' }], hours: 24 });
```

## Have a second person review a link

Linking a contact to a booking, or undoing that, needs somebody else’s decision.

1. Someone who may link calls `control.ask(session, { action: 'link', ref, participant, evidence })`. `evidence` is a reference of up to 128 letters, digits, `_` or `-`. Never put the evidence itself there. Asking again after a lost answer gives the same review.
2. Someone with a `review` grant calls `control.reviews(session)`. It shows the person’s name, the exact record and slot, the evidence reference and who asked.
3. They call `control.decide(session, id, true, person.revision)`, or `false` to refuse. A decision is final.
4. The first person uses the review’s ID with `contacts_directory_link_v1` or `contacts_directory_detach_v1`.

Nobody decides their own request, or one from somebody whose grant they gave. So a sole owner who also gave the operator’s grant needs a third person. Wiblet doesn’t know which record is about the reviewer: keep such links separate, or ask another reviewer.

An approval lasts until 24 hours after it was asked for. It ends sooner when either person’s grant ends or is replaced, when the contact’s name or state changes, or when the slot is linked or detached meanwhile. The operator then gets `not-applied` and asks again. One person can have 50 open reviews.

## What is held and recorded

The route’s transaction holds the session, the grant, the owner behind it and the person’s access until the answer is delivered. Ending a grant waits for that, at most a few seconds, and nothing is answered after it. Each delivered answer is recorded with the grant, person, time and a hash of the session. No record here has a name, tag or evidence in it. The server’s own database login can call the functions but can’t read or change the tables.

## After a restore

The management database and the Contacts store are separate, so either can be restored alone. Both keep a count of how often the store was opened, and the management database keeps a ledger of what must not come back. Each entry is sealed to the one before it.

- **The store went back.** Contacts refuses everyone. An owner calls `control.reopen(session)`. It first carries out everything in the ledger that this copy hasn’t seen. A link whose detachment was approved is detached again, even if nobody had carried that out yet. All open reviews and unused approvals end. Other changes since the backup are lost: check them with the people who made them.
- **The management database went back.** If the store saw a ledger entry that is no longer there, Contacts refuses everyone and `reopen` refuses too, because nothing says which grants were ended since. Restore a newer management backup. Don’t edit either database.
- **Both went back together.** Nothing here can show it. Before you start, compare with records kept elsewhere, and end every grant.

A stop between the ledger and the store needs nothing. The next request carries out the waiting entry before it reads.

## Check it

With Node 24, Docker and [the PostgreSQL image](../setup.md#start-it-with-node), run `node --test --test-concurrency=1 apps/server/test/contact-authority.test.ts apps/server/test/contact-reviews.test.ts`. They use PostgreSQL’s real roles and locks, real session rows, a store in a file and invented people. No route, screen or real sign-in is exercised.
