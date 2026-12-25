# 30 · Updates, upgrades and compatibility

G0 proposal, not an implemented updater. Extends 07, 08, 20, 20A, 22 and 25–29. Success: upgrade management while a visitor submits an old form, a collaborator has unsent text and a redesign is pending. Preserve every acknowledged write, make local-only edits recoverable, keep the approved site unchanged and prove what actually runs. No infrastructure changes authorised here.

## Confirmed product decisions

1. When update checks are enabled, notify and automatically prepare non-executing compatibility plans. Trials and installation require explicit authority by default.
2. Support admin-initiated updates through an optional restricted host-side updater. Keep the host CLI usable independently.
3. Support compatibility checks, isolated functional trials and optional, resource-aware rehearsals on isolated copies of the installation.
4. After 1.0, ordinary breaking public API changes require a documented replacement, migration guidance, a major version boundary and at least six months’ advance notice. Document any serious security exception and its mitigations.

## One review, distinct authorities

- Platform set: server, matching admin assets, runner and built-in docs. Activate compatible units in an explicit sequence. Keep host recovery independent of the app. A separately running Bridge negotiates capabilities, not lockstep installation.
- Plugins: per approved source, exact dependency closure, grants, provider and data lifecycle. New in-process executable bytes require renewed explicit trust, including changed dependencies. A plugin is never an update executor.
- Website: source, build, published files, browser scripts, visitor-visible service behaviour and stage bindings are pinned. Installing a compiler, SDK or plugin does not recompile Live, change tracking or switch a handler behind old HTML. Public changes require a distinct ordinary release. Preserve current revocations and safety restrictions. If old behaviour cannot safely coexist, block the combination and offer explicit sequencing or disclosed downtime.
- Infrastructure: database major changes, operating system, operator-managed services and external hosting are separate maintenance plans. Show prerequisites and hand-off steps. Do not claim externally hosted resources changed until verified.

## What the owner sees

Show installed, candidate and actual observed versions, supported source and last successful check. Distinguish available, blocked, unknown, prepared, verified in trial, active and recovering. Differentiate declared compatible from exercised against this installation. For each issue show consequence, affected scope, smallest remedy and guide for the installed version. Report likely interruption separately for management, publishing, website, intake and jobs. Never call a failed or disabled check up to date.

Propose Stable by default. Preview by explicit selection for isolated trials; no initial nightly or LTS promise. Manual apply first. Owner may later delegate bounded maintenance for proven compatible changes. Never infer authority from a patch number or security label. No unattended grant expansion, source or trust change, destructive migration, unsupported provider swap, unverified recovery or website publication. Security alerts include affected versions, exposure, mitigation and urgency; never install by stealth. Check only approved sources when enabled. Do not send private inventories to a public directory. No telemetry prerequisite.

## Planning and proof

1. Inventory active and retained versions, supported restoration paths, offline Bridges, old form contracts, queued effects, scheduled jobs, local forks and client protocols. Prefer minimal changes. Include every intermediate upgrade hop and whether reverting remains possible after new writes. Never hide an incompatible plugin by disabling it. Retain recovery and safe-mode instructions outside plugin code.
2. Resolve signed, source-bound metadata with a maintained verifier. Pin exact platform architecture, image and package digests, dependencies, migration code, docs and recovery artefacts. Separate authenticity from freshness. Reject substituted bytes, wrong origins and stale metadata for ordinary upgrades. An isolated network can import a verified pack with a stated advisory cut-off. Keep last-known trust state; expired catalogue does not stop running software. Recovery to eligible retained local bytes is a separate authorised path, not permission to forget newer trust state or known revocations.
3. Produce a read-only compatibility report from manifests. Check runtime protocols, disk headroom for old and new data, current owner authority, schema versions, migration locks, old reader/writer compatibility and the last verified restore drill. A trial executes code and needs its own approval. Use the same exact packages in a separate disposable store, synthetic first. No real credentials, schedulers, outgoing effects, shared write paths or production Bridge pairing. An approved sanitised snapshot may improve coverage. Disclose excluded data, skipped checks, expected space and resource limits; allow an independent trial host. Test stage alone is not isolation.
4. Bind approval to plan ID, target, source identities, package graph, affected scopes, current generation, migration baseline, compatibility assumptions, expiry and policy. Do not bind every harmless content edit. Recheck changed records and critical predicates under a write fence. Drift affecting safety invalidates the plan. Never present a trial as proof for changed bytes.

## Activation and recovery

