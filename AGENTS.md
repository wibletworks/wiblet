# Repository instructions

**Building or changing a site of someone’s own in `projects/`, or running Wiblet for them? Read [docs/agents.md](docs/agents.md) instead.** The two examples there, `gallery` and `quarry-steps`, are part of Wiblet. What follows here, and in CONTRIBUTING.md, is only for changing Wiblet itself.

Read README.md, docs/specification.md and docs/roadmap.md. Read [CONTRIBUTING.md](CONTRIBUTING.md) before the first edit. Start with `git status` and inspect any nested instructions. Preserve other writers’ changes.

- G1 is authorised: G1A editing and recovery, and G1B reviewed publication and recovery to an isolated local test site with synthetic data. G0 evidence is still outstanding. G2, separate stages, and G3, the Bridge with plugins and forms, are authorised too, on one computer with synthetic data. See docs/roadmap.md for limits. No real deployment or external integrations. The code is [AGPL-3.0-only](docs/architecture/33-licensing.md), but for [what a site is made of](docs/architecture/33-licensing.md#what-a-sites-developer-gets), which is MIT: take no other code into those files. Only the owner changes the licence, adds a permission to it or accepts its open points.
- Keep templates in site code, platform behaviour neutral and plugin APIs public. External agents use the same permission checks as people. No embedded AI assistant or page builder.
- Follow [G0 decisions](docs/decisions/direction.md). Default to shared drafts with separate stage bindings; allow for optional independent histories. Never substitute the latest draft for an approved candidate.
- A requirement is not an implemented feature. Write down unknowns and test failures. Use only synthetic data in examples.
- Don’t copy private brand sources or customer plans here. Get explicit approval before publication or release.

## Where the work stands

**Taking over? Start with [the handover](docs/handover/README.md):** what is merged, what is open, and what comes next. The [delivery plan](docs/roadmap.md) has what each gate needs, and links what has been shown. Open pull requests have what others are changing now. An authorised gate is not a standing instruction to start agents or resume automation. Confirm the assignment and current branch first. [How to run the checks](CONTRIBUTING.md#run-the-checks).

## Mandatory for every driver

- Commit each independent outcome as soon as it passes its checks. Include the affected tests and real documentation in that commit. Use the `Docs:` and `Checks:` trailers in CONTRIBUTING.md. Missing docs block completion, even for internal work.
- Keep G1 work and its evidence in T3 Code threads. Native subagents and independent reviewers belong to the thread that starts them and follow the same rules. No standalone agent CLIs and no recursive delegation. Assign one writer per file.
- Give every delegated worker these rules and the owning guide. If instructions are not loaded automatically, supply them explicitly. No agent inherits publication authority.
- For handover, provide branch, base, head, scope, guide paths, verification, open risks and next safe action. The next driver checks Git rather than relying on chat.
