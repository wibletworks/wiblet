# 07b · Secrets on the Bridge

Design for [G3](07d-what-g3-builds.md), 25/12/2026. **Built so far: [the Bridge’s side](../../apps/bridge/README.md#secrets), [the admin server’s](../../apps/server/README.md#keys-for-services) and [the screen](../../apps/admin/README.md#keys).** Nothing asks for one yet. The owner asked for it as a part of its own. Extends “Stage environment secrets” in [07](07-bridge.md#stage-environment-secrets), and [23](23-security.md).

**You type a key once for each stage. After that nobody can read it back, and only the plugin it was for can use it.**

This is a choice about the site. Each stage starts with a separate key or the connection off. Sharing a Production key requires the owner to confirm what will happen at the service. Copying a site never grants that permission.

## What is built

Owners can save, try, explicitly reuse and remove a key, including one no longer requested. A saved change can still be waiting for its stage. The browser checks use made-up keys with a local service. No plugin or release check is supplied here. Keep real keys out of these rehearsals.

## From a name to a call

1. **Live code names it.** A plugin says `mail.key`, what it is for, whether it can do without, and which address it goes to. So can the site’s own live code. *A page can’t:* what a page prints is public, so the compiler refuses a secret there.
2. **An owner sees what it is for and where it goes,** on that stage. Typing the value says yes to exactly that. For one that is [set as a file](#from-the-server-instead) a yes is enough.
3. **They type the value,** under the stage it is for. It is sealed in their browser, and only that stage’s Bridge can open it.
4. **The Bridge tries it,** if the plugin says how, such as by asking the service who this is. The screen says **Works**, **Refused by the service** or **Not tried**.
5. **Publishing checks it.** If a release needs one that isn’t there, the switch is refused and the screen names it. One that the plugin can do without turns off only what needs it.

## Using one without seeing it

Code never gets the value. It asks Live to do something with it:

| It asks for | Live does |
| --- | --- |
| A request to an address, with this secret as a bearer token, a password or a header | Puts it in, sends the request, gives back the answer. Only over HTTPS, only to the address an owner allowed, and never along to where that one redirects |
| A signature | Signs, and gives back the signature |
| Whether a message from a service is really from it | Checks, and says yes or no |

[What exactly is refused](../../apps/bridge/README.md#using-one). Something that needs the value itself, such as a library with a protocol of its own, can’t be done this way. It waits until a plugin has a good reason, and would be a yes of its own.

The value is opened when it is needed, and Live lets go of it right after and overwrites its own copy. Others can stay in that program’s memory for a while: a request needs the value as text, and Node can’t wipe that. It is in no log, error, job, release, export or answer. Live looks for it in what the service answered, as it is and [in the usual encodings](../../apps/bridge/README.md#using-one), and refuses to pass that on.

## How a value is sealed

**With what browsers and Node bring, and nothing of our own:** a new AES-256-GCM key for each value, and that key sealed with the stage’s RSA-OAEP key (3072 bits, SHA-256). It is the ordinary way to send something to one receiver. X25519 would be smaller, but isn’t in every browser we support. [One file](../../internal/bridge/seal.ts) does it in the browser and in Node, and [a test](../../apps/bridge/test/seal.test.ts) tries what follows.

**Every value is filled up to 4 KB before it is sealed,** so what is stored doesn’t say how long it was. That is also the longest one.

Sealed along with it, in both halves, so that it can’t be moved: the installation, the stage, the plugin and the name, **and what it is for.** That is a digest of the addresses it may go to, how it is sent there, where it is tried, and what it signs or checks. Other words on the screen are no other use. So a value for Test is no use on Production, even if someone copies the row, and **one that was typed for one address opens for no other,** whoever says that it may. The call that brings a value also says for which pairing it is, and one for an earlier pairing isn’t taken. **What was taken stays good** when the two are paired again.

### What sealing in the browser does, and doesn’t

| Someone who | Can |
| --- | --- |
| Reads the admin’s database, backups, logs or disk, at any time | Not read it. It was never there in the clear |
| Has the admin’s login of an owner | Not read it. Replace or remove it, turn it on or off, and say yes to where one that is set as a file goes, out of what the site asks for. All of it is on record |
| **Controls the admin’s server while someone types** | **Catch it.** That server sends the page that does the sealing, and could send another |
| **Takes over the admin’s server later** | Not read one that was typed, and not have it sent anywhere but where it was typed for. Do what an owner can, and have it used at its own service by code that they publish. Catch the next one that someone types. **One that is [set as a file](#from-the-server-instead) they can have sent to an address of their own,** because nothing is sealed there, and an owner’s yes comes through that server |
| Reads the Bridge’s database or its backups | Not read it. The key isn’t in there |
| Changes that database | Not read one that was typed, and not have it sent elsewhere. One that is set as a file they can have sent elsewhere |
| Controls the Bridge’s server | Read it. The Bridge has to be able to use it |

So “the admin can’t read it back” is true for afterwards, and not for an admin server that is already in someone else’s hands. One that is [set as a file](#from-the-server-instead) never goes through that server, so it can’t be caught on the way. It has the other weakness, above. **Neither is better for everything.**

**Proposed fingerprint check, unavailable in the CLI and MCP.** Check authority for the selected stage and key under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). Read only cached public key fingerprints (SHA-256), their match status and freshness. Report missing or stale evidence and whether pairing is required. Only show metadata visible to the equivalent principal. It cannot detect a dishonest admin server. Keep private keys, service values and bootstrap tokens out of the response. Use the same authorized operation and generated permission matrix for people and programs. Expose request, condition and status to programs, with the same host proof for pairing and host custody of key material.

The existing status path is unsuitable for this check. `ready()` can establish the installation. `standing()` can call `pair()`, use the bootstrap token to prove the pairing, save peer identity and consume both bootstrap tokens during signed status exchange. Asking for the sealing key can also persist the first installation binding. A passive check must never do those things. Pairing needs its own explicit identity and target, fresh owner proof, durable audit and retry protection.

Browsers only do this on HTTPS and on the computer itself. Over plain HTTP from another computer the screen says so and doesn’t take a value.

## The Bridge’s own keys

Each stage makes its own at its first start, in its private folder, readable for its account only: for sealing, pairing, sessions and digests. The logins to the database lie there too. The key for visits to a private stage isn’t among them: [the admin makes that one](08a-stages.md), as today. They are never in the database, a backup, the admin or a release.

| What happens | Then |
| --- | --- |
| The folder is lost | Sealed values can’t be opened any more. Each one says **Enter it again**. The Bridge has to be paired again, its logins set again and members sign in again. No record is lost |
| A backup is restored | The same, unless the folder is still there. A copy that turns up elsewhere can’t use anyone’s accounts |
| Someone may have seen the folder | `wiblet bridge new-keys <stage>`. Values have to be typed again, and should be changed at their service first. New logins are written beside the old before the database gets them, and the old go last, so stopping halfway locks nobody out |

That a restore asks for the values again is on purpose. The other way would be a backup that holds the keys to everything.

## Changing one

**Without publishing.** A new value is typed and tried. If it works, it counts from then on. If it doesn’t, the old one stays and the screen says that the change isn’t finished.

- **Overlap:** where a service signs messages to us, both are believed for a day. Nobody is asked for how long. Then the old one is deleted. For calls we make, only the new one is used.
- **Every change has a number that rises,** from the admin’s database. The Bridge keeps the last one of each secret, also after a removal, and takes none that isn’t higher. So an earlier change that turns up again brings nothing back. After the admin’s database was put back from an earlier copy, `wiblet bridge go-on` lets go of what was on its way then, and the screen says what to enter again.
- **Remove it** queues a request. Once the stage removes the key, neither the current nor the previous key counts there. An offline stage may still hold both until it receives the request. For immediate revocation, end the key at the service.
- **A plugin that asks for another address needs the value again,** because the one that is there opens only for what it was typed for. If the plugin goes back to what it wanted before, that one counts again.
- **A stage never gets another’s by itself:** not by bringing work along, by a copy, by a restore or by “fill with examples”. An authorised owner, including Full Owner through MCP, must explicitly acknowledge the risk and securely re-enter the value for the selected destination. No stored value is read back.

## One key for several stages

**Owner decision, 25/12/2026 at 22:37 Sydney time.** Use separate credentials by default. An owner may explicitly enter the same external service key again for a named connection on another stage. Development could then change real Production orders or use up the account’s quota. The owner must acknowledge this risk before saving.

- The browser or protected client seals one entry for one destination. The admin records the reuse choice and sends the sealed value to that destination only. Neither the browser nor the server checks whether two entries match. Wiblet cannot detect an undeclared duplicate.
- No stage fetches or falls back to another stage’s key. Entry, replacement and removal are independent, even when a stage is offline. A provider that revokes the underlying credential can still affect every account using it.
- The override applies only to external service calls. Signing, verification, pairing, database and sealing credentials remain independent.
- Setup switches former group connections off. Unscoped queued operations are cancelled and their sealed payloads discarded. A restored old queue is checked again before delivery. The Bridge rejects old group policies and deliveries, and never uses previously shared entries for service calls, signing, verification or release readiness. An owner can replace or remove those entries locally.

## From the server instead

A server’s operator can supply a value as a file (`/run/secrets/…`, which Docker can do), under a name made of the stage, the plugin and the secret. Not in the environment: that can be read by any program of the same account for as long as the process runs. The screen shows **Set on the server**, and it can’t be changed there. It wins over a typed one, and the screen says that too. The Bridge doesn’t store it.

**It isn’t sealed, so it isn’t tied to an address.** It is used for what an owner said yes to last, and another address needs another yes. That yes comes through the admin’s server. So [whoever has taken that server over](#what-sealing-in-the-browser-does-and-doesnt) can say it for them, and have the value sent to an address of their own. A typed one has no such yes.

This is the pre-provisioned way that 07 lists. Making a value when something is published, the other way there, stays open. Nothing here needs it.

## What is on record

Who did what and when: allowed, typed, tried, replaced, removed, refused, explicit reuse requested, and that the server supplies it. Also on which day it was last used. **Never the value, its length, its last characters or a digest.** A digest of a short one can be guessed.

A draft-only agent cannot inspect or supply service credentials. Full Owner may manage the same references and perform the same secure input, replacement and removal operations as an owner. Use protected input outside prompts and logs. No caller may read a stored write-only value back.

## What this doesn’t protect from

- **Someone who controls the Bridge’s server.**
- **The plugin itself,** at the address it was allowed. It can’t see a mail key, but it can send mail with it.
- The service at the other end, and whoever has the value from somewhere else.
- **With Node instead of Docker,** the admin and the Bridge run as the same person on the computer. Each could read the other’s folder.
- **A browser that doesn’t keep the admin’s page apart from the frame that a site’s code runs in.** That code can’t get at a value while it is typed, because of [the browser’s wall](07c-compiler.md#the-two-walls). How well a browser holds that wall is up to the browser.

## What has to be shown

| Case | How |
| --- | --- |
| It can’t be read back | A known value typed on the real screen, then looked for in the admin’s database, logs, memory of requests, the release, the pages, the Bridge’s database, its backups, exports and every answer |
| The wrong stage, plugin or name | A sealed value moved in the database to each of these doesn’t open. One sent for an earlier pairing isn’t taken, and one that was taken still opens after pairing again |
| The admin’s server in other hands, later | With its own key: another address said yes to, published and tried, and the sealed value sent again for it. Nothing arrives there |
| An earlier change again | Refused, also after a removal |
| Publishing without one | Refused, with its name. The site stays as it is |
| Explicit reuse | One destination, acknowledgement of real effects, offline independence, separate rotations and removals, retirement of old group operations |
| Changing one | While a job uses the old one, with a new one that is wrong, and killed at each step |
| Restored | With and without the folder |
| Not leaked by an echo | A service that sends the value back, in the clear and encoded |
| Who may | Owner, editor, agent and nobody, on the screen and over HTTP |

Made-up secrets only.
