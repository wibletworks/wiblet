<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/wibletworks/.github/main/profile/images/night.png">
  <img src="https://raw.githubusercontent.com/wibletworks/.github/main/profile/images/day.png" width="100%" alt="The Wiblet Works. Manufacturers of fine websites.">
</picture>

# Wiblet

An open-source publishing platform in development for teams that design their own websites.

Developers own the templates. Editors choose a template and work together on the content. The team previews a specific version, then publishes exactly what it reviewed. A new edit can’t silently slip into an approved release.

**Status: planning · G0.** There’s no application to install yet. We’re building our own core with reusable libraries. See the [six G0 decisions](docs/decisions/direction.md). The software licence is still open.

## Start here

| Document | What it answers |
| --- | --- |
| [Product specification v0.3](docs/specification.md) | What must Wiblet do? What’s still a proposal? |
| [Delivery plan](docs/roadmap.md) | What needs to work before we move on? |
| [G0 decisions](docs/decisions/README.md) | What evidence do we need first? |
| [PostHog reference plugin](docs/plugins/posthog.md) | How far should an integration be able to go without changing core? |
| [Contributing](CONTRIBUTING.md) | How do we work on the plan and check changes? |

## The first workflow

Create an exhibition, link an artist, edit the description together and preview it on a phone. Have an independent reviewer approve the page, change the draft again and publish. Visitors should see the approved exhibition, not the later edit. The public page must keep working if the editor goes offline.

This is a test of the platform, not a built-in gallery product. No site, industry or content type gets special treatment in core.
