# Review one change or a complete release

Use this checklist for each independently reversible change and again on the combined release. A passing change says nothing about the rest of the release. Only the owner can authorise release. Use invented data and local substitutes for external services. Never put credentials or customer records in review evidence.

Read the [specification](specification.md), [accepted decisions](decisions/direction.md), [roadmap](roadmap.md) and [quality contract](architecture/32-quality.md). P numbers refer to the specification. Chapter numbers include their lettered additions. Follow confirmed decisions where proposals disagree. Record any unresolved conflict as blocked.

## What to demonstrate

This table drives the checker. Every row starts incomplete. Evidence from an earlier build helps plan a check but cannot pass the current one. Paths below are starting points or named exercises to add where missing. Include the actual commands, observed results, environment, failure evidence and exact build identifiers in the attached records.

| Check | Requirement | Check and expected outcome |
| --- | --- | --- |
| SPEC | P1–P12 · applicable chapters | Compare the complete diff and dependencies with accepted decisions. List affected clauses, positive and failure cases, source and tests, outstanding defects and reasons for every exclusion. Check that the selected rows cover the change. |
| DOCS | P8 · 20a, 21, 32 | Follow the [contributor rules](../CONTRIBUTING.md) per commit. Run the affected guides from a clean start. Check labels, permissions, recovery, examples, agent and developer contracts, migration advice, links and search. For internal work verify the maintainer procedure. |
| MCP | P5 · 13, 16, 23 | Compare changed outcomes with authorised admin, HTTP, CLI, SDK and MCP paths. Verify discovery and invocation under full and granular keys, denial, sponsor revocation, stage and field boundaries, stale revision, retry and receipt. Record human-only ceremonies. For no operation change, prove unchanged reach and document why no adapter is needed. |
| CI | P8, P9 · 26, 32 | Reproduce from an isolated checkout with declared inputs only. Match tested commit, tree, lockfiles, runner, commands and artifact digests. Compare selected suites to changed tests and workflow globs. Explain exclusions. A missing required suite, skipped job or run on a different merge result blocks. |
| TOOL | P8 · 26, 32 | Exercise contributor tooling on a clean branch. Prove invalid input fails, correct input succeeds, and the expected workflow remains usable. |
| G1A | P1, P2, P6, P10 · 01, 09–11, 24 | Follow [editing evidence](evidence/g1a/README.md) and [collection cases](evidence/g1/README.md). Claim empty, import, edit concurrently, merge or resolve, retry and undo. Test restricted fields, schema evolution, media replacement, stable references and stale writes. Include new developer, editor and screen-reader sessions. |
| G1B | P4, P6, P12 · 03–06, 08 | Repeat [publication](evidence/g1b/README.md) with a fresh participant. Correct only the live date. Freeze references, require independent approval, change draft afterwards, interrupt activation, reconcile, cold-read without management and restore. Exercise conditional field loss at record 4 and 51. |
| G2 | P4, P6, P7 · 07a, 08a, 12, 32 | Run [stage evidence](evidence/g2/README.md), release-races and release-late. Race a correction with promotion, reject stale reports, verify different builds, independent databases and permissions. Stop and upgrade one stage while two serve. Repeat the human session and real phone check. |
| G3 | P3, P4, P12 · 02, 07, 14 | Run [G3 cases](architecture/07d-what-g3-builds.md) on the integrated install. Activate independently per stage. Submit old and current forms across instances and repeated placements. Reject attachments and unauthorised moderation. Lose acknowledgements, restart, disable under load and recover one receipt and one optional mock intent. Measure the documented budgets. |
| KEYS | P3, P4 · 07b, 16, 23 | Exercise made-up stage credentials, missing binding blocking activation, owner-confirmed explicit reuse, no automatic propagation, sealed retry, rotation, revoke, file precedence, redacted audit and private-folder loss. Verify ordinary publishers and agents cannot read values. |
| SDK | P3, P12 · 02–05, 14, 15, 20, 25, 26 | An external author builds and packages a neutral plugin using published contracts alone. Verify exact dependency closure, provenance, isolated execution, stage grants, compatible upgrade, removal, inbox permissions and recovery with the plugin disabled. Record package digest and host versions. |
| MANUAL | P5, P8 · 20a, 28 | Open authenticated /docs from the packaged admin offline. Compare permitted core, site and installed plugin topics with MCP search and contextual Help. Upgrade, revoke access, roll back and verify current versions and recovery reader. |
| PARITY | P5 · 13–19, 28, 29 | Inventory actual tasks across editing, media, structure, releases, people, Bridge, plugins, services and operations. Map each to registered transports or an explicit human-only rule. Run equivalent allowed and denied journeys from identical starting state. Verify new packages and revoked grants change discovery and execution together. |
| AUTH | P4, P5 · 16, 22, 23 | In a production-like isolated setup test local claim, privileged MFA or verified passkeys, fresh verification, session termination, access recovery, TLS and least privilege. Confirm recovery cannot bypass role and stage restrictions. |
| RESTORE | P11 · 07, 22, 27, 29–31 | Lose the original host and registry. Restore the portable bundle on an empty compatible host. Compare data, drafts, releases, media, source, dependency pins, plugin state and receipts. Rebind credentials explicitly. Verify no duplicate effects, retention limits, recovery time and tolerated loss. |
| SOURCE | P9, P11 · 20–22, 25–27, 33 | Rebuild each supported artifact from pinned inputs. Compare exact corresponding source, licence and notices, brand permissions and SPDX or CycloneDX SBOM against actual package and image contents per architecture. Verify offline install and independent rollback. |
| G4 | P2, P7, P8, P12 · 04–06, 11, 12, 24, 28 | Rehearse the private portfolio and catalogue on real devices. Check keyboard and screen-reader use, saved work, navigation, contact links, synthetic enquiry, semantic HTML, canonical URLs and measured performance against agreed budgets. |
| G5 | P4, P7, P11 · 08, 12, 29–33 | Rehearse cutover with synthetic data. Verify old URL inventory, redirects, noindex, accessibility, privacy, operational ownership, supported upgrade and failed migration recovery, exact candidate digest, independent restoration and rollback. Record remaining owner decisions. |

