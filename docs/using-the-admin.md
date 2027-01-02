# Using the admin

The admin is where you change what the website says. The design and layout stay in the website’s code, so you can’t break them from here.

Its menu has the website’s name at the top, which opens the live website in a new tab. **Open the draft website**, at the bottom, opens the one with everything that’s in the admin, published or not. To show that to someone without an account, [add them as a guest](signing-in.md#let-a-guest-see-the-draft-website).

On a server, it has an address of its own. On your own computer, `npm run dev` in the website’s folder starts one at `http://localhost:4700`. That one says **On this computer** under its name, and what you do there stays there.

**Find anything**, or ⌘K (Ctrl K on Windows and Linux), opens any page, entry, dashboard, setting or person by its name. It can start a new entry too. In rich text, those keys make a link.

The admin has a light look, Day, and a dark one, Ink. It follows your device until you pick one in your account, which opens from your name at the bottom of the menu. On your own computer it’s under **Settings**, **Look**. Your pick is only for that browser.

## Edit a page

1. Open **Pages**, choose a page and press **Edit page**. Every page of the website is in the list.
2. Click any words on the page and type there. The form on the right, under **Content**, shows the same words, and you can use that instead.
3. Your draft saves by itself, and **Draft saved** shows at the top.

The website itself draws the page, so it’s how visitors will see it. The two buttons at the top show it as on a computer or as on a phone. On a small screen, **Page** has a tab of its own.

Beside **Content** are **Settings**, for [the page’s name, its address and how it looks](#change-a-pages-settings), **Search**, for what search engines get, and **History**. A number on a tab is how many things there are to look at. Press the page’s name to open another page.

- **Finish:** press **Esc**, or **Enter** in one-line words such as a heading. **Cmd+Z** or **Ctrl+Z** undoes what you did, and leaves everyone else’s changes alone.
- **Paragraphs:** in longer text, such as a post, **Enter** starts a new one and **Backspace** at the start joins it to the one before. Pasted text keeps its paragraphs and loses its formatting.
- **Links:** type the words on the page. A small box beside them holds the address.
- **Pictures:** click one to choose another or change its description.
- **Words that the website changes before it shows them**, such as a name inside a sentence, open in a small box where they are.
- **Numbers, choices and boxes to tick** are only in the form. A day opens a small box if you click it on the page.
- **Anything else** comes from the website’s code or from another page, such as a featured post. A field that’s empty has nothing to click, so fill it in from the form.

Visitors see none of this until you publish. A page that has never been published isn’t on the website at all.

To change a list, use **Add**, the arrows and the bin on each item. If a field shows a limit, such as **47 of 70**, you can go over it in a draft but not publish it.

## Change a page’s settings

**Settings**, beside a page’s form, has what isn’t written on the page itself:

- **Page name** is what the browser’s tab, search engines and this admin call it.
- **Address** is where it is, such as `/about`. Change it and publish, and the old address leads to the new one from then on. The home page stays where it is.
- **What else there is** depends on the website: a switch, a side for the picture, a colour from the website’s own. A developer decides which ones a page has.
- **Who can see it** is at the end, with **Take it down**.

They’re part of the draft. The page beside them shows what they do, and visitors see it once you publish.

Each one starts with what the website’s code says. Once you’ve changed it, a new version of the code leaves yours alone. **Go back to “About”** under a setting gives it back to the code.

## When the code has new words

A developer can change a page’s words in the website’s code. Where nobody has changed them here, the new ones come along with the code. Where someone has, yours stay, and a note under the field shows what the code says now:

- **Keep ours** leaves everything as it is. You’re asked again only if the code changes that field once more.
- **Take the new words** puts them in your draft. Visitors see them once you publish, and from then on the field goes along with the code.

**Publish** lists the same choices for every page, under **New words in the code**. They can wait as long as you like. Until you choose, visitors keep seeing what they see now.

Some pages have only settings here, because a developer keeps their words in the code. The page says in which file. You can still change its name, its address, its search words and its options.

## Change the website’s settings

Under **Settings**, **Website** has what belongs to the whole website and not to one page. The page beside the form shows what it does.

- **Website’s name** and **Icon** are what people see in the browser’s tab, in search and in share previews.
- **What every page has** is here too, such as the menu, the footer and the words for a missing page. A developer decides which of these there are.
- **Search** has how each page’s title is made, the picture for pages that have none, and what search engines may say about who the website is for.
- **Keep the whole website out of search engines** asks Google and the others to leave out every page. It says so and asks you first, because coming back takes days or weeks. While it’s on, the **SEO** screen says so. Anyone with an address can still open it.

It’s a draft like a page’s. Publish it from there or with everything else, and undo it the same way. **History** has what it was before.

### Settings for a collection

**Settings**, at the top of a collection’s list, has what goes for all of its entries: what the admin calls it, its address, how each entry looks, and what search engines get. An entry goes along with these until someone chooses something else on the entry itself.

Change the address and publish, and every entry moves at once. Their old addresses lead to the new ones.

### What a form says

Under **Forms**, open a form, then **The form**, and press **Change the words**. You can change the questions, their help and choices, the button, and what people read once they’ve sent it. It’s a draft until you publish it, like a page.

## Put a page together from sections

Some pages are made of sections, such as a big heading, a quote or a list of questions. The website’s code says which kinds there are and how each one looks.

- **Add a section** shows the kinds to choose from. The new one goes last, and the arrows move it.
- **Fill it in** in the form, or click its words on the page.
- **The bin** removes it. **Cmd+Z** or **Ctrl+Z** brings it back.

If nothing says **Add a section**, the page doesn’t have them. A developer can [add them in the code](building-a-website.md#sections).

## Write with headings, lists and pictures

Some fields, such as the text of a post, hold rich text. Click in one on the page and type.

- **Select some words** and a bar shows over them, for bold, italic, links, headings, lists and quotes.
- **On an empty line** the bar shows beside the cursor, and it can add a picture, a table, a block of code or a line across the page.
- **Or type the marks yourself:** `## ` starts a heading, `- ` or `1. ` a list and `> ` a quote. `**bold**`, `*italic*` and `[words](/a-page)` work as you type them.
- **Keys:** **⌘B**, **⌘I**, **⌘E** for code and **⌘K** for a link, with **Ctrl** instead of **⌘** on Windows and Linux. **Shift+Enter** starts a new line in the same paragraph. In a list, **Tab** puts an item inside the one above. **Esc** leaves the text.
- **In a table,** **Tab** goes to the next cell, and from the last one to a new row. **Enter** goes down, and out of the table from an empty last row. The bar adds and deletes rows and columns. The first row is always the head.
- **Paste** from Google Docs, Word or a web page, and headings, lists, tables, links and bold come along. Fonts, colours and sizes don’t, because the website decides those. Pictures don’t either, so add each one here.
- **Paste an address over some words** to make them a link.
- **Click a picture** to describe it, put words under it, or change it. You can also drop a picture from your computer where you want it.

The form has the same text, for when the website is off.

## Find a page

**Pages** and each collection are lists that work the same way. The dot beside a title says where it stands:

| The dot | What it means |
| --- | --- |
| Green | Live. Visitors see exactly what’s in the form |
| Amber | Live, with changes waiting. The list says which ones |
| An amber ring | Not live yet. Its address says “not found” |

- **The tabs** at the top narrow the list, such as to what’s waiting to go live. **Words in the code** has the pages whose words a developer changes. Their settings are here, and each says which file has its words.
- **Search** with **/**, **filter**, and press a heading to sort by it.
- **Columns** chooses what else shows. **Links in** and **Words** are about the live page, from the last [check of the website](#check-the-whole-website).
- **Tick a few** to publish them together or copy their addresses. Publishing takes you to **Publish** first, with only those ticked.
- **From the keyboard,** the arrow keys move, **Enter** opens, **E** edits and **X** ticks.

A row opens the page’s own screen. It shows what’s waiting to go live beside what visitors see, what each field and setting says, and what’s left to fix. **Search** has what search engines get, **Links** has the pages that link to it and the ones it links to, and **History** has every version that was live. A page with its words in the code has a note there to copy for an agent. **Edit page** is where you change it.

## Publish

Press **Publish**. The page is live straight away. If something still needs fixing, nothing is published, and Wiblet takes you to the first field to fix. On a server, Wiblet also tries it out on every page first, so nothing goes live that would break the website.

## Publish everything at once

**Publish** in the menu lists everything that visitors don’t see yet, with a number beside it for how much there is. What you’ve ticked is added up beside the list, with what still needs fixing. Each page says who changed it and when.

Press one to open it in place, with what each field said and says now. From there:

- **See before and after** puts the page that visitors have beside the one they’d get, with a line around what’s different. The arrows and **Next change** go through all of them, and the box at the bottom says whether this one goes live.
- **Edit** opens the page.
- **Discard these changes** puts the draft back to what’s live. **Undo** gives them back until you publish or load the admin again.

What goes in:

- **Everything is ticked** unless it still needs fixing, or someone took it down before. Untick what should wait, and press the button beside the list.
- **Select all** and **Deselect all,** at the top, tick or untick the pages and the code together. Beside **Words and pictures** there are two more, for the pages alone. After **Deselect all**, what comes in while you look has no tick either, so you only publish what you’ve picked.
- **On a server, the code is in the list too,** if what’s in Wiblet isn’t live yet, with its commits, the pages and plugins it adds, and what visitors would no longer see. Untick the code, and every page that needs it loses its tick too, and says which code it waits for. They get it back along with the code. If only some of a page’s changes need the code, the others can still go, and the page says so.
- **A page that shows another one,** such as a featured post, needs that one live too. Tick it, and both are ticked.
- **If one can’t go live,** it stays as it was and the list says why. The others still go. If the code can’t, nothing does.
- **If someone changes a page while you look,** it says so. If they do it just as you press the button, that page stays as it was.
- **Undo all of it** puts back what visitors saw before, code and pages together. What people wrote stays in the drafts. Only the last time can be undone.

**A plugin in code that isn’t live yet** is marked **Draft** in the menu, and works on the draft website. [Try it there](plugins.md#try-a-plugin-before-its-live) before you publish the code.

Redirects, moving a post, taking something down and deleting it work at once, so they’re never in the list. Anyone who can publish a page can publish the code too.

### Commits

**Commits**, beside **Waiting**, is for websites that come from a repository. The latest commit leads. It says what bringing it in would do, and has one button for the next step:

- **Bring it in,** if it’s new in git. If there are several new ones it says **Bring in all 3**, because each commit builds on the last. Wiblet builds it and tries out every page before anything changes. Visitors see nothing until you publish.
- **Review and publish,** once it’s in Wiblet and not live yet.
- **Try it again,** if it didn’t build. The end of what it said is there too, with a button that copies it for an agent. Wiblet and the live website keep the one from before.

An owner can also [have new commits come in, and go live, by themselves](deploying.md#have-new-commits-come-in-by-themselves). If one stays because it isn’t safe with nobody looking, **Publish** says why.

**Where things are**, beside it, shows which commit git, Wiblet and the live website each have.

The earlier commits are in a table below. Press one to see the files it changed in the website’s folder, the pages whose own file is among them, and how its build went. **Go back to this** has Wiblet go to an older one. **Bring in only up to here** leaves the newer ones for later.

### What went live before

**Went live before** lists the last times something was published, with the pages, the code, who did it and when. The last one that was published from **Publish** can be undone there too. To have an older version of one page back, open it and look under **History**.

## Search and sharing

Beside each page’s form, under **Search**, is what search engines and share previews get: the title, the description and the picture. **You don’t have to fill anything in.** They come from the page’s own words and its first picture, and they change when those do.

- **Write your own** title and description, or choose another picture. Empty one and it comes from the page again.
- **Anything worth improving** is listed there, such as a title that’s too long to show whole. It never stops you publishing.
- **Keep this out of search engines** asks them to leave the page out. Anyone with the address can still open it, so it isn’t for secrets.

They change with the page, when you publish it. Search engines take days or weeks to notice.

## Check the whole website

**SEO** in the menu looks at the live website as a search engine would. It checks again by itself after anything is published, or when you press **Check now**.

- **Overview** has what to do next, what search engines get, and what was checked and is fine.
- **To do** has everything worth fixing, one kind at a time: links to pages that aren’t there, links that send people the long way round, titles and descriptions that are missing or the same as another page’s, pages that say almost the same, and pages that nothing links to. Open one to see its pages, and fix it there where you can. Press **Ignore** if you don’t mind it, and it stays out of the way.
- **Links worth adding** are in To do too. They’re pages that name another page without linking to it. Where the words are in rich text, one press adds the link to the draft for you to publish. Wiblet never adds one by itself. Pages that haven’t changed for a year are there to read again.
- **Pages** has a row for each page that was checked.
- **Titles and descriptions** has every page’s in one place, and shows how each looks in results and when it’s shared. Leave a box empty and it comes from the page. They save as you leave each box. Publishing from here is only for pages where nothing else has changed.
- **Redirects** is [where old addresses lead](#move-something), with the addresses that visitors didn’t find.
- **Tell Bing when something changes** sends each address that changes to Bing and the others that use IndexNow, so they look sooner. Google isn’t one of them. It’s off until an owner turns it on, and only shows when the website has a public `https://` address.

It has no score, because search engines don’t use one.

## Build a dashboard

A dashboard is a page of the admin with numbers, charts and lists about the website. Wiblet has some of its own, such as what isn’t published yet, and each [plugin](plugins.md) can bring more, such as visitors from PostHog.

The quickest way is to ask an agent that’s [connected](connecting-an-agent.md):

> Build a dashboard in Wiblet that shows how our website is doing.

It appears under **Dashboards**, and you see each change as the agent makes it. To do it yourself, pick one to start with, or press **New dashboard**. Then **Change** shows what you can add. Press a part to give it another title, make it a table or bars, move it or take it off.

- **It’s always up to date.** A dashboard only says where each thing comes from. What it shows is looked up when you open it, and again every minute.
- **For some days:** what’s counted over days shows the last 30, or 28 for Google. Fill in **Days** to look at 1 to 365 of them, and **Before** to leave out the newest ones. If nothing that old was kept, the part says how far back it goes.
- **How it changed:** press a part under **Change** and set **Compare** to **With the days before**. A number then says how much it went up or down, a chart gets a dashed line for the days before, and each row of a list gets its own change. If nothing that old was kept, the part says so and shows the rest.
- **As a percentage:** a number can be a percentage of another one, such as the hire forms sent from **/hire** out of everyone who opened it. Press the number and choose what it’s **As a percentage of**. Both count the same days.
- **Let people pick:** under **Change**, **Filters** puts something to pick at the top, such as the last 7, 30 or 90 days, or which form. The parts go by what someone picks. It’s only for whoever picked it, and it’s in the page’s address, so you can send someone what you’re looking at. Press a part to have it stay on one form or period whatever is picked.
- **Each title leads to where its numbers are from,** such as **Forms**. A chart can also be read as a table.
- **It changes nothing.** It only shows things, so nobody can break the website with one.
- **Going back:** under **Change**, **Before** has the last 30 changes. A dashboard that’s deleted stays in the list under **Deleted**.
- **Private or shared:** everyone who can open the admin sees a dashboard, unless whoever made it ticks **Only I see it** under **Change**, **Settings**. Then only they and their agents do. Once it’s shown to everyone again, nobody can go back to what was on it while it was private.

## Add a post

The website’s code can have collections, such as blog posts. They’re all under **Collections** in the menu.

1. Open the collection and press **New post**. The button is named after what’s in it.
2. Give it a title. Its address comes from the title, and you can change it.
3. Fill in the form and publish it, like any page.

A page can show a post, such as a featured post on Home. Choose it by its title, or choose **None**. The page always shows the published version, so publishing a new headline changes it everywhere at once.

## Put entries under each other

In some collections an entry can be under another one, such as the pages of a guide under their section. The website’s code decides which collections do that. Their list shows each entry with the ones under it set in below, in the order that visitors read them.

- **To add one,** press the button at the top and choose what it goes **Under**. Or tick an entry and press **Add one under it**.
- **To move some,** tick them and press **Move**. Choose what they go under, and what they come after. Everything under them comes along.
- **To see it on the website,** publish what moved, like any other change. If the address changes with it, the old one leads to the new one.

An entry can’t be taken down or deleted by itself while others are under it. The form says how many there are, and they go together. Or move them somewhere else first.

## Add pictures

**Media** holds every picture. Press **Add pictures**, or drop files anywhere on that screen. Press one for its page: where it’s used, what it says on each page, its size and who added it. **Rename** changes what it’s called here, and its address stays.

- **No description** lists the pictures that a page shows without saying what they are. Type it right there, and it’s in that page’s draft. An agent can write them too, and you read them before they go live.
- **Not used** lists what no page shows. Tick some and delete them together.
- **In the code** lists the pictures in the website’s own code, from its `src` and `public` folders. They’re under **All** too. They change in the code, so you can’t rename or delete one here. Its page says which file it is, and what to ask an agent for if you’d rather swap it in Wiblet.
- **Deleted** keeps the ones you deleted, so you can bring one back.

To put one on a page, open the page and find its picture field. **Choose from media** picks one you already have, and **Add a picture** takes one from your computer. Then fill in **What it shows**, for people who can’t see it and for search engines.

- Use JPEG, PNG, WebP, GIF, AVIF or SVG files, up to 20 MB each, or 2 MB for an SVG. An iPhone’s HEIC photos have to be saved as JPEG first.
- Wiblet keeps a copy that’s 2400 pixels at most, so keep your own originals. It removes details such as where a photo was taken.
- An SVG, such as a logo, stays sharp at any size. It can also hold scripts, so Wiblet writes it again with only what draws. Scripts, animations, links, fonts and anything that it would load from elsewhere are gone. Apps that show a shared page can’t show one, so choose a JPEG or a PNG for that.
- A page can start with a picture from the website’s code. Replace it, or publish it as it is.
- Visitors can only see a picture once a page that uses it is published. Take the page down and the picture goes too.
- You can delete a picture that nothing uses, unless the website’s code starts a page with it. It stays under **Deleted**, where you can bring it back.

## Take something down

At the end of **Settings**, beside a page’s form, **Take it down** removes a page or post from the website at once, and from the pages that show it. Choose what people who open its address get: “not found”, another page, or word that it’s gone for good. The draft and history stay. Publish it again to put it back. A page with its words in the code is there for as long as its code is, so it can’t be taken down here. **Keep this out of search engines** still works.

A post that’s down can be deleted. The list keeps it under **Deleted**, where you can bring it back.

## Move something

**Change its address**, at the end of a post’s **Settings**, moves it at once. The old address leads to the new one from then on, and so does every address it had before. Pages that show the post keep showing it.

A page has its address under **Settings** too. That’s part of its draft, so it moves when you publish it, and the old address leads to the new one. Two pages can’t have the same address. If a link still goes to the old one, **SEO** says so.

**Redirects**, under **SEO**, lists them all, and you can add your own, such as for addresses from an older website. It also lists what visitors asked for and didn’t find, and which of your pages links there. Open one to change where it leads or which address it’s for, and **Undo** puts back what you just changed or removed. A redirect works on the live website at once. It doesn’t wait for Publish.

You can change the ones that Wiblet added too. What you set stays, unless a page gets that old address again.

## Go back

- **Discard changes** puts the draft back to what is live, or to the page’s first content if it isn’t published. **Undo** brings your changes back until you type again or leave the page.
- **History** lists every version that has been live, and who published it. **Bring this back** puts one in your draft. Publish it to make it live again.

## Work on a page together

Several people and an agent can have the same page open and type in the same words at once. Everyone sees each change as it’s made, and nobody’s cursor moves.

- **Who’s here** shows as round badges at the top, each in a colour of its own. People have their initials, an agent has an icon, and so does another tab of your own. Point at one for its name.
- **Cursors and highlights** show in the same colours, on the page and in the form, as soon as someone clicks or selects some words. They stay while that person looks at another tab.
- **Publishing** sends the whole draft, with what the others have typed so far.
- **Lists** can be changed together too. If someone moves an item while you’re typing in it, your words go with it.
- **If the admin stops answering**, keep typing and leave the tab open. Your words are sent once it’s back.
- **If two of you rewrite the same few words at the same moment**, both versions stay, one after the other. Take out the one you don’t want.

## When the website is off

You can keep editing, and drafts are still saved. The page and publishing wait until the website is back.

It also works the other way round. The website has its own copy of everything you’ve published, so it stays up when the admin is off, being updated or broken.

If the website is on and can’t draw the page, a note says why, over the page as it was. You can keep typing on it, and it’s drawn again once that’s fixed. If the website’s code has changed, the page waits until your cursor has left it.

## See who changed what

**People** and **Agents**, under **Settings**, list who can get in, what each may do and when they were last here. Open one for everything that they changed, newest first, with what still waits to go live. An agent’s page also says what it can never do.

**Change** on an agent’s page gives it another name, or lets it do more or less, without connecting it again. Everyone can change their own name. What was made under the old name stays on that person’s or agent’s page, and each version of a page keeps the name it was published under.

## Use it with other people

On your own computer, only you can open the admin. To use it with other people, [put it on a server](on-a-server.md) and [sign in](signing-in.md).
