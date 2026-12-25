# 07b · Secrets on the Bridge

Design for [G3](07d-what-g3-builds.md), 25/12/2026. **Nothing of it is built.** The owner asked for it as a part of its own. Extends “Stage environment secrets” in [07](07-bridge.md#stage-environment-secrets), and [23](23-security.md).

**You type a key once for each stage. After that nobody can read it back, and only the plugin it was for can use it.**

## From a name to a call

1. **Live code names it.** A plugin says `mail.key`, what it is for, whether it can do without, and which address it goes to. So can the site’s own live code. *A page can’t:* what a page prints is public, so the compiler refuses a secret there.
2. **An owner allows it** for that plugin on that stage. The screen shows what it is for and where it goes.
3. **Someone with that right types the value,** under the stage it is for. It is sealed in their browser, and only that stage’s Bridge can open it.
4. **The Bridge tries it,** if the plugin says how, such as by asking the service who this is. The screen says **Works**, **Refused by the service** or **Not tried**.
5. **Publishing checks it.** If a release needs one that isn’t there, the switch is refused and the screen names it. One that the plugin can do without turns off only what needs it.

## Using one without seeing it

Code never gets the value. It asks Live to do something with it:

| It asks for | Live does |
| --- | --- |
| A request to an address, with this secret as a bearer token, a password or a header | Puts it in, sends the request, gives back the answer. Only over HTTPS, only to the address an owner allowed, and never along to where that one redirects |
| A signature | Signs, and gives back the signature |
| Whether a message from a service is really from it | Checks, and says yes or no |

Something that needs the value itself, such as a library with a protocol of its own, can’t be done this way. It waits until a plugin has a good reason, and would be a yes of its own.

The value is opened when it is needed and kept in Live’s memory only as long as that takes. It is in no log, error, job, release, export or answer. Live looks for it in what the service answered, as it is and in the usual encodings, and refuses to pass that on.

## How a value is sealed

**With what browsers and Node bring, and nothing of our own:** a new AES-256-GCM key for each value, and that key sealed with the stage’s RSA-OAEP key (3072 bits, SHA-256). It is the ordinary way to send something to one receiver. X25519 would be smaller, but isn’t in every browser we support.

Sealed along with it, so that it can’t be moved: the installation, the stage, the plugin and the name. A value for Test is no use on Production, even if someone copies the row. The call that brings a value also says for which pairing it is, and one for an earlier pairing isn’t taken. **What was taken stays good** when the two are paired again.

### What sealing in the browser does, and doesn’t

| Someone who | Can |
| --- | --- |
| Reads the admin’s database, backups, logs or disk, at any time | Not read it. It was never there in the clear |
| Has the admin’s login of an owner | Replace or remove it, which is on record. Not read it |
| **Controls the admin’s server while someone types** | **Catch it.** That server sends the page that does the sealing, and could send another |
| Reads the Bridge’s database or its backups | Not read it. The key isn’t in there |
| Controls the Bridge’s server | Read it. The Bridge has to be able to use it |

So “the admin can’t read it back” is true for afterwards, and not for an admin server that is already in someone else’s hands. For that case there is [the server’s own way in](#from-the-server-instead), where the admin takes no part. The screen shows a fingerprint of the stage’s key (SHA-256), and `wiblet bridge key <stage>` shows the same in the terminal. Comparing them finds a mix-up or a changed row in the admin’s database. **It doesn’t find an admin server that lies,** which can show one key and use another.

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

- **Overlap:** where a service signs messages to us, both are believed for a day, or for as long as someone sets. Then the old one is deleted. For calls we make, only the new one is used.
- **Remove now** ends it at once, without an overlap. What needs it stops and says so.
- A plugin that asks for another address needs a new yes, and the value isn’t used until then.
- **A stage never gets another’s by itself:** not by bringing work along, by a copy, by a restore or by “fill with examples”. Only a person can share one, as follows.

## One key for several stages

The owner wants Development to be able to use [the same keys as Production](07a-bridge-runtime.md#which-key-a-stage-uses). **The browser seals the value once for each stage that shares it,** when it is typed. Each stage then has its own sealed copy, and neither can open the other’s.

- **Picking “Same as Production” later asks for the value again.** Nobody can read the one that is there, and there is on purpose no call that has one Bridge hand a value to another: whoever took over the admin could ask for it with a key of their own.
- **A new value goes to every stage that shares it,** from one typing. If a Bridge can’t be reached, the admin keeps that stage’s sealed copy, which it can’t open, and hands it over later. Until then the screen says which stages have the new one and which still have the old one.
- **Remove now** asks whether for this stage or for all that share it.
- Only an owner, or someone they gave that right, can share a key or make a connection live. Both are on record.
- The record says that they were typed together. If someone types the same value twice by hand, nobody can tell.

## From the server instead

A server’s operator can supply a value as a file (`/run/secrets/…`, which Docker can do), under a name made of the stage, the plugin and the secret. Not in the environment: that can be read by any program of the same account for as long as the process runs. The screen shows **Set on the server**, and it can’t be changed there. It wins over a typed one, and the screen says that too. The Bridge doesn’t store it.

This is the pre-provisioned way that 07 lists. Making a value when something is published, the other way there, stays open. Nothing here needs it.

## What is on record

Who did what and when: allowed, typed, tried, replaced, removed, refused, and that the server supplies it. Also on which day it was last used. **Never the value, its length, its last characters or a digest.** A digest of a short one can be guessed.

An agent sees neither values nor names, and can’t type one.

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
| Publishing without one | Refused, with its name. The site stays as it is |
| Changing one | While a job uses the old one, with a new one that is wrong, and killed at each step |
| Restored | With and without the folder |
| Not leaked by an echo | A service that sends the value back, in the clear and encoded |
| Who may | Owner, editor, agent and nobody, on the screen and over HTTP |

Made-up secrets only.
