# Moving a website

Bring a website that you have already to Wiblet. You write its design in React, once, and its words and pictures go in as content that people and agents can edit. An agent can do most of this, so give it this guide.

1. [Start a website](building-a-website.md#start-a-website), and move the design: the layout, the styles and one template for each kind of page.
2. [Decide what’s a page and what’s an entry](#pages-or-entries).
3. [Bring the entries](#bring-many-entries-at-once), with their pictures.
4. [Send the old addresses on](#keep-the-old-addresses-working).
5. [Check it](#check-it-before-anyone-sees-it), then put it live.

## Pages or entries

- **A page** is something that there’s one of, such as Home or Contact. Make its fields in the code, and put its words from the old website in `start`. Then it’s right from the first time it’s published.
- **An entry** is one of many that look the same, such as posts, products or people. Make [a collection](building-a-website.md#collections), and bring them from a file.

Keep the old addresses where you can. A collection’s `path` and an entry’s last part make its address, so `/gear/sm58` can stay `/gear/sm58`.

## Bring many entries at once

Write a JSON file with everything for one collection. The old website’s export, its database or its pages can all be turned into one with a small script.

```json
{
  "collection": "gear",
  "entries": [
    {
      "slug": "sm58",
      "content": {
        "name": "Shure SM58",
        "body": "A **vocal** microphone.",
        "price": 12,
        "photo": { "path": "photos/sm58.jpg", "alt": "A silver microphone" }
      }
    }
  ]
}
```

- **`slug`** is the last part of its address. It also says which entry is which, so it has to be different for each one.
- **`content`** has the fields from the collection’s code, by name. A link is `{"label", "href"}`, a date is `"2026-12-30"`, a choice is the name of its option, a list is a list, sections are a list where each one has `section` with the name of its kind, and rich text is Markdown.
- **A picture** is a file beside the JSON file. For one that’s in the media library already, give its `id` in place of `path`. Pictures inside rich text have to be in the library first.
- **In a [nested collection](building-a-website.md#put-entries-under-each-other),** `under` beside the `slug` is the slug of the one it goes under. Put that one before it. They end up in the order of the file. If addresses are nested, `under` is all that comes after the collection’s, such as `"microphones/dynamic"`.
- **For search engines,** add `seo_title` and `seo_description`, if the old website had good ones.
- **Another entry** goes by its id, such as `"brand": "brands/shure"`. Bring that collection first.

A file can have up to 500 entries and 3 million characters. Make more files for the rest. Then, in the website’s folder, with `npm run dev` running:

```sh
npx wiblet import gear.json --check
npx wiblet import gear.json
```

They go to [the admin on your own computer](building-a-website.md#edit-it-in-wiblet), so you can look before anyone else can. When they’re right, send them to the real website’s Wiblet. Your browser asks you to let this computer in there:

```sh
npx wiblet import gear.json --to https://admin.example.com
```

- **`--check`** says what would happen, and saves nothing.
- **Everything is checked before anything is saved.** If something is wrong, you get the whole list, by entry and field, and nothing has changed.
- **They come in as drafts.** Add `--publish` to put them live too. A Wiblet on a server asks you for that each time. One that isn’t ready to go live stays a draft, and it says why. One that someone took down stays down.
- **It’s safe to run again,** such as after it broke off halfway. What’s there already isn’t added twice. If someone has changed an entry since, it stays as they left it, and you hear which ones. Add `--replace` to change those to what the file says, and to send every picture again, such as after you’ve made some of them better.
- **Publishing an entry publishes its whole draft.** If someone has changed a field that your file doesn’t mention, `--replace --publish` puts that live too.
- **The last one published is the first in `useEntries`.** For another order, sort by a field of your own, such as a date.

An agent can do the same with `save_entries` and `publish_pages`. With many entries, have it write the file and run the command.

## Keep the old addresses working

If an address has to change, send its visitors on, or links and search results lead nowhere. Add each one on the admin’s **SEO** screen, or ask an agent to use `add_redirect`. After the website is live, the same screen lists the addresses that visitors asked for and didn’t find.

## Check it before anyone sees it

1. Run `npm run check`, then `npm start` to see the website as visitors will, with only what’s published.
2. Open every kind of page on a phone and on a computer, beside the old website.
3. Look at the **SEO** screen for missing titles, descriptions and pictures.
4. Send each form once, and see that it arrives.
5. [Deploy it](deploying.md) somewhere of its own first. Point the domain at it when you’re happy, and keep the old website until then.
