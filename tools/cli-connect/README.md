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
