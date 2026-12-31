# Security

**Please don’t open an issue about a security problem,** because everyone can read those.

Report it in private on GitHub: open [Security and quality](https://github.com/wibletworks/wiblet/security) in this repository and press **Report a vulnerability**. Only the people who look after Wiblet see it. Say what someone could do with it, and how to make it happen. Leave out other people’s data.

This is an alpha from a small team, so there’s no promise about how fast an answer comes. Fixes go in the newest version only.

## What counts

- Someone gets in without an account, or does more than their account, agent or token is allowed to.
- A visitor sees a draft, a secret or somebody else’s answers, or takes the website down.
- One website’s admin can be made to act for somebody else.

## What’s meant to be that way

- **A website’s code and its plugins are trusted.** They run inside the website, and can read its settings and reach what the server can. Only connect a repository whose authors you trust.
- **An agent stays connected** until someone removes it in the admin, under **Settings**, **Agents**.
- **On your own computer,** an agent that may edit can add a picture from anywhere on it. On a server it can’t.
- **A script can send a form** without a browser. There’s a limit on how often.
