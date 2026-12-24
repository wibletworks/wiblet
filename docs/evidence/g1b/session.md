# G1B · Session with someone new

About 40 minutes, with one person who has never used Wiblet. You watch. **Don’t explain, point or correct.** If they are stuck for two minutes, give the next step and write down that you did.

## Before they arrive

Use a fresh checkout [set up as the server guide says](../../../apps/server/README.md#run-it), then:

```sh
pnpm local:fixture
pnpm local:publishing team example
pnpm local:site    # leave running
pnpm local         # in another terminal
```

1. Open `http://127.0.0.1:4320/workbench/` in two browser profiles. Sign in to one with `.wiblet-local/fixture-login.json` (Jo) and the other with `.wiblet-local/colleague-login.json` (Kit). They don’t see the passwords.
2. Open `http://127.0.0.1:4321/exhibitions` in a third window, called **the public site**.
3. Have [the release guide](../../../apps/admin/releases.md) and [the Workbench guide](../../../apps/admin/README.md#use-it) open for them to use whenever they like.
4. Ask if you may take notes, and record the screen if they agree. Use no real names in the notes. Keep recordings out of Git.

## Read this out

> You’re Jo, who edits a small gallery’s website. Kit checks things before they go public. Please say what you’re thinking as you go. We’re testing the software, not you.

| | Say | Write down |
| --- | --- | --- |
| 1 | “Tides opens on the wrong date. It should be 12 February 2027. Change it.” | Time to **Saved to draft**. Ask: “What do visitors see now?” |
| 2 | “Someone else is still working on Tides. Get only the date to Kit for approval.” | Did anything else get ticked? Ask: “What will change, and what won’t?” |
| 3 | “Now be Kit, in the other window. Decide if it’s right, and put it on the public site.” | Did they find the copy without help? Did they compare before approving? Time from opening the copy to **Published and checked** |
| 4 | “Is it public? How do you know?” | Where they look first |
| 5 | “As Jo, change the date again to 1 March, but leave it there.” | Ask: “What is public, and what is only yours?” |
| 6 | Press Ctrl+C in the `pnpm local` terminal. “The editing side is broken. Can visitors still see Banks?” | They open a page nobody has opened yet. Does it load? |
| 7 | Start `pnpm local` again. “The first date was right after all. Put the site back.” | Do they expect to need approval? Is the 1 March draft still there afterwards? |

Steps 3 and 7 need both windows. They do both parts themselves, so you see whether the handover is clear.

## Ask at the end

1. “What’s the difference between saved, approved and published?”
2. “When were you least sure what would happen?”
3. “Is there anything you’d be afraid to press?”

## Record this

One row for each step: done alone, done with help or not done, the time, and their words where they were wrong or unsure. Then:

- the commit, the date, the computer and the browser
- the releases they made, from **Releases of Test site**, and the number at the end of each copy’s address
- anything you had to repair by hand, which [stops the gate](../../roadmap.md#g1b--review-publication-and-recovery)

**It passes** if they do 1 to 7 with the guides alone, answer steps 2 and 5 and the first closing question correctly, and nothing goes public that they didn’t mean to publish. Otherwise write down what misled them and fix that before the next person. One person is not enough to call it easy.

To clear up, stop both programs. The next session needs a new checkout, because the example isn’t added twice.
