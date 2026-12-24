# G1A · Session with a new developer

About 30 minutes, with one person who writes TypeScript or JavaScript and has never seen this repository. You watch. **Don’t explain or point.** After five minutes without progress, give the next step and write down that you did.

## Before they arrive

On a computer with Docker, or with Node 24 and pnpm 12.30.1, get a fresh copy of the repository. Do the one step that needs a network, `docker compose build` or `pnpm install --frozen-lockfile --ignore-scripts`. Then turn the network off if you can, and note whether you did. Open nothing for them except [the project’s guide](../../../projects/gallery/README.md).

## Read this out

> This folder is a small gallery’s website. Follow its guide to see it, change it and build it. Please say what you’re thinking. We’re testing the guide and the messages, not you.

| | Say or do | Write down |
| --- | --- | --- |
| 1 | “Get the site on screen.” | Time to the first page. Every command that failed |
| 2 | “Change the title of one exhibition, and one colour.” | Did they find the fixture and the component? Did the page follow? |
| 3 | “Check it, then build it.” | Can they say what a fixture build is for, and that it can’t be published? |
| 4 | Ask them to look away. Close the guide. In `template/components/cover.ts`, change `./marks.ts` to `../marks.ts`, and save. The guide explains a different mistake, so this one is new to them. “Something is broken. Find out what, and mend it.” | Where they look first. Time until they name the cause. Time until it’s mended. Did they restart anything? |
| 5 | Look away again. In `template/components/cover.ts`, add `import 'react';` as the first line. “And now?” | Do they learn from the message that packages aren’t available? |
| 6 | “Would a visitor have seen either of those?” | Their exact words. The preview kept its last working page and said **Out of date** |

## Record this

One row for each step: done alone, done with help or not done, the time, and the message that helped or misled. Then the commit, the date, the operating system, Docker or Node, and whether the network was off.

**It passes** if they do 1 to 3 with the guide alone, and name the file, the line and the cause in step 4 from the message, without the guide or you. Otherwise change the message or the guide before the next person.

To clear up, stop the preview and run `git checkout projects/gallery`.
