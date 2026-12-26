# Sign in from a terminal

This is the trusted host that [session.mjs](../developer-cli/session.mjs) asks for: a browser sign-in, the operating system’s credential store and one checked connection. It’s private and not published. Use synthetic installations only.

## Where the sign-in is kept

[vault.mjs](vault.mjs) puts the sign-in in macOS Keychain through `/usr/bin/security`, or in the Linux Secret Service (GNOME Keyring, KWallet) through `/usr/bin/secret-tool`. There is no plain file to fall back to. Windows, a missing tool, a locked store or a dismissed prompt stop the command.

- The secret goes to the helper on standard input, never in its command line, a file or an environment variable. Nothing here logs it. Don’t set `NODE_DEBUG`: Node then prints what it sends to helpers.
- `compareAndSwap` holds one SQLite lock per account while it reads, compares, writes and reads back. If the process dies, its lock goes with it. A second command waits up to ten seconds, then fails without changing anything.
- `~/.wiblet-connect` holds profiles and the empty lock file. It must belong to you with mode 0700. The path comes from the account record, not `HOME`.
- **Limit:** any program running as you can ask Keychain or the Secret Service for this item. The store protects it from other accounts and from someone reading the disk, not from your own programs. `auth logout` ends the sign-in at the server too.
- The Secret Service gives the same answer for a missing item and a locked one. A second question tells them apart, so a locked keyring stops the command instead of looking signed out.
- A Keychain entry over 4,095 characters is refused, because `security -i` cuts longer lines.

## The browser and the network

[listener.mjs](listener.mjs) opens the exact loopback address the client is registered with, on a free port, before the browser starts. For `localhost` it holds the port on both 127.0.0.1 and ::1. [callbackGuard](../cli-release/host.mjs) takes one answer that matches this sign-in. Anything else gets a fixed page that repeats nothing. The port closes on success, an error from the approval page, Ctrl+C or after five minutes.

[browser.mjs](browser.mjs) opens the approval address with the system’s own opener and always prints it too. The address can’t give anyone your sign-in: its code is useless without the verifier, which stays in this process.

**Limit:** while the opener starts, other people on the same computer can see the address in its command line. One of them could approve it with their own Wiblet account, or end your attempt. You would then be signed in with their access. On a shared computer, use `--no-browser` and keep the terminal private.

[exchange.mjs](exchange.mjs) reaches one HTTPS origin. It checks certificates against Node’s own list, plus the profile’s `ca` if there is one. It ignores proxy and certificate environment variables, never follows a redirect, drops cookies and stops after 30 seconds or 4 MiB. **Limit:** it can’t go through a company proxy.

## Staying signed in

An access token lasts five minutes. From 30 seconds before the end, the next command swaps the saved refresh token for a new pair, with no browser. This goes on until you sign out, the agent’s access ends or 30 days pass without a command. Never expires is about the agent’s access. It doesn’t change these limits.

A refresh token works once. If a spent one is sent, the server ends **every** connection of that person and client. So [session.mjs](../developer-cli/session.mjs) works in this order:

1. It checks that the server answers. If not, nothing changes and you can try again.
2. It swaps the saved sign-in for a note that a renewal is running. Only the command whose swap succeeds has the token. Others wait for its result.
3. It sends the token once and saves the new pair. If no usable answer comes back, or the server is too busy (429), it keeps nothing and never sends that token again. You then sign in through the browser.

If the command dies during step 3, the note runs out after a minute. If you sign out during step 3, the new pair is given back to the server and not saved. Ctrl+C waits for step 3 to finish. If the credential store itself fails while saving, the pair isn’t given back, because it may have been saved. Each request still passes the server’s own checks of the grant, so ending access under Agents works at once.

**Limit:** don’t restore an older copy of your keychain, keyring or whole computer and then use an old sign-in. The copy can hold a spent token. Run `auth logout` before a backup you plan to restore. After a restore, delete the item called `wiblet-connect` (Keychain) or “Wiblet sign-in” (Linux) in your system’s password app, then sign in again.

