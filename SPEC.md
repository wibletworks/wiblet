# Wiblet one-page spec

Wiblet is a website builder on management rails. A small core runs the content and the publishing. The website runs on its own. Plugins add the rest.

## What we’re keeping

- Code first: pages and templates are built in React
- A simple core, with plugins that add expanded capability
- A Bridge, so the website runs independently of the admin. On a server, drafts are drawn on the admin’s side, and each publish is tried on every page there first, so neither can slow or break the live site
- A draft website on the Wiblet server that always shows exactly what’s in the admin: the commit that was brought in, and content that nobody has published yet
- A local developer environment, with an admin of its own. Nothing goes from there to the server by itself: code goes up with a push and is brought in there, and content only comes down
- SEO deeply baked in
- MCP first, with full access to the app for an AI agent
- Documentation treated as an important part of the product

## The Bridge

The website and the admin are two programs. The website runs on its own, with its own copy of its code and of what’s published. The admin connects to it over one small API, and always starts the call.

- **The admin shows what the website says,** not what it guesses: which build is live, which ones it can go back to, whether it’s up, and which pages have failed for visitors.
- **A new build proves itself on the website’s side.** It starts beside the one that’s running and draws every published page before it takes over.
- **They can be on two servers.** Between them, everything goes over HTTPS.
- **The draft website is the same program,** run beside the admin, private to people who are signed in and to guests with a code, and filled with what’s live and every draft. It has the same commit as the admin. Its plugins run there with data and keys of their own, and the admin shows those until the code is live. A push changes neither: someone brings the commit in, unless an owner has that happen by itself.

## The website’s data

What’s published is in files that the website has a copy of, so pages need no database. What plugins keep is in a Postgres database of the website’s own, which the admin never touches.

- **Each plugin has its own tables,** and Postgres keeps the others out. A plugin says in its code what else it reads.
- **Tables only get added to,** in numbered steps that run before a build goes live, so going back to an older build works.
- **Nothing to install locally.** Wiblet brings a small Postgres for your own computer and the draft website. A live website needs a server, and only if a plugin keeps something.

The admin has another Postgres database, for drafts, history, people and agents. The website never needs it. One admin uses it at a time, and it works from memory and saves each change in order, so nothing that people type together waits for the database.

## Secrets

The website’s code and its plugins say which keys and settings they need, by name. An owner gives each one a value in the admin, one for the draft website and one for the live one, and it goes over the Bridge to the website that uses it. A plugin’s are fields on the plugin’s own page, and only what the website’s own code asks for is under Secrets.

- **It’s kept where it’s used:** on that website’s own server, encrypted with a key worked out from the one the Bridge uses. The admin keeps no copy of a live one, and nothing can ask for one back.
- **It works without a deploy.** The website’s code starts again with it and draws every page before it takes over.
- **Agents see what’s missing,** and can’t set one. What’s set on the server itself always wins.
- **It’s the same on a developer’s own computer,** in the admin there. Those stay in the website’s `.wiblet` folder, out of git, and never go to a server. A `.env` still works, and wins.

## Build order

Each step gets used on Wiblet’s own docs website before the next one starts.

1. **Done:** one React page, with its content edited in the admin and published to a separate website
2. **Done:** the same thing done by an agent over MCP
3. **Done:** collections, with entries made without code, shown on other pages and put under each other, and fields for words, links, days, numbers, choices and boxes to tick
4. **Done:** the live build: a website that runs on its own code, content and copy of Wiblet, so nothing done to the admin or the core can change it
5. **Done:** media, with pictures that go to the website when the page is published
6. **Done:** on-page editing, where people type on the page itself and an agent’s changes show up at once
7. **Done:** live collaboration, with people and agents typing in the same words together
8. The framework, for building websites in their own repositories:
   - **Done:** a command line that starts, runs and builds a website in its own folder
   - **Done:** a new website is a starter with a page, a blog, a form and a plugin that work, and the same files are in a repository to clone
   - **Done:** the rules for building something that people and agents can run, in a guide and in each website’s `AGENTS.md`
   - **Done:** a local preview that follows the code: each save shows in place, with the React component outlined and mistakes shown on the page
   - **Done:** agents at work in that preview: their cursor in the words, and an outline on the React component they say they’re editing
   - **Done:** sign-in for people, with a password or any OpenID Connect provider
   - **Done:** agents that connect with OAuth or an access token, each belonging to a person
   - **Done:** the admin on a server, for other computers
   - **Done:** one command in the website’s folder that runs the website and its own admin on the developer’s computer, so a new field or plugin can be tried there before its code is committed
   - **Done:** the published version in the local preview, one press away from the drafts
   - **Done:** connecting a website to Wiblet, so the whole site runs locally from a copy of what’s live
   - **Done:** media from the command line, used in code by name with types
   - **Done:** many entries at once, from an agent or a JSON file with its pictures, checked before anything is saved
   - **Done:** deploying from the website’s git repository: a push to `main` is listed, someone brings it in, and going live is a separate step
   - **Done:** agents and scripts can read the website’s code on the server, as it is in git. Only the repository changes it
   - **Done:** connecting a repository is the only step: Wiblet builds it and fills the admin with its pages, before anything is live
   - **Done:** source control in the admin: the branch’s commits, bringing in any of them, and what each one would change
   - **Done:** two settings, off at first: new commits come in by themselves, and their code goes live by itself. Never a draft, and a commit that isn’t safe with nobody looking waits, with the reason
   - **Done:** one Publish screen for everything that isn’t live yet, code and content, with each change before and after, one button and one undo, a page for each commit, and what went live before
   - **Done:** drafts drawn beside the admin with the code in Wiblet, and every publish tried out there first
   - **Done:** the admin’s own Postgres database, apart from the website’s
   - **Done:** secrets that an owner sets in the admin, for the draft website and the live one
   - **Done:** a setup for each server, with a backup every day and a way to put it back
