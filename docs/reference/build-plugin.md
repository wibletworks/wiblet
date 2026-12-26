# Build a plugin

Try Guestbook on a development computer with invented messages. The private Plugin SDK 0.4.0 can validate a package, preview admin pages and generate a project lock. The public template repository and a general installer are still planned. Nothing in this exercise enables a plugin on this site.

## Start in a source checkout

Use Node 24, npm 11 and TypeScript 5.7.3 on your path. From the matching Wiblet source checkout, run the offline author check. It builds a private archive, installs it into a temporary project and checks the example and its types.

```sh
node --test tools/plugin-sdk/author.test.mjs
```

For a workspace you can keep, open docs/plugins/build-a-plugin.md in that checkout. Follow the Guestbook walkthrough in order. The installed manual contains this short guide. The full walkthrough and template live in the repository.

## Review the result

1. Check plugin.json, admin.json and both guides. Keep messages and answers private. Test that the list accepts state and rejects message.
2. Compare the plugin’s Messages table with the site’s Inbox list. The site can use the exported read operation. Changing its layout cannot grant the right to mark entries.
3. Compare the publisher, ID, version and digest in report.json with the entry in site/wiblet.plugins.json. Expect OFF. Change the version whenever package bytes change. Keep the old copy and review the new source independently.
4. If the plugin needs email, declare the service separately. Selecting a provider such as Resend and approving a form are separate decisions. Synthetic capture sends no email.

## Before handing off

Give the operator the files, lock, source revision, review hashes and test results. The supervised Test path for Forms 1.1.1 cannot install Guestbook. A signed OFF receipt alone permits neither visitor intake nor activation. Check data compatibility before switching versions. A rollback cannot undo a migration.

If a coding agent will help, open **Agent access and permissions** under Related guides. Check its scope before sharing project work. A search result or generated operation grants no access.
