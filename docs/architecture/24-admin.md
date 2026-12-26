# 24 · Admin and preview editing

**G0 product direction.** Pages open in Preview. Collection records open in Fields. Both edit the same draft. A reviewer should be able to tell what is saved, what visitors see and what would change without leaving the task. These are requirements, not a working editor.

## Look and behave as one app

The owner approved one design for every screen on 25/12/2026. The sidebar lies on a desk and all work happens on one sheet beside it, with one row of title, state and actions across its top. Lists of plain rows replace boxes. State stays one word in one place. A small sign beside a field marks what needs attention, and its words open in a tip and are read out with the field. **Nothing on screen shifts by itself:** what may appear later has its place kept, or lies above the page. The site stays the loudest thing on screen. Screens are being rebuilt to this one by one. [How the admin looks and behaves](../../apps/admin/ui-guide.md) is the working rule for it, and governs where an earlier screen differs.

## Find the right field

Use a single-site workbench. Home starts with work needing attention. Someone new is offered [a short look round](22b-first-time-tour.md) there, once. Keep workspace and destination distinct. Give navigation text labels, which a person may [collapse to icons](../../apps/admin/ui-guide.md#a-screen), one clear primary action, and status in words in Day and Ink. The site retains its own theme. Use semantic controls and visible keyboard focus. Show read-only, saving, pending, rejected and disconnected states without relying on colour.

Show the side field sheet on first use, then remember the person’s preference. Provide a visible toggle and P. The sidebar has a visible toggle too, and Ctrl+B or ⌘B. In lists, Space selects and P peeks. Do not steal shortcuts from text input, composition, assistive navigation or site controls. Escape returns focus to the initiating control. Keep a full field sheet usable without a preview adapter. Offer a choice for multiple routes and no fake page for a record without one.

Start in **Edit**. Selecting a mapped link reveals its fields; **Browse** follows that same link inside the safe preview without mutating data. Indicate mode explicitly. Support selection by keyboard in both directions. Show the owner and permitted impact before editing a shared value. Distinguish changing the exhibition everywhere from selecting another feature on this page. Never silently create an override or disclose a restricted record.

## Trust the render, not the text

Use the [site renderer](06-rendering.md) with the same pinned template and projection for review and delivery. Instrument only a separate authenticated preview origin behind the gateway. A preview map relates occurrences to stable record and field IDs, slot, placement, revision, locale and render generation. A date range may have two fields; one field may occur on several pages. Neither text matching nor element order establishes identity. Leave undeclared markup fixed.

The frame may report selection, geometry and [what someone types](24a-editing-on-the-page.md), never authorise a write. Bind to the expected origin, frame, short-lived session and generation. Check the server map and current permissions. Drop stale messages, detach missing highlights and offer Fields rather than guessing. Keep management credentials, real submissions, payments and analytics out of the frame. Ship no mapping or admin scripts to visitors.

## Resume the task

Share draft state by site, workspace, record and locale across peek, full sheet and preview. Preserve unsaved values, selection, scroll anchor and return route across view changes. Keep local, saving and acknowledged revisions distinct. Show preview lag. Reconcile a lost acknowledgement by operation ID. Revalidate access on return, suppress protected data on revocation and follow [conflict rules](10-collaboration.md).

Fit the chosen viewport to available space, not a hard-coded scale. Keep actual size and reflow separate. When side-by-side panes become unusable, switch to a temporary panel or a single pane with Fields, Preview, Comments and History. Check 390 px, zoom to 200%, touch, keyboard and focus restoration. A disabled replacement must leave a usable built-in route. [The full screen preview](24b-full-screen-preview.md) gives the whole window to the draft, as a visitor would have it.

## Correct a published date

1. Start **Correcting live** from the actual release. Keep its identity, included date and excluded cover and copy visible. Compare remains available when Freeze is blocked. Only unresolved review blockers on included material or dependencies block this correction. Recheck late blockers before activation without disclosing restricted threads.
2. Freeze a candidate. A later draft edit must not alter it. Keep an agent proposal intact if any field is stale; regenerate or explicitly split it for fresh review. Never partially apply it silently.
3. Follow [publishing](08-publishing.md). Show saved, frozen, approved, active and verified separately with freshness. A failed verification does not imply failed activation. Reconcile before offering retry or restore.
4. Ask an unfamiliar editor which date visitors see, what remains excluded and what the next action does. A wrong answer fails the interaction check. Separately inspect the emitted page and listing with management stopped.

**Proof boundary.** The synthetic prototype tests comprehension. G1A must map a reordered date range to Opens and Closes and focus the intended field even with the sheet hidden. G1B must deliver only the reviewed change. Neither needs a general visual editor. See the [gate criteria](../roadmap.md).
