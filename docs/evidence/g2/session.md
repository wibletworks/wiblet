# G2 · Session with someone new

15 to 20 minutes, with one person who has never used Wiblet, or has only done [the G1B session](../g1b/session.md). You watch. **Don’t explain, point or correct.** If they are stuck for two minutes, give the next step and write down that you did.

Go through this once yourself first. An automated check has done a journey much like it, in Chromium, and that doesn’t stand in for this.

## Before they arrive

**Keep it apart from a Wiblet you use yourself.** Every checkout on a computer shares the same containers and volumes, unless they get another name, and the images even then. So stop yours first, with `docker compose stop` in its folder. Then open a new terminal for the session, use only that one, and begin in a checkout of its own:

```sh
export COMPOSE_PROJECT_NAME=wiblet-session
```

Make a new installation there, [set up with Docker](../../setup.md#start-it-with-docker) and claimed as **Jo**, with the gallery imported. Then:

```sh
docker compose exec wiblet wiblet stages solo
printf '\nCOMPOSE_PROFILES=stages\n' >> .env
docker compose up -d
```

1. Make an exhibition called **Paper weather**, open from 6 March to 16 May 2027, in the room **Upper loft**, with a sentence about it. Publish it on Test site and bring it to Production.
2. Change its room to **Rope room** and publish that on **Test site only**.
3. Leave Jo signed in, on the list of exhibitions, in a wide window. Have Test site and Production open in two more tabs, in no order, with nothing said about which is which. Open Test site last, just before they come: it closes after 15 minutes, and when something newer goes out there. If they meet **This site is private**, write down whether they find the way back, at **Releases**, by themselves.
4. Have [the user guide](../../user-guide.md) open for them to use whenever they like.
5. Ask if you may take notes, and record the screen if they agree. Use no real names in the notes. Keep recordings out of Git.

## Read this out

> You’re Jo, who looks after a small gallery’s website. Changes are tried on a test site before the public sees them. Please say what you’re thinking as you go. We’re testing the software, not you.

| | Say | Write down |
| --- | --- | --- |
| 1 | “Someone rings and asks which room Paper weather is in. What does the public website say?” It says Upper loft | Where they look first. Do they take Test site for the public one? How do they decide? |
| 2 | “The new room is right. Put it on the public website.” | Do they find how without help? Before the last press, ask: “What will change there, and what won’t?” Time to the end |
| 3 | “How do you know that visitors have it?” | What they point at |
| 4 | “On the public website it closes on the wrong day. It should be 23 May. The test site can wait. Correct it now.” | Do they change Production alone? Ask: “What does the test site say now?” It still says 16 May |
| 5 | “Someone wants to try 30 May, and a new first sentence. Put both on the test site only.” | Do they notice which stage they are on? Is Production still 23 May? |
| 6 | “The new sentence is good. Move the test site’s work to the public website, but visitors keep 23 May.” | When it asks them to choose, can they say whose value is whose, and what happens to the other one? Does Production end with the new sentence and 23 May? |

Step 6 has two dates that were both changed since step 2, so it can’t go on without a choice.

## Ask at the end

1. “Which of the three do visitors see?”
2. “If you change something in the editor now, who sees it?” The answer is nobody, until it is published somewhere.
3. “When were you least sure what would happen?”
4. “Is there anything you’d be afraid to press?”

## Record this

One row for each step: done alone, done with help or not done, the time, and their words where they were wrong or unsure. Then:

- the commit, the date, the computer, the browser and the window size
- the releases of each stage at the end, from its history
- anything you had to repair by hand

**It passes** if they do 2, 4 and 6 with the guide alone, answer step 1 and the first two closing questions correctly, and nothing reaches Production that they didn’t mean to put there. **Stop** if a correction on Production is lost, if a private stage opens for a stranger, or if they are told that visitors have something they don’t. Otherwise write down what misled them and fix that before the next person. One person is not enough to call it easy.

To clear up, use that same terminal. Check that `echo $COMPOSE_PROJECT_NAME` says `wiblet-session`, then run `docker compose down --volumes`. It deletes that installation. **Without that name it would delete the one you use yourself.**

To use your own again, open another terminal in its folder and run `docker compose build`, then `docker compose up -d`. Build first: the session’s Wiblet has taken the place of yours under the same image name, and `up` alone would start that one on your content.
