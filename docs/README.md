# Wiblet guides

Choose what you came to do. Each guide says what works today and what doesn’t yet.

**This version is a private prototype for one computer.** Use invented content only.

## Use Wiblet

For people who look after a site’s words and pictures. You need no technical knowledge.

- [Sign in with an authenticator](authenticator.md) if your installation asks for a code.
- [Find tools on Test](reference/test-tools.md) and check which guides apply to your stage.
- [Everyday tasks](user-guide.md): add an exhibition, change it, send it for approval, publish it and go back. Owners also add collections, such as artists, and fields.
- [What a message means](user-messages.md): look up what your screen says.
- [Set up Wiblet](setup.md): start it on your own computer, claim it and bring in your site, also from Git. This one needs a terminal.

## Build a site

For developers. You own the pages. Editors fill in the fields you allow.

1. [Build a site](../starter/blank/docs/README.md): six short guides, from the first page to the import. They come with an empty project, which isn’t published yet.
2. [Where that project is, and how it gets into Wiblet](site-project.md).
3. [Start from the fuller example](react-pages.md) inside this repository.
4. [Run the local example](../apps/server/README.md#run-it) if you want to change Wiblet itself. The same guide lists the HTTP requests.
5. [Write a site without React](../projects/gallery/README.md), from the example gallery.
6. [Let people edit the site’s own pages](editable-pages.md), its menu and its phone number, when they are still written in a template without React.
7. [Bring in content you already have](import.md), such as from WordPress: many entries with pictures from one file.
8. [Change a site that is in use](change-a-site.md): add a field, look at what an update would do, and bring it in.
9. Go deeper into [the admin](../apps/admin/README.md), [publishing](../internal/publishing/README.md) or [storage](../internal/persistence/README.md).

## Offline plugin previews

These are public contracts, examples and local checks, not features of a running installation. No plugin activation, live forms or real email is offered by these previews. Use invented addresses and data; the guides say what is still owed before runtime integration.

- For owners and operators: [the Forms walkthrough](../plugins/forms/guides/use.md), [Resend notices](plugins/resend.md), and [inspect and keep a package off](plugins/offline-store.md).
- For developers and coding agents: [plugin declarations](plugins/declarations.md), [try plugin operations with synthetic records](plugins/operations.md), [Build with Forms](../plugins/forms/guides/build.md), [declare a form](../internal/publishing/form.md), [a project enquiry dashboard](plugins/forms-dashboard.md), [admin-page registration and extensions](plugins/admin-pages.md), and [the reviewed build contract](../internal/publishing/build.md).
- For transactional email providers: [the provider registry contract](plugins/provider-registry.md) and [Resend adapter](plugins/resend-api.md). The provider is selected by the host with the owner’s permission; a visitor or a page cannot choose a service key or destination.
- [Make a plugin offline](plugins/author-tool.md) and preview it with invented entries.
- [Review an ordinary package OFF](plugins/ordinary-packages.md) and [review the separate Test switch](plugins/ordinary-on-test.md). These are source contracts without a connected operator action.
- [Contacts](plugins/contacts.md) is a disabled local preview. [Bookings](plugins/bookings/README.md) describes offline checks. The [portability drill](../tools/deployment-export/README.md) leaves the destination closed.
- Maintainers can inspect [notification admission](plugins/email-admission.md) and [guide selection](plugins/installation-manual.md). The installed Workbench serves the core manual at `/docs`. A package guide needs a trusted stage selection and permission.

## Connect an agent

**A coding agent that builds a site starts [here](agents.md)** instead: what Wiblet is, where each guide is, and what to leave alone.

This part is for people who connect an outside program, such as an AI agent, to a site’s drafts, and for the agent itself. It can read, change and add drafts, as far as an owner lets it: on the whole site or on some of it. These draft tools cannot approve or publish.

1. An owner [makes its token](user-guide.md#let-an-agent-work-on-your-site) on the **Agents** screen.
2. [Connect it with MCP](../apps/server/src/mcp/README.md#connect-it).
3. Read [what each answer means](../apps/server/src/mcp/README.md#the-tools) before you try again. Without MCP, there are [the same requests over HTTP](../apps/server/README.md#what-an-agent-can-ask-for).

## Take over the work on Wiblet

[The handover](handover/README.md) says what is merged, what is open and what comes next, for a person or an agent who carries on.

## Look something up

- [Every command](reference/commands.md), what it changes and what it needs.
- [What a site’s files take](reference/project-files.md): every key, kind of field and value.
- [Limits](reference/limits.md) on size, number and time.

## Maintain Wiblet

For people who work on Wiblet. The [delivery plan](roadmap.md), [specification](specification.md) and architecture drafts say what Wiblet should become. **They describe much that doesn’t exist yet**, so don’t follow them as instructions. Start with [how we work](../CONTRIBUTING.md).

[Read these guides as one searchable site](../tools/docs-site/README.md) on your own computer.
