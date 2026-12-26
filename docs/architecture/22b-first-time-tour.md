# 22b · The first look round

Design, 26/12/2026. Asked for by the owner that day: a short tour for every new user, invited editors too, apart from setting an installation up. **Built.** Follows [22a · The first launch](22a-first-launch.md) and extends [24 · Admin and preview editing](24-admin.md).

**Setting up belongs to an installation and happens once. Finding one’s way belongs to a person, and each has their own.** The owner’s code, the site’s source and the first steps on Home stay as [22a](22a-first-launch.md) has them. The tour begins only once there is a site, and it is the same for whoever set it up and for someone invited a year later.

## What someone goes through

1. On **Home** a card in the corner asks **Take a look round?** It asks only there, until they choose.
2. **Show me round** begins it. **Not now** ends the question for good.
3. Each step opens a place in the sidebar, marks it there, and says in a few short sentences what it is for. **Back** and **Next** go through them.
4. **Finish** ends it. The cross or Escape leaves it, and **Help** then offers **Carry on** at that step, also on another computer. If the server doesn’t have the last presses yet, another computer, or this tab after a reload, is where the server last had them: perhaps at another step, with the card still open, or not begun. After the first step alone there is nothing to carry on.
5. **Help** is at the foot of the sidebar for everyone who has one. The owner who is choosing a site has no sidebar yet, and the local example keeps no accounts’ progress, so it has no **Help**. The tour can be taken again there, and so can the page to practise on, for someone who can change something.

Nothing waits for the tour. Everything beside the card works as always, and someone may go anywhere in the middle of it.

## Who is shown what

The steps are worked out from the places in the person’s own sidebar, anew each time. So no step can name a place that they don’t have, and it follows when someone’s job changes half-way.

| Step | Where it goes | Who has it |
| --- | --- | --- |
| Home | **Home** | Anyone with a Home |
| Content | **Pages**. If the pages’ words are in the site’s code, or this person can only read them, the first collection that they can write in | Anyone who can open one. It says whether they can change it, and whether there are any |
| Media | **Media** | Anyone with it |
| What goes out | **Changes**, **Releases** or, while publishing is off, **General**. An owner whom someone took out of every stage doesn’t have this step | Someone who prepares, someone who only checks or publishes, and an owner, in that order |
| Help | **Help** | Everyone |

- **Once publishing is on, an owner and an editor have five steps,** and a reviewer has five with **Releases** in place of **Changes**. Before that, only the owner has the fourth. An owner whom someone took out of every stage has four, without it. If all the stages are private, the server doesn’t tell them that there are any, so the tour and **General** both say that publishing is off, and they do have the step. Someone who has only been given a few entries has three or four.
- **The words fit what they may do.** An owner who may publish alone reads that they publish it, and an editor that someone else approves it. Where that differs between stages, it says which is which. The stages are named only for someone who takes part there, or for an owner who can turn them on. Only an owner reads about other people.
- **Fewer than three steps is no tour.** Someone who has been given nothing yet isn’t asked. They are asked once something is shared with them. A tour that is under way waits, at its step, if so little is left, and goes on by itself when there is enough again.
- **Nobody is asked or led before all of it is known.** While the server hasn’t said where someone takes part in publishing, or what is on the site, there is no card. For an owner without a stage it waits until the server has said whether publishing is on at all. If they turn it on while the tour is at that step, the card is at **Changes** once they come back to the window. The screen stays where it is. A tour that is under way comes back at its own step.
- **People who worked here before there was a tour aren’t asked.** They have it under **Help**.
- **Without a site** nobody is asked. **Help** says that the tour begins once a site is in.

## Practising

**Practise on a made-up page** opens the real editor on an invented page, with the real preview beside it. It is for someone who can change something, and its address alone doesn’t open it for anyone else. It has no connection to the server: the draft is a value in the tab’s memory, and is gone when the screen closes. It isn’t on the site, in a list, in a release or in the record of who did what. The word beside its title is **Practice**, and never **Saved**. So nobody can practise on Production by mistake, and there is nothing to clean up.

## What is kept

