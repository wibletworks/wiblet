# 07b · Secrets on the Bridge

Design for [G3](07d-what-g3-builds.md), 25/12/2026. **Built so far: [the Bridge’s side](../../apps/bridge/README.md#secrets) and [the admin server’s](../../apps/server/README.md#keys-for-services),** without a screen, and nothing asks for one. The owner asked for it as a part of its own. Extends “Stage environment secrets” in [07](07-bridge.md#stage-environment-secrets), and [23](23-security.md).

**You type a key once for each stage. After that nobody can read it back, and only the plugin it was for can use it.**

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
| Has the admin’s login of an owner | Not read it. Replace or remove it, turn it on or off, and say yes to where one that is set as a file goes, out of what the site asks for. Guess at Production’s, [five times an hour](#one-key-for-several-stages). All of it is on record |
| **Controls the admin’s server while someone types** | **Catch it.** That server sends the page that does the sealing, and could send another |
| **Takes over the admin’s server later** | Not read one that was typed, and not have it sent anywhere but where it was typed for. Do what an owner can, and have it used at its own service by code that they publish. Catch the next one that someone types. **One that is [set as a file](#from-the-server-instead) they can have sent to an address of their own,** because nothing is sealed there, and an owner’s yes comes through that server |
| Reads the Bridge’s database or its backups | Not read it. The key isn’t in there |
| Changes that database | Not read one that was typed, and not have it sent elsewhere. One that is set as a file they can have sent elsewhere |
| Controls the Bridge’s server | Read it. The Bridge has to be able to use it |

So “the admin can’t read it back” is true for afterwards, and not for an admin server that is already in someone else’s hands. One that is [set as a file](#from-the-server-instead) never goes through that server, so it can’t be caught on the way. It has the other weakness, above. **Neither is better for everything.**

`wiblet bridge key <stage>` shows the fingerprint of the stage’s key (SHA-256), and whether the admin’s database has the same one. That finds a mix-up or a changed row. **It doesn’t find an admin server that lies.** The screen says nothing of keys that seal, fingerprints or the Bridge. The owner’s rule is that the Bridge is put together in the background: people are asked which key, which stage uses it, and on or off.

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
- **Remove it** ends it at once, without an overlap. What needs it stops and says so.
- **A plugin that asks for another address needs the value again,** because the one that is there opens only for what it was typed for. If the plugin goes back to what it wanted before, that one counts again.
- **A stage never gets another’s by itself:** not by bringing work along, by a copy, by a restore or by “fill with examples”. Only a person can share one, as follows.

## One key for several stages

The owner wants Development to be able to use [the same keys as Production](07a-bridge-runtime.md#which-key-a-stage-uses). **The browser seals the value once for each stage that shares it,** when it is typed. Each stage then has its own sealed copy, and neither can open the other’s.

- **Picking “Same as Production” asks for the key once, and never changes Production’s.** What was typed goes sealed to Production, which compares it in constant time with the one that it uses, and says yes or no. Only on yes does the stage get its copy. On no, or if Production doesn’t answer now, nothing is changed anywhere. So a slip of the hand for Development can’t reach Production.
- **That is a place to guess,** also for whoever has the admin’s server. So each comparison is on record, and after five wrong ones in an hour Production compares no more for that secret, whoever asks.
- **Nobody can read the one that is there,** and there is on purpose no call that has one Bridge hand a value to another: whoever took over the admin could ask for it with a key of their own.
- **Production’s key is changed only on Production’s own row.** It says beforehand which other stages use the same one, and one typing goes to all of them. Which ones is fixed when the window opens. If that changed meanwhile, nothing is done.
- **A stage that doesn’t run gets its copy when it runs again.** The admin keeps it until then and can’t open it. The screen says which stages have the new one. If whoever typed it doesn’t own the site any more by then, it isn’t used.
- **Remove it,** on Production, asks whether for Production or for all that use the same one.
- Only an owner, or someone they gave that right, can share a key or make a connection live. Both are on record.

## From the server instead

A server’s operator can supply a value as a file (`/run/secrets/…`, which Docker can do), under a name made of the stage, the plugin and the secret. Not in the environment: that can be read by any program of the same account for as long as the process runs. The screen shows **Set on the server**, and it can’t be changed there. It wins over a typed one, and the screen says that too. The Bridge doesn’t store it.

**It isn’t sealed, so it isn’t tied to an address.** It is used for what an owner said yes to last, and another address needs another yes. That yes comes through the admin’s server. So [whoever has taken that server over](#what-sealing-in-the-browser-does-and-doesnt) can say it for them, and have the value sent to an address of their own. A typed one has no such yes.

This is the pre-provisioned way that 07 lists. Making a value when something is published, the other way there, stays open. Nothing here needs it.

## What is on record

Who did what and when: allowed, typed, tried, replaced, removed, refused, compared with Production’s, and that the server supplies it. Also on which day it was last used. **Never the value, its length, its last characters or a digest.** A digest of a short one can be guessed.

An agent sees neither values nor names, and can’t type one.

## What this doesn’t protect from

- **Someone who controls the Bridge’s server.**
- **The plugin itself,** at the address it was allowed. It can’t see a mail key, but it can send mail with it.
- The service at the other end, and whoever has the value from somewhere else.
- **With Node instead of Docker,** the admin and the Bridge run as the same person on the computer. Each could read the other’s folder.
- **A site’s code that runs in the admin’s own page.** It does today, and could read a value while it is typed. [The browser’s wall](07c-compiler.md#what-runs-where) has to be there before this is.

## What has to be shown

| Case | How |
| --- | --- |
| It can’t be read back | A known value typed on the real screen, then looked for in the admin’s database, logs, memory of requests, the release, the pages, the Bridge’s database, its backups, exports and every answer |
| The wrong stage, plugin or name | A sealed value moved in the database to each of these doesn’t open. One sent for an earlier pairing isn’t taken, and one that was taken still opens after pairing again |
| The admin’s server in other hands, later | With its own key: another address said yes to, published and tried, and the sealed value sent again for it. Nothing arrives there |
| An earlier change again | Refused, also after a removal |
| Publishing without one | Refused, with its name. The site stays as it is |
| Same as Production | The right one, a wrong one, one too many, and with Production away. Nothing of Production’s changes in any of them |
| Changing one | While a job uses the old one, with a new one that is wrong, and killed at each step |
| Restored | With and without the folder |
| Not leaked by an echo | A service that sends the value back, in the clear and encoded |
| Who may | Owner, editor, agent and nobody, on the screen and over HTTP |

Made-up secrets only.
