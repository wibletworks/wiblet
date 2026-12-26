# 32 · Testing, quality assurance and releases

G0 quality contract. No running service, certification, publication or gate pass implied. Highest cost: a reassuring report about the wrong release or a test that performs a real transaction.

## Confirmed product decisions (B / B / B / C)

Approved design direction. Acceptance checks below are unrun.

- **B · Core quality reporting.** On a bare offline installation, detect and report a broken internal reference without a browser or hosted account. Browser and advanced execution remain optional.
- **B · Publication policy.** Block an integrity failure regardless of site settings. Hold publication for missing required evidence, but allow an authorised correction with an unrelated advisory warning still visible.
- **B · Native visual review.** With an optional runner, compare a changed mobile layout against the approved reference in Wiblet. A failed comparison must not replace the reference; require explicit authorised acceptance. No default full-site capture.
- **C · Public SDK and verification suite.** Exercise a standalone site and separately packaged plugin using public contracts without Wiblet Works infrastructure. An authorised external agent and independent verifier can inspect the same scoped results without gaining publication rights.

## A correction, not a suite to manage

Live P10 says 14 May. Correct it to 16 May, without the redesign. Before review show what changed directly, which listings, metadata, search documents and shared elements depend on it, which drafts stay out and what was not checked. Link each finding back to the owning field or source and relevant viewport. Group the same template defect once with affected pages. Separate new, existing, fixed and unassessed findings. Saving incomplete work is fine. Passing checks is never approval.

Core computes the expected checks from protected policy and the full candidate diff. Run inexpensive structural checks locally without a browser, external network or hosted account. Include required media and references, dependencies, route and redirect graph, generated output and SEO rules from §12. Unknown dependency reach expands scope or explicitly requires review, never implies unchanged. Compare emitted public artefacts, not just edited fields. Changes to shared CSS may affect every route. Keep verified coverage separate from samples.

## Decision and evidence

- Non-waivable: §8 and §12 invariants, including draft exposure, stale target, invalid required canonical, redirect loop, unintended loss of indexability, incompatible binding, missing mandatory output. Never grandfather integrity failures.
- Site policy can require journeys per destination and change type. Required means current pass before activation. Advisory by default: ordinary broken links, duplicate descriptions, unexpected visual differences, performance regressions and automated accessibility findings unless elevated. New warnings appear first. Existing debt remains discoverable. No generic publish-anyway switch.
- Report pass, failed assertion, unavailable, not run, stale and unstable separately. Preserve attempts. A retry cannot erase a failure. Compare expected cases with received results including required child failures even on a successful wrapper exit. Missing required evidence holds release. Optional checks never falsely pass. Offer rerun, inspect or request review.
- Bind evidence to frozen manifest, emitted output, base and generation, target, binding generation, policy, check revision, trusted runner, environment, scope, baseline and expiry. At activation recheck current grants, approvals and inputs atomically with target switch. Reject drift, including scheduled runs. Reuse a pure subcheck only with identical complete inputs and current policy; issue a new candidate report, never transfer approval. Destination-only probes run after activation; report actual served version, escalate through §29, never claim prior verification or reverse business records.

## Optional test kit

One public testing SDK for site authors and plugins. Declare stable check ID, affected resources, fixtures, capability needs, time limit, expected assertions, owner and remediation. Owners choose mandatory checks independently of candidate code. Run executable tests in disposable, resource-limited environments with synthetic storage, no live credentials, network denied by default, test mail/payment sinks and no connection to live queues. A test stage label is not isolation. If isolation unavailable, do not run. Show exactly which boundaries were simulated. A controlled external integration trial needs separate authority. Accept evidence for gates only from enrolled runners with verified provenance, never an uploaded green badge. Local CLI, CI, admin and MCP use one permission-filtered result contract. External agents can diagnose, propose and rerun within grants. Restrict screenshots, logs and traces like drafts; redact before persistence and expire them.

Use Playwright as candidate tool for interaction and screenshots. Compare live release artefact and candidate under identical pinned fonts, browser, OS, viewport, locale, clock and synthetic data. Show side by side and diff. Record masks, flag missing baseline, never auto-accept new images. Start narrow and wide, expand by risk to Firefox, WebKit and physical mobile devices. Check keyboard, focus, zoom, no-script reading and appropriate fallback, plus manual screen reader and unfamiliar editor tasks. Automated scans are not accessibility certification. Track transferred bytes per template, separate repeated lab timing from real visitor telemetry. Measure G1 under documented conditions before choosing budgets before G2.

## Shipping Wiblet itself

Test each behaviour failing first. Fast local unit and schema checks; CI repeats on exact source and lockfile, then real PostgreSQL transactions, migration and permission parity, browser workflows on packaged output. Build once, record digests, test clean install, supported upgrades, failed migration recovery, rollback compatibility and offline restore before corresponding distribution claims. Promote only tested bytes under separate release authority. No required cloud CI. Run expensive matrices serially on small hosts and retain failure evidence. A plugin conformance report names tested package digest, platform versions, environments, grants and cases, not blanket endorsement.

## Independent review and proposed refinements

Claude Haiku review against §8: adopt both failure cases. At the scheduling gate, restore identical bytes before a scheduled activation. Rollback advances the destination generation; the old schedule must pause for fresh review even when hashes match. At G1 use a deliberately stale listing as a negative control alongside the exhibition page. As each output becomes supported, assert the intended date at every declared date placement, including structured data and search entries, not a page-wide string match. Missing required mapping or unresolved required coverage blocks. Custom rendered behaviour needs explicit assertions or review, not inferred correctness from arbitrary code.

§29 refers to the local observability proposal. Compare each owner action against [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) and retain separate denial tests for scoped agents. Test a future operation without rotating the owner key. Record authorised advisory exceptions by scope, reason, actor and expiry; changing checks, baselines or policy requires separate authority and cannot clear the current candidate retroactively.

## Acceptance cases, not results

G1: change a shared artist after approval. The frozen release stays exact. Interrupt activation and lose its acknowledgement; inspect active generation before retry. Stop management and cold-load public HTML. Restore the prior compatible release without losing drafts. Test restricted and stale writes through admin, HTTP and MCP. Observe an unfamiliar editor explaining what will go live.

G2: race a live correction with promotion. Reject the obsolete report. Remove a required runner and distinguish missing evidence from a site fault. Seed an accidental noindex, an unrelated old warning and a clipped mobile control. Verify each finding has the right consequence.

G3: install the independently packed Forms plugin, exercise an old supported form, lose acknowledgement, upgrade, reconnect twice, confirm one keyed receipt and one delivery intent in disposable storage. Check zero live side effects. Disable the extension and verify host recovery. Do not require Forms on a bare install.

G4–5: rehearse real device journeys with synthetic data, URL migration, independently restored site and handover. Record exclusions and manual evidence before any separate cutover decision.

References: https://playwright.dev/docs/test-snapshots and https://playwright.dev/docs/accessibility-testing
