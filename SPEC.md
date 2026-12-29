# Wiblet one-page spec

Wiblet is a website builder on management rails. A small core runs the content and the publishing. The website runs on its own. Plugins add the rest.

## What we’re keeping

- Code first: pages and templates are built in React
- A simple core, with plugins that add expanded capability
- A Bridge, so the website runs independently of the admin
- A test environment on the Wiblet server
- A local developer environment
- SEO deeply baked in
- MCP first, with full access to the app for an AI agent
- Documentation treated as an important part of the product

## Build order

Each step gets used on Wiblet’s own docs website before the next one starts.

1. **Done:** one React page, with its content edited in the admin and published to a separate website
2. **Done:** the same thing done by an agent over MCP
3. Collections, media and on-page editing
4. Local and test environments
5. SEO
6. The first plugin, Forms

## Not in the first version

Approval chains and signed releases, isolating plugins from the core, bookings, contacts, analytics, a plugin marketplace, and many websites on one install.
