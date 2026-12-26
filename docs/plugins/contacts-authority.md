# Decide who may use Contacts

**Private Test only, and not mounted.** This is the authority that the [signed-in Contacts route](contacts.md#mount-it-on-a-test-host) asks before it answers. Without a grant from an owner nobody gets anything. Use invented people only. Keep the screen out of the navigation until an owner has accepted the installed exercise.

## What an owner gives

A grant is for one person, one directory of one site on Test, one package version and one purpose. `use` is the directory itself. `review` is only for deciding other people’s links. It names each operation, the plugins whose records may show, either the exact contacts or `null` for all of them, and an end within 30 days. A new grant for the same person and purpose replaces the old one.

Only a current owner in a session that passed the authenticator can give, list or end one. The person must have access to the site already, and agents can’t get one. A grant also stops when the owner who gave it stops being an owner or changes their sign-in, and when the person loses their access.

Someone whose grant lists exact contacts can’t add people, because a new person isn’t on the list. A source shows only when the grant names it and the plugin that owns the record says this person may see it.

## Set it up

As the database administrator, after ordinary setup and strict sign-in, run [contact-authority.sql](../../apps/server/src/contact-authority.sql), [contact-reviews.sql](../../apps/server/src/contact-reviews.sql) and [contact-erasure.sql](../../apps/server/src/contact-erasure.sql) in that order, each once. A file that was run before stops and changes nothing. Ordinary setup runs none of them.

```sh
psql -v ON_ERROR_STOP=1 -f apps/server/src/contact-authority.sql -f apps/server/src/contact-reviews.sql -f apps/server/src/contact-erasure.sql
```

Make the authority once at startup, with the connection that the route uses and nothing else does. `scope.installation` is the full installation ID, not the short name.

```ts
const db = new DatabaseSync(path);
const control = contactsAuthority({ db, scope, pool, sources, keepDays: null });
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

Nobody decides their own request, one from somebody whose grant they gave, or one from the owner who gave them theirs. So a sole owner needs two other people: one to ask and one to decide. Wiblet doesn’t know which record is about the reviewer: keep such links separate, or ask another reviewer.

An approval lasts until 24 hours after it was asked for. It ends sooner when either person’s grant ends or is replaced, when the contact’s name or state changes, or when the slot is linked or detached meanwhile. The operator then gets `not-applied` and asks again. One person can have 50 open reviews.

## How long people are kept

Nobody is removed by age until the site’s owner has decided how long people are kept. `keepDays` has no default. `null` removes nobody, and is also how to hold everything while a question is open. The package declares 365 days. That is what these checks use, and not permission to remove anyone’s real contacts. Erasing one person still works with `null`.

With a number, a person goes that many days after the last change to their name, tags, state or links. A shorter time takes effect at the next request and can’t be undone. Reading them doesn’t count. For someone who was already in the store, the time starts when this authority first opens it. Removal happens before each request. The host should also call `control.expire()` once a day, so that a directory nobody opens is tidied too. No plugin is asked to erase anything then.

## Erase a person

Archiving only puts someone away. To erase them, an owner calls `control.erase(session, ref)`. Their name, tags, history and unused approvals go at once, and each plugin with a record linked to them is asked for its part. It also finds someone who is only kept under an earlier version of the package. Records detached earlier belong to somebody else and aren’t touched. Neither is one that was never linked: ask that plugin directly.

The answer lists each part.

| State | Meaning |
| --- | --- |
| `erased` | The plugin erased its part. |
| `kept` | It has to keep it. `reason` is its code, such as `invoice-7-years`. |
| `outstanding` | No answer yet, or that plugin can’t erase. |

Don’t tell the person it is finished while `answered` is false. Call `control.erasure(session, id)` to ask the rest again. A source’s optional `erase` must be safe to repeat.

What stays, without a name: the reference, who asked and when, the linked record references, past reviews with their evidence references, and an empty receipt that stops a late retry from adding the person again. Backups made earlier still have the person. Delete those on their own schedule.

## Consent to be linked

When the person behind a record no longer agrees, an owner calls `control.withdraw(session, participant)`. The links and link history of that record and slot go, and it can’t be linked to anyone again. There is no undo: a new agreement needs a new record or slot in the plugin that owns it.

This is consent to be linked here and nothing else. Contacts has no email address or subscription, so an unsubscribe belongs to the plugin that sends, which also has to keep it through a restore. Nothing here permits sending mail.

## What is held and recorded

The route’s transaction holds the session, the grant, the owner behind it and the person’s access until the answer is delivered. Ending a grant waits for that, at most a few seconds, and nothing is answered after it. Each delivered answer is recorded with the grant, person, time and a hash of the session. No record here has a name, tag or evidence in it. The server’s own database login can call the functions but can’t read or change the tables. Every function that acts for somebody also needs a session of theirs that passed the authenticator, and holds it.

## After a restore

The management database and the Contacts store are separate, so either can be restored alone. Both keep a count of how often the store was opened, and the management database keeps a ledger of what must not come back. Each entry is sealed to the one before it.

- **The store went back.** Contacts refuses everyone. An owner calls `control.reopen(session)`. It first carries out everything in the ledger that this copy hasn’t seen: erased people, withdrawn consent and ended grants. Whoever’s time is over goes too. A link whose detachment was approved is detached again, even if nobody had carried that out yet. All open reviews and unused approvals end. Other changes since the backup are lost: check them with the people who made them.
- **The management database went back.** If the store saw a ledger entry that is no longer there, Contacts refuses everyone and `reopen` refuses too, because nothing says which grants were ended since. Restore a newer management backup. Don’t edit either database. A withdrawal is still recorded while Contacts is paused, though the call fails. Record it again after you replace the management database. An erasure has to wait, because an older copy may miss a linked record.
- **The count is more than a million apart.** Contacts refuses everyone here too. `reopen` accepts it when the ledger still matches.
- **Both went back together.** Nothing here can show it. Before you start, compare with records kept elsewhere, and end every grant.

A stop between the ledger and the store normally needs nothing. The next request, or any change by an owner, carries out the waiting entry first. One short gap remains: when the process stops there, and the management database is then put back to before that entry, before anyone uses Contacts again, nothing shows it. So after any restore of the management database, also read `control.grants(session)` and end what shouldn’t be there.

## Check it

With Node 24, Docker and [the PostgreSQL image](../setup.md#start-it-with-node), run `node --test --test-concurrency=1 apps/server/test/contact-authority.test.ts apps/server/test/contact-reviews.test.ts apps/server/test/contact-erasure.test.ts`. They use PostgreSQL’s real roles and locks, real session rows, a store in a file and invented people. No route, screen or real sign-in is exercised.

Before an owner can accept it, someone still has to show on an installed Test host: the mounted route with a real browser session, a screen for grants, reviews and erasure, a real source’s `visible` and `erase`, the daily `expire`, and a restore of both databases from real backups. Moving people to a new package version isn’t built either.
