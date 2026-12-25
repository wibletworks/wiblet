<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/wibletworks/.github/main/profile/images/night.png">
  <img src="https://raw.githubusercontent.com/wibletworks/.github/main/profile/images/day.png" width="100%" alt="The Wiblet Works. Manufacturers of fine websites.">
</picture>

# Wiblet

An open-source publishing platform in development for teams that design their own websites.

Developers own the templates. Editors choose a template and work together on the content. The team previews a specific version, then publishes exactly what it reviewed. A new edit can’t silently slip into an approved release.

**G1 · in development, for one computer and invented content.** [Set up Wiblet](docs/setup.md) with Docker: an empty installation, claimed from your own terminal, with a [separate example site](projects/gallery/README.md) to import, preview and edit, [another](projects/quarry-steps/README.md) whose design is ready for a field you add yourself, and to [publish to a test site](docs/setup.md#publish-to-a-test-site) on the same computer. There is no hosting, backup or HTTPS, so this is not a production installation. To work on Wiblet itself, [run the local example](apps/server/README.md), which [starts with published exhibitions](internal/publishing/README.md#try-it-on-this-computer). Read what has been shown and what is left for [editing](docs/evidence/g1a/README.md) and [publishing](docs/evidence/g1b/README.md). We’re building our own core with reusable libraries. See the [G0 decisions](docs/decisions/direction.md).

## Start here

| Document | What it answers |
| --- | --- |
| [All guides, by reader](docs/README.md) | Where do I start if I use Wiblet, build with it or connect an agent? |
| [Set up Wiblet](docs/setup.md) | How do I try it on my own computer? |
| [Use Wiblet](docs/user-guide.md) | How do I edit, get approval, publish and go back? |
| [Product specification v0.4 · all 33 chapters](docs/specification.md) | What must Wiblet do? What’s still a proposal? |
| [Delivery plan](docs/roadmap.md) | What needs to work before we move on? |
| [G0 decisions](docs/decisions/README.md) | What evidence do we need first? |
| [PostHog reference plugin](docs/plugins/posthog.md) | How far should an integration be able to go without changing core? |
| [Contributing](CONTRIBUTING.md) | How do we work on the plan and check changes? |

## Architecture drafts

Start with the [system overview](docs/architecture.md) and [reproducible controls](docs/evidence/g0/README.md). The credit example connects the two design notes:

1. [Core, storage and runtime schemas](docs/architecture/01-core.md)
2. [Plugins and the developer kit](docs/architecture/02-plugins.md)

## The first workflow

Create an exhibition, link an artist, edit the description together and preview it on a phone. Have an independent reviewer approve the page, change the draft again and publish. Visitors should see the approved exhibition, not the later edit. The public page must keep working if the editor goes offline.

This is a test of the platform, not a built-in gallery product. No site, industry or content type gets special treatment in core.

## Licence

Wiblet is under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). You can use, change, sell and host it. If you share it, or let people use a version you changed over a network, offer them its source under the same licence. [One setting](docs/setup.md#if-you-change-wiblet) puts the link to it in the admin.

**A site that you make is yours.** The empty project to start from, and the few files of Wiblet’s that are built into a site, are under the MIT licence instead. [Which ones](docs/architecture/33-licensing.md#what-a-sites-developer-gets).

The name, logos and artwork aren’t part of that: see [who owns what](NOTICE.md). There is no added permission for closed plugins yet, and no separate licence for public libraries. [What is still open](docs/architecture/33-licensing.md#still-open) says what to expect.
