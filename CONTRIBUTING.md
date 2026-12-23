# Working on Wiblet

Start with the [specification](docs/specification.md) and [current gate](docs/roadmap.md). At G0 the repository contains plans, not a runtime. Read the Markdown locally or on GitHub. No installation, secrets or cloud accounts are needed.

1. Work on a branch and keep each change to one decision or workflow. Use synthetic examples. Keep private site briefs and credentials out of the repository.
2. Distinguish agreed product requirements from proposed mechanisms. For a technical choice, use the [decision register](docs/decisions/README.md). State the competing options and how someone else can reproduce the evidence.
3. Run `git diff --check`, open changed Markdown in preview and follow its links. Describe the outcome and any unchecked claims in the review.

When implementation starts, add source directories with working code and documented setup commands. Ship editor instructions and developer contracts alongside each feature. Include a reproducible example, permissions, failure recovery and actual test results. Document how to restore a clean environment. A preview is not a production deployment.

## Atomic commits and documentation

**One reversible change per commit. No undocumented changes.** This applies from the first planning note to production maintenance, to people and agents alike. A fresh contributor must be able to continue from the repository without a conversation transcript.

1. Before editing, read the owning guide and nearest instructions. Identify the intended outcome, affected readers, smallest check and failure that matters. Resolve a conflict with an accepted decision before changing behaviour.
2. Finish one small outcome, check it and commit immediately, before starting another. Stage named paths or hunks and inspect `git diff --cached`. Split anything that could sensibly be reviewed or reverted independently. Separate unrelated cleanup, formatting, upgrades and fixes. Keep a change, its tests, necessary generated artefacts and documentation together. Each commit must leave the branch usable. Do not squash independent changes, rewrite shared history or commit broken checkpoints to hit a quota.
3. Update the authoritative tracked guide in that commit. Never defer documentation to another commit, PR or release. A doc-only edit documents itself. For an internal change with no audience-facing difference, update the nearest maintainer note with the reason, invariant and regression check. Do not pad user guides, add empty edits or narrate every line. A chat, commit message or test alone is not a guide.
4. Use an imperative subject naming the outcome. Explain why in the body. End with `Docs: <changed Markdown path>` and `Checks: <actual command or exercise and result>` on separate lines. Use one repository-relative path per Docs trailer; repeat for multiple guides. State missing evidence explicitly. Do not call a blocked check a pass.

**Example:** fixing a lost save acknowledgement includes the retry logic, regression test and recovery guide. Renaming the save button and its guide is a separate commit if the fix works without it.

## What to document

| Change | Update alongside it |
| --- | --- |
| UI, content or workflow | Real labels, steps, permissions, saved versus live state, accessibility, errors and recovery. |
| API, CLI, MCP, schema or plugin | Source contract, generated reference where applicable, working example, denied case, compatibility and migration. |
| Architecture, config, dependency or operations | Decision and trade-off, setup, defaults, rights, diagnostics, rollback and failure test. Never include secrets. |
| Refactor, tests, design or research | Owning module guide, test rationale or decision record. Include reproduction, limits and what remains unknown. |

Link from the owning guide rather than duplicating contracts. Follow the [definition of done](docs/specification.md#10-documentation-and-definition-of-done). Run affected examples and check links at each change. Broader gate rehearsals do not replace that work.

## Handover and review

Use one driver per task and separate worktrees for parallel writers. On takeover, stop the previous writer first. Hand over branch, base and head, purpose, changed guides, checks and results, known gaps and the next safe step. Identify unfinished local paths explicitly if interrupted; never sweep in another writer’s changes. If the client cannot commit, pass one complete diff at a time to the authorised driver before continuing.

Review each commit, not just the final branch diff. Reject mixed changes, stale guidance, cosmetic documentation, or steps a fresh reader cannot reproduce. Check the integrated workflow and record the exact reviewed revision before acceptance. Do not infer permission to push, merge or deploy.

## Check every commit before handover

From the repository root with Git 2.43 and Python 3.12 (tested versions, no packages), run `python3 tools/check_docs.py HEAD^` after each commit. Before handover, replace `HEAD^` with the **agreed pre-task commit**, not the last commit on a longer branch. For this initial policy rollout use `86f1fda` as the exclusive baseline. Do not rewrite earlier published history. Run `python3 tools/test_check_docs.py` for the disposable Git fixtures.

The checker reads committed history only. It rejects an unavailable, unrelated or empty range, merge commits on the topic branch, missing Docs or Checks trailers, and named guides that are not added or modified non-empty regular `.md` or `.mdx` files in that same commit. A later documentation dump cannot rescue an earlier undocumented change. Check linear work before integration. If blocked, report the offending revision and fix the series before sharing, without rewriting shared history. Never move the base just to get a pass.

This local check does not install hooks or enforce remote branch protection. It cannot establish that the guide is relevant, the checks ran or the diff has one purpose. Those are required review decisions. Do not substitute a green script for reading the diff and following the guide.

## Pull request enforcement

[Documentation per commit](.github/workflows/documentation.yml) runs on pull requests without path filters. It checks the actual head against its common ancestor with the target, using the checker from the target rather than the proposed one. For the initial planning PR (#1) only, the starting main revision `43967c4` lacks a checker. Require the already published policy commit `c467635` in its ancestry and check every commit after `86f1fda`. Once main advances, this exception no longer applies. Do not rebase away the rollout history.

The intended main rules require a PR, a fresh independent approval, resolved discussions and a passing **Documentation per commit** check from GitHub Actions. Disallow force pushes, deletion and bypasses. Use merge commits for integration to retain reviewed SHAs; keep the topic series linear. A new commit requires fresh review. Require reviewers to read each changed guide, especially changes to the policy or workflow itself. GitHub can require an approval, not prove someone read the docs.

Verify on GitHub before claiming enforcement: inspect effective rules on main and the matching PR run for the current head. In a disposable branch, a code-only commit must fail even after a later docs commit. An independently documented change must pass. If a check is missing, inspect the event, target, runner permissions and exact SHA; do not bypass it.

**Trust boundary.** A PR can edit its own Actions definition. A same-name green job alone is not approval. Require fresh code-owner review of workflow definitions, this policy, agent instructions, the checker, its tests and CODEOWNERS itself. The trusted reviewer inspects the actual diff and independently checks the range using a known-good checker outside the proposed tree. Reject skipped, renamed or substituted checks. GitHub reads CODEOWNERS from the base: for PR #1 the repository administrator must perform this review manually before merging. Keep at least one eligible reviewer other than the author and last pusher; never bypass review to resolve a staffing gap.