9. Nobody needs the code for a setting:
   - **Done:** each page’s name, address, search words and the options that a developer offers, in the admin, the API and MCP. The code says what each one starts with, and the admin wins once someone changes it
   - **Done:** the same rule for a page’s words, field by field. When the code has new words for one that someone changed, both are kept and people choose
   - **Done:** the website’s name, icon, menu, footer and search settings, and what each collection’s entries go along with, the same way. They’re published once for every page
   - **Done:** what each form asks and says, on the form’s own page, and a way for any plugin to offer the same for the words that it shows visitors
10. SEO:
   - **Done:** titles, descriptions, share pictures, the sitemap and robots.txt from the page’s own words, with advice before publishing. Canonical links and the sitemap use the website’s configured address, not the one a request carries, and are left out until an address is set
   - **Done:** redirects that appear by themselves when something moves, and a list of the addresses that visitors don’t find
   - **Done:** a check of the whole live site after anything is published, links worth adding, and one place to edit every title and description
   - **Done:** structured data, pages that say almost the same, pages to read again, and telling search engines about each change
   - Not built, because they need data from outside: rankings, search volumes, backlinks and what competitors do
11. Plugins, whose server code runs with the website:
    - **Done:** how plugins work, Forms, and Email through Resend, which other plugins can use
    - **Done:** a captcha for a form, with Cloudflare Turnstile, off until someone switches it on
    - **Done:** a Postgres database for what plugins keep, with tables of its own for each
    - **Done:** who gets a form’s emails, and who they come from, changed by an owner in the admin, with the code as the default. No agent can
    - **Done:** an address of the website’s own for a plugin’s page, given in the website’s code
    - **Done:** a small PostHog plugin, which counts visits without cookies unless the code says to ask for them
    - **Done:** Google Search Console, which adds to the SEO screens and only ever reads
12. Writing and media:
    - **Done:** rich text, typed on the page and drawn by the website’s own React code. It’s saved as Markdown
    - More kinds of media: video, PDF and photos straight from an iPhone
13. Wiblet’s own docs website:
    - **Done:** every guide in one place, with a list, a search and feedback, built and put live from this repository like any other website
    - On a server of its own, once there is one
14. The API, so that any data or action can be reached from anywhere:
    - **Done:** one list for the screens, MCP and HTTP. Each action is defined once, and a plugin’s join by themselves, such as one page’s visits from PostHog. It describes itself as OpenAPI, and an agent’s token works for it
    - **Done:** what each action gives, described too, with TypeScript types made from it
    - **Done:** a website’s own API, for what’s published and what its plugins offer. It works while the admin is off, and it’s private unless the website’s code says otherwise
15. The admin, built up by plugins and agents:
    - **Done:** pages that plugins add to the admin, with addresses of their own, and places for them in the admin’s own screens. Forms has an overview, answers, results and who gets emails
    - **Done:** dashboards that an agent builds there while people watch, or people put together themselves. They only show things, from data that Wiblet and its plugins name, and are private or shared, with the last 30 changes kept. People can pick a period or a form at the top, compare with the days before, and see one number as a percentage of another
    - **Done:** page sections, built once in React, that people and agents add, fill in and reorder with no change to the code

## Not in the first version

Approval chains and signed releases, isolating plugins from the core, bookings, contacts, visitor statistics of its own (the PostHog plugin does that), a plugin marketplace, and many websites on one install.
