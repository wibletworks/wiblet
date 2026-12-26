# Sign in from a terminal

This is the trusted host that [session.mjs](../developer-cli/session.mjs) asks for: a browser sign-in, the operating system’s credential store and one checked connection. It’s private and not published. Use synthetic installations only.

## Where the sign-in is kept

[vault.mjs](vault.mjs) puts the sign-in in macOS Keychain through `/usr/bin/security`, or in the Linux Secret Service (GNOME Keyring, KWallet) through `/usr/bin/secret-tool`. There is no plain file to fall back to. Windows, a missing tool, a locked store or a dismissed prompt stop the command.

- The secret goes to the helper on standard input, never in its command line, a file, a log or an environment variable.
- `compareAndSwap` holds one SQLite lock per account while it reads, compares, writes and reads back. If the process dies, its lock goes with it. A second command waits up to ten seconds, then fails without changing anything.
- `~/.wiblet-connect` holds profiles and the empty lock file. It must belong to you with mode 0700. The path comes from the account record, not `HOME`.
- **Limit:** any program running as you can ask Keychain or the Secret Service for this item. The store protects it from other accounts and from someone reading the disk, not from your own programs. That’s one reason a sign-in lasts five minutes at most.
- **Limit:** the Secret Service gives the same answer for “not there” and “you dismissed the unlock prompt”. Sign-out can then say you’re signed out while the item stays until it expires.
- A Keychain entry over 4,095 characters is refused, because `security -i` cuts longer lines.

## The browser and the network

[listener.mjs](listener.mjs) opens the exact loopback address the client is registered with, on a free port, before the browser starts. For `localhost` it holds the port on both 127.0.0.1 and ::1. [callbackGuard](../cli-release/host.mjs) takes one answer that matches this sign-in. Anything else gets a fixed page that repeats nothing. The port closes on success, refusal, Ctrl+C, an error or after five minutes.

[browser.mjs](browser.mjs) opens the approval address with the system’s own opener and always prints it too. The address holds no secret: its code is useless without the verifier, which stays in this process.

[exchange.mjs](exchange.mjs) reaches one HTTPS origin. It checks certificates against Node’s own list, plus the profile’s `ca` if there is one. It ignores proxy and certificate environment variables, never follows a redirect, drops cookies and stops after 30 seconds or 4 MiB. **Limit:** it can’t go through a company proxy.

## Install it and sign in

You need Node 24, and a client registered for this installation. From a reviewed checkout, build the package into a new folder, then install it into another:

```sh
node tools/cli-connect/pack.mjs ../connect-package
mkdir ../connect && cd ../connect && npm init -y
npm install --ignore-scripts ../connect-package/wiblet-connect-rehearsal-0.0.1.tgz
```

The package carries [npm-shrinkwrap.json](npm-shrinkwrap.json), so npm fetches the exact MCP client and dependencies checked here, by hash. The build prints the package’s own hash. It’s unsigned: compare the hash with one from the person who reviewed it.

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
npx --no-install wiblet-connect profile add museum profile.json
npx --no-install wiblet-connect --profile museum doctor
npx --no-install wiblet-connect --profile museum auth login
npx --no-install wiblet-connect --profile museum whoami
npx --no-install wiblet-connect --profile museum mcp list
npx --no-install wiblet-connect --profile museum auth logout
```

Every command names its profile. Nothing is read from the current folder. `profile add` never replaces a profile: to change one, sign out, delete its file in `~/.wiblet-connect/profiles` and add it again. The installation and site in a profile are what you typed. `source inspect` is the command that checks the site against the server.

Add `--json` for one line in the format of `wiblet-dev`. Exit codes: 0 done, 2 usage or profile, 3 refused, 4 unavailable, 5 cancelled.

### On a computer you reach over SSH

`auth login --no-browser` prints the approval address and an `ssh -L` command. Run that command on the computer with the browser, then open the address there. The other computer still needs a credential store that is unlocked. A bare server usually has none, and then the command stops.

There is no device code to type in: Wiblet’s sign-in service doesn’t offer that yet.

### When something fails

| You see | Do this |
| --- | --- |
| Exit 3 | The five minutes are over, you’re already signed in, or access was ended. Try `auth status`, then sign in again or look under Agents. |
| Exit 4 | Run `doctor`. If it passes, check that Keychain or your keyring is unlocked and that `~/.wiblet-connect` is yours with mode 0700. |
| Exit 5 | You or the approval page cancelled. Nothing was saved. |

`auth logout` removes the sign-in from this computer. It doesn’t end the agent’s access: do that under Agents.

An SDK can wrap a refusal from `session.mjs`, which then reports `unavailable`. [connect.mjs](connect.mjs) watches for the server’s 401 or 403 and reports `denied` instead.

## Run the checks

```sh
cd tools/cli-connect && node --test *.test.mjs
```

This needs Node 24 and OpenSSL. It skips the real credential store, and the ::1 cases on a computer without IPv6. `WIBLET_CONNECT_STORE=keychain` or `secret-service` requires them all. The Keychain check makes and deletes its own keychain.

`node tools/cli-connect/installed.check.mjs <path to wiblet-connect>` runs the installed command in separate processes against Wiblet’s own sign-in code over TLS, with the real store. It needs the workspace installed, and it writes to the account’s own `~/.wiblet-connect` and store. Use a throwaway account: it stops if that folder exists.

[The workflow](../../.github/workflows/cli-connect.yml) does both on Linux and macOS whenever these files or the sign-in code change. It stands in for the browser and the person. No real browser, installed Wiblet or SSH connection is part of these checks.