Use a separately authorised host-side updater with a limited set of supported actions, or emit an operator-run plan for self-managed deployments. The management app does not get a Docker socket or arbitrary host commands. A UI click requests a specific verified plan, not general shell access. Start with CLI execution and the same visible plan in admin; opt-in host integration later. No mandatory persistent update daemon.

Journal immutable plan identity and resumable transition checkpoints outside the container being replaced. Serialize changes with a fenced lock. Stage bytes first. Announce maintenance; stop new claims, drain or reconcile running effects, checkpoint durable text, protect unsent edits for explicit recovery, fence affected writers including stale workers, and establish a recoverable final point. Keep independent intake operating only when proven compatible and durable. A shared database interruption can stop intake: no receipt means no confirmation. Never switch a public stage as a side effect.

Expand compatibly, migrate in resumable batches, verify counts, identity and relationships. Start candidate with writes and effects paused. Probe core login/readiness, safe mode, admin assets, documents, binding compatibility and actual public release. Record cutover generation, enable one writer/scheduler authority, then reconcile receipts and verify backlog drain. Never start both schedulers after uncertain cutover. After interruption inspect durable generation, observed processes, database state and effects before resuming. Never infer completion solely from a green process or the journal. An old tab must renegotiate before writing; no silent refresh that loses unsent edits.

Recovery classes: switch code back only with verified old reader and writer compatibility for current data and pending work; otherwise use forward repair or fenced isolated recovery with newer records reconciled. Retire old storage in a separate reviewed change after compatibility obligations expire. Website rollback selects an approved presentation, never rolls back transactions. Never restore a stale volume over newer enquiries. A failed recovery leaves the system fenced with an actionable host-side status.

## Compatibility lifecycle

Publish per-contract introduction, supported range, deprecation, replacement, affected usages, earliest removal and evidence. Recommend normal stable public SDK removals only at a major boundary after a documented migration path and advance notice. State pre-1.0 policy explicitly. Do not imply permanent execution of unsupported binaries. Before retirement inventory retained releases, old documents, workflows, queued handlers and Bridge readers. Record what is restorable vs merely archived. Cached form acceptance is bounded and independent from draining accepted receipts; expiry blocks new attempts with a clear recovery path. Never discard an accepted receipt because a page expired. A disconnected peer is unknown, not empty. Security exceptions require a documented consequence, mitigation and recovery plan.

## Independent review amendments

Claude Sonnet challenged boot authority and disconnected intake. Adopt both with scope limits:

- The management database generation record is the sole authority for management writes, not a journal or running container. All participating writers start fenced and must acquire a matching build/generation lease; enforce the token at commit and job claim. Normal clean boots resume automatically. Missing authority, incomplete cutover or conflicting durable journal means no writes until authorised host recovery reconciles it. Persist journal checkpoints atomically with flush and corruption detection. Test abrupt interruption on both sides of generation commit with ordinary restart policies. A process kill alone does not prove host power-loss durability.
- Independent Bridge storage has separate intake authority. Persist an origin-scoped receipt ID before confirmation. Reconnect compares trusted installation, stage, pairing, restore epoch and pinned form version. For authorised peers deduplicate by original receipt identity across upgrades and re-pairing; key downstream intents by receipt and effect. Ingest, explicitly convert or quarantine for authorised review. A revoked peer cannot upload; preserve its local evidence for controlled recovery. A restore mismatch triggers reconciliation against surviving records and provider evidence, never blind replay. Test expiry, revocation and double reconnect: one retained receipt, no unauthorised effect. If all copies have been lost, report the recovery gap.

## Gate evidence required

- Upgrade with an old browser tab and a redesign. Public files and behaviour unchanged; verify unsent input recovery, fresh grants and no implicit promotion. Change package bytes or grants between review and execution and require refusal.
- Accept on a disconnected Bridge, on an eligible form inside its policy window, then upgrade and reconnect twice with a lost acknowledgement. A form that is not eligible is refused with no receipt. One inbox record and one outbound intent. An uncertain external effect must reconcile or escalate, not repeat. Test shared-DB interruption separately.
- Interrupt at every journal boundary, exhaust staging space and restart with an old worker. Require one write authority and a verified restart path. Attempt incompatible downgrade after newer records; require refusal and successful forward repair.
- Import offline with full, missing, stale and substituted artefacts. Restore without a registry. Verify no production side effects from trial. Compare CLI, UI and agent evidence and check that read-only access cannot activate.

References: [SemVer](https://semver.org/), [Docker image digests](https://docs.docker.com/engine/containers/run/#image-digests), [The Update Framework](https://theupdateframework.io/docs/security/). Library choice, support dates, downtime and automatic eligibility remain unproven.
