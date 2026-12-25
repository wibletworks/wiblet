# G0 · Decisions before implementation

Read the [accepted direction](direction.md) first. The [initial G0 experiments](G0.md) are evidence, not final recommendations. Implementation checks remain open. Use the same [gallery workflow](../../README.md) for every option. [Gate requirements](../roadmap.md) take precedence over this checklist.

| ID | Question | Evidence to bring back |
| --- | --- | --- |
| 001 | Adopt, extend or build? | Compare a maintained CMS, reusable components and a custom core. Show missing behaviour, upgrade effort, licences and operating cost. |
| 002 | Who owns shared content? | Two exhibitions share an artist. Correct a live error while another draft exists. Show the impact of each edit. |
| 003 | What does approval freeze? | Trace template, plugin, asset and content revisions through an interrupted publish and rollback. |
| 004 | Who may act? | Run the same allowed, denied, expired and delegated actions through the admin, HTTP and MCP. |
| 005 | Can the preview match delivery? | Demonstrate the same candidate in preview and on an isolated frontend, including a text change without recompiling source. |
| 006 | Can a second host restore the site? | Trace a custom collection, plugin field and theme through export and import. Test a missing dependency. Compare licence choices. The [licence is decided](direction.md#licence--25122026); the rest is open. |
| 007 | Can an unfamiliar editor explain what is live? | Observe a task without coaching. Record what the editor thinks is saved, reviewed and visible. |
| 008 | Can a lost Bridge be recovered, and who may write while it is cut off? | Run the [outage and recovery checks](../architecture/07-bridge.md) with synthetic data on a disposable Bridge and management server with separate volumes. Record the loss window, restore time, any duplicate send and what the owner is told. Compare continuous archiving with periodic copies. The owner has [decided](direction.md#bridge-loss-and-operating-contract--25122026) that the management server is an extra backup destination; the rest is open. |

| 009 | Where do the platform, the public Plugin SDK and independent plugins belong? | [Agreed direction and acceptance before extraction](009-plugin-repositories.md). No repository or runtime has been created by this decision. |

Write one `NNN-short-title.md` per decision when there is evidence. Include status, context, alternatives, a reproducible test, observed results, trade-offs, decision and revisit trigger. Link the record here. Until then, don’t treat a suggested stack as a commitment.