One row for each person in `installation.tours`: who, `going`, `left` or `done`, the step, and a mark, which is a made-up value that every press changes. No time, no count, no list of what they opened, and nothing about it is sent anywhere. [The requests](../../apps/server/README.md#how-far-someone-is-with-the-tour) are only ever about the person of the session. The tour stores nothing else, and a check compares every table before and after it.

A row stays when someone’s access is taken away, like their account, so nobody is asked twice if they come back.

In one tab the last press wins, and a slow answer can’t bring back an earlier step.

**A press never undoes one that its tab didn’t know of.** Each is sent with its own mark and the mark of the one that it was made on. The database takes it in one write, and only if that one is still stored. Otherwise the answer says what is stored, and the tab goes on from there. So a tour that was finished in one tab stays finished, however late another tab’s press arrives. Someone who then wants it again takes it again under **Help**.

If the server doesn’t answer, or its answer can’t be read, the tour goes on, and what was done is sent again after a while. Until the server has said how far someone is, nobody is asked, and nobody can begin: **Start the tour** waits, because nothing could tell what it would undo. The screen asks again by itself, less and less often, down to once a minute.

## Decisions

- **It asks before it begins.** Someone who comes to do one thing can do it. A tour that starts by itself is closed without being read.
- **A card in a corner, not a dark screen with a hole in it.** It holds nobody up, and marks one place in the sidebar with a line, so a change to a screen can’t leave it pointing at nothing.
- **It takes the keyboard only for someone who asked for a step.** After **Show me round**, **Next** or **Back**, or a press in **Help**, the keyboard goes to the step’s title as soon as the card shows it. If that takes 3 seconds or more, or the person is in a field or in a preview by then, it stays where it is. The same holds if a screen draws everything anew, the card too, while the keyboard is in the card: the 3 seconds count from then. When the tour ends, or another tab ends it, a keyboard that was in the card goes to the work.
- **What is under the card can be reached.** The work gets as much more room at its foot as the card is high, a preview ends above it where they would overlap, and what someone has to decide stands above it. On a phone, a field that is open lies over the card until **Done**. In a window that is too low for all of it, such as a phone on its side, what has to be decided lies over the card, and the card over part of the work: part of a preview and, in the lowest ones, most of the preview with its buttons, the list in **Pages**, or the pictures and the search in **Media**. They can still be reached with the keyboard. Leaving the tour uncovers all of it, and it goes on under **Help**. The card never moves by itself. Leaving it gives a preview its full height back, below what was there. In a very small window, such as at 400%, what is in the card can be scrolled.
- **It never keeps someone from their work, or work from being kept.** If something isn’t saved when a step leads away from it, the editor asks first, as always. The tour is at the next step by then, and goes there again with **Back** and **Next**.
- **Everything has its place from the start.** The card is as high as its longest step, so **Next** stays under the finger.
- **Progress is on the server.** In the browser it would be asked again on the next computer, and would stay behind for the next person on a shared one.
- **It isn’t announced when it comes.** A screen reader finds it just before the work, as a region with a name. After a press the count, the title and the words are read out.
- **An agent that someone let in has no tour, and can’t see or change anyone’s.** It has no sidebar to find its way in, and how far someone got is theirs alone: an owner can’t see it either. `core_site_read_v1` tells it what it may reach. What a person may do, it asks them. It has no page to practise on, because that page teaches an editor on a screen that an agent doesn’t use. Reading changes nothing, but what it saves is a real draft that others see, and an entry that it makes stays. So [its guide](../../apps/server/src/mcp/README.md#the-tools) tells it to try things only on an entry that a person chose. The places and the stages that the tour names are in [the user guide](../user-guide.md#find-your-way), so nothing is only in the tour. An agent that works in a person’s own browser is that person to Wiblet, and [its guide](../agents.md) tells it to leave the card to them.
- **The manual has its place under Help** once an installation comes with [one](20a-installation-docs.md). Until then there is no link to it.

## What has to be shown

| Check | Where |
| --- | --- |
| Each role’s steps and words, stages that differ, who isn’t asked, resuming when a place is gone, two tabs, answers that are late or lost | `apps/admin/test/tour.test.tsx` |
| Only one’s own progress, nothing kept that isn’t known, people from before aren’t asked | `apps/server/test/tour.test.ts` |
| An agent’s token gets nothing | `apps/server/test/agent-reach.test.ts` |
| When the card takes the keyboard, if its steps are known late | `apps/admin/browser/tour.check.ts` |
| An owner before and after publishing is on and one without a stage, an editor, a reviewer, someone with a few entries and someone with nothing, against the real server. By keyboard, on a phone, in Ink. Left, resumed and taken again. A slow server, one that can’t read the site, and a window at 400%. Nothing else is written, and practising sends nothing. Everything under the card can be reached, on three sizes of window | `apps/server/browser/tour.check.ts` |

A press shows at once, and reaches the server a little later. So a test waits until the server has the last one before it closes the window or empties what is kept. Otherwise that press can reach into the next test when the computer is busy.

**Not shown:** whether someone new finds their way sooner with it. That needs [people](../roadmap.md). Safari, Firefox, a real phone and a screen reader haven’t been tried.
