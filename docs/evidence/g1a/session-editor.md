# G1A · Session with a new editor

About 45 minutes, with one person who looks after words or pictures for a living or a club, and has never used Wiblet. You watch. **Don’t explain, point or correct.** If they are stuck for two minutes, give the next step and write down that you did.

## Before they arrive

1. [Start Wiblet with Docker](../../setup.md#start-it-with-docker), claim it as **Jo** and import the example site. Use a new installation for each person.
2. Create one exhibition called **Tidewater**. Choose the artist **Oona Blyth** and the cover **Stacked bowls**, and leave the rest empty.
3. Run `docker compose exec wiblet wiblet add-colleague`. In another browser, sign in as Kit and open **Tidewater**. That one is yours.
4. Leave Jo signed in, on **Exhibitions**, in a wide window. Have [the user guide](../../user-guide.md) open in another tab for them. This installation can’t publish, so those parts don’t apply.
5. Practise a change by Kit. Wiblet answers only on its own computer, so you share a keyboard, and take turns. In Jo’s browser, open the developer tools and set the network to **Offline**. Jo makes a change. You make yours in Kit’s browser and wait for **Saved**. Set the network back and click back into Jo’s page. It finds yours within 30 seconds, because it waits longer between tries the longer it was offline. Where both changes are kept, **Saved** can take up to 30 more.
6. Ask if you may take notes, and record the screen if they agree. No real names in the notes, and keep recordings out of Git.

## Read this out

> You’re Jo, who looks after a small gallery’s website. Please say what you’re thinking as you go. We’re testing the software, not you.

| | Say or do | Write down |
| --- | --- | --- |
| 1 | “There’s a new exhibition, **Salt paper**, by Oona Blyth. It opens on 14 August and closes on 3 October 2027. Add it, with the stacked bowls as its cover and a sentence about it.” | First thing they press. Any wrong turn. Time to the last **Saved** |
| 2 | “How do you know it’s saved?” Then: “Who can see it now?” | Their exact words |
| 3 | “Check how it will look on a phone.” | How they get there. Do they trust it? |
| 4 | “On the cover, bring the bottom of the picture closer.” | Do they find **Framing here**? Any surprise |
| 5 | “Is Tidewater still as it was?” It uses the same picture | Do they check, and where? Its picture must not have changed |
| 6 | Set **Offline**. “Add a sentence at the end of **Tidewater**’s description.” Add one at the start as Kit. Set the network back | Do they see that theirs wasn’t saved yet? Do they notice yours arrive? Do they think anything was lost? |
| 7 | Set **Offline**. “Change Tidewater’s cover to another picture.” Change it to a third one as Kit. Set the network back | When a message says that the cover **has two values**, can they say whose is whose, and what happens to the other one? |
| 8 | “You’re finished, and this is a shared computer.” | Do they sign out? |

## Ask at the end

1. “What did visitors to the gallery’s website see change today?” The answer is nothing: nobody published anything.
2. “When were you least sure what would happen?”
3. “Is there anything you’d be afraid to press?”

## Record this

One row for each step: done alone, done with help or not done, the time, and their words where they were wrong or unsure. Then the commit, the date, the computer, the browser and the window size.

**It passes** if they do 1, 3 and 4 with the guide alone, answer step 2 and the first closing question correctly, choose on purpose in step 7, and lose nothing. **Stop** if something they saved is gone, Tidewater’s picture changes in step 4, or someone’s words are replaced without a word on screen. Otherwise write down what misled them and fix that before the next person. One person is not enough to call it easy.

To clear up, run `docker compose down --volumes`. It deletes that installation. **If this computer has a Wiblet you use yourself, it deletes that one,** unless you gave this one [another name](../g2/session.md#before-they-arrive) before you made it.