## Install it and sign in

You need Node 24, npm, and a client registered for this installation. From a reviewed checkout, name a folder that doesn’t exist yet:

```sh
node tools/cli-connect/install.mjs ../connect
cd ../connect
```

[install.mjs](install.mjs) copies ten source files and runs `npm ci` with [package-lock.json](package-lock.json). npm fetches the exact MCP client and dependencies checked here, by hash, and runs no install scripts. If anything fails, the folder is removed. To update, install a newer reviewed checkout into another folder. Profiles stay. Don’t turn this into a tarball: npm ignores the lock file of a package installed from one.

Copy the values from **Agents** in the Workbench into a file outside any project:

```json
{
  "origin": "https://management.example",
  "clientId": "registered-client",
  "callback": "http://127.0.0.1/callback",
  "installation": "local",
  "workspace": "main",
  "site": "museum",
  "stage": "test"
}
```

`ca` is optional: one PEM certificate authority, for an installation with a private one. Stages are `dev` and `test`. Live is refused.

```sh
./wiblet-connect profile add museum profile.json
./wiblet-connect --profile museum doctor
./wiblet-connect --profile museum auth login
./wiblet-connect --profile museum whoami
./wiblet-connect --profile museum mcp list
./wiblet-connect --profile museum auth logout
```

Every command names its profile. Nothing is read from the current folder. `profile add` never replaces a profile: to change one, sign out, delete its file in `~/.wiblet-connect/profiles` and add it again. The installation and site in a profile are what you typed. `source inspect` is the command that checks the site against the server.

Add `--json` for one line in the format of `wiblet-dev`. Exit codes: 0 done, 2 usage or profile, 3 refused, 4 unavailable, 5 cancelled.

### On a computer you reach over SSH

`auth login --no-browser` prints the approval address and an `ssh -L` command. Run that command on the computer with the browser, then open the address there. The other computer still needs a credential store that is unlocked. A bare server usually has none, and then the command stops.

There is no device code to type in: Wiblet’s sign-in service doesn’t offer that yet.

### When something fails

| You see | Do this |
| --- | --- |
| Exit 3 | You aren’t signed in, you’re already signed in, a renewal was lost, or access was ended. Look under Agents, run `auth logout`, then sign in again. |
| Exit 4 | Run `doctor`. If it passes, check that Keychain or your keyring is unlocked and that `~/.wiblet-connect` is yours with mode 0700. |
| Exit 5 | You or the approval page cancelled. After Ctrl+C late in a sign-in, use `auth status` to see whether it was saved. |

`auth logout` removes the sign-in from this computer and then ends it at the server. If the server can’t be reached it says so, and that sign-in runs out by itself within 30 days. It doesn’t end the agent’s access: do that under Agents.

Ended access gives exit 3 because [session.mjs](../developer-cli/session.mjs) remembers the server’s own 401 or 403. The installed check ends access and expects that code.

## Run the checks

```sh
cd tools/cli-connect && node --test *.test.mjs
```

This needs Node 24 and OpenSSL. It skips the real credential store, and the ::1 cases on a computer without IPv6. `WIBLET_CONNECT_STORE=keychain` or `secret-service` requires them all. The Keychain check makes its own keychain in a temporary folder, and deletes the keychain before the folder.

`node tools/cli-connect/installed.check.mjs <the installed folder>/wiblet-connect` runs the installed command in separate processes against Wiblet’s own sign-in code over TLS, with the real store. It needs the workspace installed, and it writes to the account’s own `~/.wiblet-connect` and store. Use a throwaway account: it stops if that folder exists.

`node tools/cli-connect/renewal.check.mjs <the installed folder>` checks renewal against the same sign-in code in memory: many commands at once, lost answers, a failing store, ended access, a dead process and sign-out during a renewal. A second connection of the same client must still work after each one.

[The workflow](../../.github/workflows/cli-connect.yml) does all of this on Linux and macOS whenever these files or the sign-in code change. It stands in for the browser and the person. No real browser, installed Wiblet or SSH connection is part of these checks.
