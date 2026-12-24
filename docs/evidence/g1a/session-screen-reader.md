# G1A · Session with a screen reader

About 45 minutes, with one person who uses a screen reader every day, on their own computer’s usual setup if possible. Their skill is what makes this evidence: someone sighted trying VoiceOver for the first time doesn’t count. You sit beside them as Kit. **Don’t say what is on the screen.** If they are stuck for three minutes, give the next step and write down that you did.

## Before they arrive

1. Ask which screen reader and browser they use, and have those ready. Wiblet answers only on the computer it runs on, so set it up there: [start it with Docker](../../setup.md#start-it-with-docker), claim it as **Jo** and import the example site.
2. Create an exhibition called **Tidewater** with the artist **Oona Blyth**, the cover **Stacked bowls**, its description for people who can’t see it, and two sentences in **Description**.
3. Run `docker compose exec wiblet wiblet add-colleague`. Sign in as Kit in another browser, muted, and open **Tidewater**.
4. Practise steps 4 to 6 in the browser they use. Wiblet answers only on its own computer, so you share a keyboard, and take turns. In the developer tools of Jo’s browser, in a window of their own, set the network to **Offline**. Jo makes a change. You make yours in Kit’s browser and wait for **Saved to draft**. **Set the network back and return to Jo’s page at once, with the focus where Jo left it.** It finds yours within 30 seconds. Where both changes are kept, **Saved to draft** can take up to 30 more. A screen reader may say nothing about a window behind another. Repeat a silent step only if you saw the answer arrive before you were back on Jo’s page, and write down both tries. If you can’t tell, or the repeat is silent too, it wasn’t announced: stop. This was tried in Chromium only. If their browser has no such switch, use one that has.

## Read this out

> You’re Jo, who looks after a small gallery’s website. Kit works on it too. Please say what you hear and what you think it means. We’re testing the software, not you.

| | Say or do | Write down |
| --- | --- | --- |
| 1 | “Open Tidewater, and tell me what’s on this screen.” | How they move about: headings, landmarks or Tab. Anything unnamed or read twice |
| 2 | “It opens on 14 August 2027. Set that.” | Is the full date read back? How do they learn it’s saved? |
| 3 | “Move from the date on the page to its field, and back.” | Does the focus land where they expect? |
| 4 | Set **Offline**. “Change the cover to another picture.” Change it to a third one as Kit. Set the network back and wait | Are they told, without looking for it? Exact words heard. Can they tell theirs from Kit’s? Can they choose, and do they know where they are afterwards? |
| 5 | Set **Offline**. “Change the first word of the description.” Change the same word to another as Kit. Set the network back | The same. Then: “What happened to the one you didn’t choose?” |
| 6 | Set **Offline**. “Add a sentence at the end of the description.” Add one at the start as Kit. Set the network back, and ask them to go on typing | Are they told that both were put together? Does it interrupt their typing? Is their place kept? |
| 7 | “Bring the cover closer, and look at its lower half.” | Do the sliders say their name and value? |
| 8 | “Sign out.” | Are they told that it worked? |

## Ask at the end

1. “Was there a moment you didn’t know something had changed?”
2. “Did anything interrupt you that could have waited?”
3. “Would you be able to do this job with it?”

## Record this

One row for each step: done alone, done with help or not done, the time, and what was heard, word for word, in 4 to 6. Then the commit, the date, the system, the screen reader and the browser, with their versions. Don’t write down anything about the person’s sight or health.

**It passes** if they settle both conflicts in 4 and 5 on purpose and alone, know which value the draft has afterwards, and never lose their place. **Stop** if a conflict isn’t announced, or a value is replaced without them knowing: G1A can’t be accepted with that. One screen reader says nothing about the others.
