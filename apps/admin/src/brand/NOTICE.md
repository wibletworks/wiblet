# The Wiblet Works’ brand

**Everything in this folder but `at.ts` and `files.ts` belongs to The Wiblet Works.** Wiblet’s [software licence](../../../../LICENSE) doesn’t cover it, and no public licence is given for it. Ask before you reuse or redistribute it. [Who owns what](../../../../NOTICE.md) has the rest.

If you change Wiblet and give it to others under a name of your own, put your own marks here. The admin works with any files of the same names. The licence’s own terms still let you say truthfully where the code came from.

| Here | What it is | In the brand package |
| --- | --- | --- |
| `marks/` | The small mark for the sidebar and the tab, and the mark with the word for sign-in, by day and by night | `marks/` |
| `site/` | Icons for a tab and for a phone’s or a computer’s list of apps | `icons/site/` |
| `spots/` | Nine drawings for empty screens and first steps, by day and by night | `art/spots/` |
| `crew/` | The six Wiblets at work, for empty screens that fill the page and for the guides’ site, by day and by night | `art/crew/` |
| `scenes/` | The press at work, for the first screen of a new installation, by day and by night | `art/scenes/` |
| `icons.ts` | The 30 interface icons | `icons/ui/` |
| `at.ts`, `files.ts` | Wiblet’s own code, which gives the rest out. Under the software licence | |

**This is version 2.0 of the brand, December 2026.** The drawings are written as code, with AI help, and are not traced from anything.

## Use it

- [Which icon and which drawing go where](../../ui-guide.md#icons-and-drawings), for anyone who builds a screen.
- **Never in a customer’s site**, by default or otherwise. No worker and no drawing beside trouble, payment, permission, security or deleting.
- The server gives out what is in the five folders at `/workbench/brand/`, from this computer. Nothing is fetched from elsewhere. A drawing is asked for only when its screen is shown.

## Take a new version

From the repository root, with the package unpacked somewhere:

```sh
node tools/take-brand.mjs <its folder>
pnpm --filter @wiblet-internal/admin test
```

It copies only what is used here, and leaves out what was added to the files when the package was passed on, such as a signed record of where they came from, which can be five times the size of a drawing. The drawings themselves stay as they are. The first check in `test/brand.test.ts` then fails and prints the new sum. Look at every drawing that changed, put the sum in the check, and change the version above. An icon or a drawing with a new name needs its line in the guide.
