# Measure parallel server checks

The first pilot used base `9c8749e5833677e8f68de4f4a11820a27ca402e0`.
The [workflow](../../.github/workflows/checks.yml) now runs after merge, on dispatch and for critical or unmapped changes before merge. See [merge and release evidence](../../CONTRIBUTING.md#merge-and-release-evidence).
Keep [independent reviews and the manual train](../../CONTRIBUTING.md#pull-request-enforcement).
A check name in YAML does not establish a branch rule.

## Why this boundary

Completed GitHub job logs report 638 Admin tests, then 1,117 server tests
serially. The last case of `prepare.test.ts` was server case 595 in both
runs. The table uses Node's durations for the original suites and the log
timestamp at that boundary to estimate the two parallel loads in minutes
and seconds. It assigns Admin to the shorter side.

| Original job | Admin measured | Server measured | Early estimate | Late estimate |
| --- | ---: | ---: | ---: | ---: |
| [167](https://github.com/wibletworks/wiblet/actions/runs/51879781947/job/160396202943) | 0:14 | 31:21 | 15:34 | 16:01 |
| [169](https://github.com/wibletworks/wiblet/actions/runs/51885512081/job/160414645503) | 0:17 | 41:23 | 20:17 | 21:24 |

These are projections from serial runs. Queue delays, a second database
setup, runner variation, other jobs and the final aggregation affect wall
time. A separate Admin runner would save at most 17 seconds in these samples.
The split adds one database runner and a short aggregation job per PR.
The [first pilot](https://github.com/wibletworks/wiblet/actions/runs/51892770025)
finished in 20m06s against 41m59s for #169, from creation to last update. All 1,755 cases passed, but both
jobs rejected an unexpected output and the aggregate failed. The log omitted
its path. The server's own private test state reproduced this failure offline.
The mended pilot then passed whole twice. Times run from the first job's
start to the last job's finish, and runner minutes add up every job.

| Run | Early | Late | Whole run | Runner minutes | Joined with main |
| --- | ---: | ---: | ---: | ---: | --- |
| [First](https://github.com/wibletworks/wiblet/actions/runs/51898647971) | 15m49s | 23m59s | 24m43s | 91 | `c1951a05` |
| [Second](https://github.com/wibletworks/wiblet/actions/runs/51906060285) | 20m28s | 19m04s | 20m33s | 88 | `c1951a05` |

In the second run Admin passed 650 cases, early 595 and late 528, with
nothing skipped. Two runs show that the split works. They are too few to
promise a time, and nobody has compared runner minutes with a serial run.

**Read what a run checked out.** GitHub can show today's main as the base
of a pull request while its run used an older join. Take the commit from
`HEAD is now at` in the job's log and compare both parents before you count
a green run as proof.

**Refresh the base before you push again.** After main moves, GitHub can keep
the old base on an open pull request but check out the join with the new one.
Focused tests then stop with two different commits under `Expected values to be
strictly equal`, before any test runs. That happened to #221. Running the job
again sends the same old base. Set the base to main again, check that the answer
is main's commit, then push the next real commit:

```sh
gh api -X PATCH repos/wibletworks/wiblet/pulls/<number> -f base=main -q .base.sha
```

## Keep preview output outside the checkout

In the [second late partition](https://github.com/wibletworks/wiblet/actions/runs/51895628739/job/160447003183),
528 cases passed before the final guard reported name digest `6b3af550c9c2`.
That digest matches `starter/site/wiblet-env.d.ts`. The [project test](../../apps/server/test/project.test.ts)
previewed the checked-in starter. [Preview](../../apps/server/src/preview.ts)
calls [keepTypes](../../apps/server/src/types.ts), which writes that declaration
beside the project. The file is ignored by Git and still fails the output check.

The test now previews a private copy without any pre-existing declaration,
checks that the editor types are generated there and removes the copy after
stopping preview. On a fresh disposable checkout after dependency setup, run
`node --test apps/server/test/project.test.ts` and inspect
`git ls-files --others --directory`. Only the dependency directories below
should remain. The guard labels the known starter declaration and reports
a fixed location, filesystem type and name digest for other checkout output.
It never prints arbitrary names or file contents.

## Coverage contract

The [runner](../../tools/ci-shards.mjs) checks the original package scripts
and [required file list](../../tools/ci-shards.json) before testing. It
expands the same patterns, includes new matching files and refuses missing
entries, duplicates, symlink files and unassigned nested server suites.
Each Ubuntu runner starts from a clean checkout of the event SHA and uses
its own database setup. After installation, before running each suite and
immediately before emitting proof, the guard compares the event SHA,
index tree and every tracked file's bytes, type and executable bit with
the Git tree. Both jobs refuse all untracked and ignored output before
preparation. After the frozen install and through the start of Server, only
`node_modules/` at the root and under `apps/admin`, `apps/bridge` and
`apps/server` may remain.

Immediately before Server, the runner exclusively creates a fresh private
`.wiblet-local/` and three private directories there. Both partitions use
[Bridge](../../apps/server/test/bridge-kit.ts), release and login fixtures.
Only at the final check does the runner require these four additional files
from the [checkout helpers](../../apps/server/src/checkout.ts).

| Directory under `.wiblet-local/` | Exact files |
| --- | --- |
| `test/` | `state.json` and `fixture-login.json` |
| `test-bridge/` | `state.json` |
| `test-releases/` | `state.json` |

The same account must own the original directories (0700) and single-link
regular files (0600). State and login must match the writers' bounded JSON
formats. Missing entries, siblings, symlinks or replacements of the reserved
directories fail the job. Diagnostics identify a known path or the parent
and a digest of the unexpected name. Never upload the files or their values.
Keep these checks on disposable runners. They cannot prove database cleanup,
detect writes restored between checks or authenticate dependencies inside
the allowed directories.

No shared daemon, database, cached result or Mac
allocation is needed. Keep the original commands for local full runs.

The counts here are those of main `04a06187`, with the list as it is in
`ci-shards.json`. Files added since then run too. A checkout older than that
main lacks some of them, so join it with main before you run a part.

- Early runs all 65 Admin files in the Admin directory with the tsx loader,
  then 62 server files sorting before `project.test.ts`, including MCP.
- Late runs the other 47 server files beginning with `project.test.ts`.
  Each server process keeps concurrency one and the original 60-minute job limit.
- Node 24 must report passing cases for each entry file, a matching
  overall total and no skips, cancellations or TODOs. The minimums are 678, 731 and
  552 cases respectively. Every existing file also has its own minimum.
  Admin counts come from service-free runs. Server counts
  come from the serial job for PR 169, matching case titles in source
  order. The last Bridge secrets case and first two generated room cases
  were checked against their definitions to resolve ambiguous boundaries.
  The tour in #170 added 12 Admin and 6 late server cases, and the way to the
  test site in #172 added 6 Admin cases. #173 added 5 Admin cases, #184 added 11
  early server cases, and #194 added 1 Admin case. #221 added 7 late
  server cases. #224, #225, #226 and #231, landed together with #220, #228 and
  #229, added 32 early and 5 late ones, and #233 in the same batch 13 early and 7
  late ones. #236 added 27 early ones and #232 added 2. These were counted in a run of their
  files on the joined source.
  The search for release tasks added 2 Admin, 7 early and 4 late cases.
  Many searches at once added 1 late case.
  The Components screen added 8 Admin cases.
  The unconnected component read added 6 early ones.
  Replacing a lost authenticator added 9 early ones.
  Its page added 1 Admin case.
  Connecting it added 1 early case.
  Its request limit added 1 early case.
  The analytics offer added 2 Admin cases and 4 early ones.
  Field discussions added 3 Admin and 23 early server cases.
  Newly matched files must
  report at least one case until they are listed with their own minimum. When you
  add, rename or remove tests on purpose, change the file's entry in
  `tools/ci-shards.json`, the totals in `tools/ci-shards.mjs` and the numbers
  here in the same commit.
- **Admin and server** always evaluates both named dependencies. Each successful
  result must bind its partition to the event SHA, run ID and current attempt.
  The checked-out tree and partition digest must agree. A partial rerun with
  stale results fails. Investigate first and rerun both shards together in a
  fresh attempt if authorized. Never treat a cancelled workflow as success.

## Check it and roll it back

From a clean checkout with Node 24, Bash and jq, run
`node --test tools/ci-shards.test.mjs`. The [offline tests](../../tools/ci-shards.test.mjs)
exercise inventory, Node reporting and the aggregate shell step without Docker.

Before you change the split, have it reviewed independently and see a whole
hosted run pass on the exact head: both parts, the combined check, the actual
files and the case totals. Stop on lost coverage or a failed cleanup. No serial
run on the same source has been compared, so the times above do not prove what the
split saves or costs.

To go back to one serial job, revert the workflow, `tools/ci-shards.*` and the
guides that describe them together. The private copy in `project.test.ts` can
stay. This guide promises no running time and no branch rule.