## Run the review

1. Freeze the candidate in a clean checkout. Choose the last commit before the work as BASE. An independent coordinator fixes the scope before collecting evidence. For a change use `piece` and one or more affected row IDs. SPEC, DOCS, MCP and CI are always included. For a complete release use `release` without IDs. It includes every product row. TOOL is automatically included for releases too.
2. Keep the generated JSON and all evidence beside it outside the checkout. Use a new private directory for each review. The following example reviews this checker after its commit. Replace the base for a longer series.

```sh
BASE=$(git rev-parse HEAD^)
REVIEW=$(mktemp -d)
python3 tools/acceptance.py init "$BASE" piece TOOL > "$REVIEW/review.json"
python3 tools/acceptance.py check "$BASE" piece TOOL --record "$REVIEW/review.json"
```

3. The first check must stop. Keep generated Git authors and co-authors, add all implementation agent IDs and aliases to `authors`. Assign independent reviewers for SPEC, DOCS and MCP. Use three separate reviewer identities. Nobody who implemented the change can sign any row. Other rows may use the same independent reviewers. Verify actual independence against the assignment and review history, especially when agents share a Git identity.
4. For each row record `status` as `incomplete` for missing work, `blocked` for an unresolved dependency or failed check, `pass` for verified results, or `na` for an excluded case with specific rationale. Put the reason, owner and next check in `finding`. All three audits and CI must pass even for internal changes. A complete release cannot exclude product rows. A piece must pass at least one selected topic. An excluded topic still needs independent evidence.
5. For each completed row set `reviewer` to a stable identity, repeat the full candidate hash in `revision`, and name a dedicated local report in `file`, for example `spec.txt`. Use the report format below. Keep private evidence out of Git.
6. Repeat the check with the independently chosen base and scope. For release use `python3 tools/acceptance.py check "$BASE" release --record "$REVIEW/review.json"`. Preserve the record and reports with the review. Start again on any changed head. Recheck the integrated result even when individual pieces passed.

## Bind each report to its finding

Use a different UTF-8 text file for each completed row. The first line must be one JSON object with exactly the fields returned by `header` in [the checker](../tools/acceptance.py). It identifies the gate, mode, base, revision, tree, sorted scope including mandatory checks, reviewer, disposition (row status), exact finding and filename. Missing, additional or duplicate keys stop the review. Older free-form reports must be reviewed again. Changing a digest alone cannot move a report between gates or turn an exclusion into a pass.

After completing the SPEC row except for its digest, print its expected first line from the repository root. Replace SPEC with the row being reviewed.

```sh
python3 -B -c 'import json, sys
from tools.acceptance import header, unique
with open(sys.argv[1]) as source:
    print(json.dumps(header(json.load(source, object_pairs_hook=unique), sys.argv[2])))' "$REVIEW/review.json" SPEC
```

The independent reviewer checks that line against the assignment and includes it at the start of their report. Below it describe scope, commands, results and references to durable logs. A blank body fails. Set `sha256` to the lowercase digest of the complete file from `shasum -a 256 "$REVIEW/spec.txt"`. Filenames must be distinct even ignoring case. Digests must also be distinct. The digest detects changed bytes against the supplied record. Anyone able to rewrite both files can replace both. The coordinator must compare each original submission with the record, confirm the author independently and resolve contradictions between the header, report and actual results.

Exit zero means the supplied evidence meets the structural rules for that scope. The checker cannot authenticate people, validate report conclusions or detect omitted implementation aliases. An independent coordinator must inspect those, confirm the selected scope and verify CI against the candidate. No branch protection, publication or deployment is changed. Run `python3 -B -m unittest discover -s tools -p test_acceptance.py` to verify the checker.
