# Phone controls

An example of [a program that reports on copies](../../internal/publishing/README.md#reports-by-a-program-of-your-own) before they go out. It opens each page that a copy would change, 390 pixels wide, and says which link, button or field is cut off or lies off the side. Until it has said that nothing is, Production waits.

It is no part of Wiblet and nothing in Wiblet needs it. **It uses a browser you already have,** through a folder with [Playwright](https://playwright.dev) in its `node_modules`, as [the browser checks here](../../apps/server/README.md) do. It adds no package to this repository and downloads nothing.

## Run it

You need an installation [with stages](../../docs/setup.md#three-stages) that runs with Node or Docker, and Node 24 for this program.

```sh
wiblet runner phone-controls                     # shows a token, once
wiblet stage production needs phone-controls 1   # from now on Production waits for it
```

```sh
export WIBLET_RUNNER_TOKEN=…                     # the token
export WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright
node tools/phone-controls/phone-controls.mts     # looks every ten seconds. Stop it with Ctrl+C
```

| Word after it | Does |
| --- | --- |
| `once` | Looks at every copy that waits, and stops |
| `again` | The same, and also at copies that failed before. If one passes this time it becomes unstable and still can’t go out |

`WIBLET_URL` is where Wiblet answers, if not at `http://127.0.0.1:4320`. It has to be the address that Wiblet gives, so not `localhost`.

**While it doesn’t run, nothing can go out on Production,** urgent corrections included. To go on without it, run `wiblet stage production needs-nothing`. To take its access away, run `wiblet runner phone-controls remove`.

## What it says

| It says | Means |
| --- | --- |
| `c-7: passed, 3 pages` | Nothing was cut off. The copy can go out |
| `c-7: failed. /visit: “Book” is cut off on the right` | The copy is held, and its screen says the same |
| `c-7: couldn’t be looked at, so nothing is reported` | The browser had trouble. That is never called a fault of the site. It tries again |
| `c-7: not reported, because it or the rules changed meanwhile` | It looks again next time, if the copy still waits |
| `production needs version 2 of this check` | This program is an older or newer one than the stage asks for |
| `Wiblet doesn’t take this token` | It was removed, or mistyped. The program stops |
| `Wiblet doesn’t answer` | For over a minute. The program stops. Start it again |

## What counts as cut off

- **Looked at:** links, buttons, fields, `summary`, and whatever has the role of a link or button. Its box and its words, against the sides of the screen and everything around it that hides what doesn’t fit.
- **Not a fault:** what a person can move into sight in a part that scrolls by itself, what ends in three dots, and what is hidden, such as a link for the keyboard off to the left.
- **Not found:** a control that is wholly out of sight in a part that hides it, because that can be a closed menu. One that lies under another. One that only shows after a press. Anything at another width, turned sideways, with larger text or in another browser than Chromium. Words that aren’t in a control.

It is a check of one thing, not of whether a page is good on a phone.

## Write another

Copy [`phone-controls.mts`](phone-controls.mts) and change `CHECK`, `VERSION` and `lookWith`. `desk` and `round` do the talking. A name is one check, so each needs its own runner. **Raise `VERSION` whenever it would judge a page differently,** and tell the stage: reports by the older version stop counting then. Throw when it can’t look. An empty list says that it looked and found nothing.

The pages it reads aren’t public yet. Don’t send them anywhere.

## What was tried

`node --test apps/server/test/phone-controls.test.ts` has it talk to the real server and PostgreSQL, with a stand-in for the browser: a lost answer, a browser that stops, rules that change while it looks, another version and a removed token. What it finds in a page is tried in Chromium by [`phone-controls.check.ts`](../../apps/server/browser/phone-controls.check.ts), which `pnpm test:journey` runs. **That one has not been run where this was written,** because there was no browser there. So until it has passed on GitHub, nobody has seen this find a control. It wasn’t tried on a real phone, with Docker, or on the pages of a large site.
