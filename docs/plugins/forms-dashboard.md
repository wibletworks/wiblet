# Add an enquiry dashboard to a project

**Design preview for site developers.** Keep the [Forms package](../../plugins/forms/plugin.json) unchanged. The project owns the layout, the labels and its registration with Wiblet. The standard **Enquiries** list stays available. Only the offline exercise below works today.

## Plan the registration

Imagine a workshop whose staff need a short list of new questions. A project developer wants a **Workshop follow-up** page beside **Enquiries**. Use this registration plan when Wiblet publishes the admin page API. These are design choices, not configuration keys.

| Registration choice | Workshop example |
| --- | --- |
| Owner and location | This project, in the admin only. Keep it out of visitor pages, previews and site builds. |
| Source | The reviewed Forms package for this site and stage. Check the publisher, ID, version and approved digest. |
| Audience | People who may read enquiries in the current stage. Registration grants nothing. |
| Layout | Show the stage, then New and Open lists. Show only a form label and state for each permitted row. Use the standard detail view for follow-up. |
| Optional controls | Offer **Mark handled** only to an authorised handler. Keep note editing in the standard view until draft recovery is available. |
| Fallback | Remove this registration to return to the standard list. Keep Forms and its records in place. |

A site developer can design this page with invented rows without permission to see a single enquiry. An owner still chooses readers and handlers separately on each stage. An editor has no implied right. The current draft tools cannot read or act on enquiries. An agent can prepare code with synthetic examples. The [target policy](../specification.md#full-owner-and-never-expires) requires the same stage and action checks as for an equivalent person.

## Bind to the public operations

These are the operation names and rights in **Forms 1.0.4, contract 1**. Treat the names as stable for this pinned example. Check them again before upgrading. The public declaration is not a callable admin client.

| Forms operation | Required right | What the dashboard can request |
| --- | --- | --- |
| `read` | `read` | List permitted enquiries. Ask the host for just the authorised projection. Filter to new and open within that result. |
| `sort` | `handle` | Move one enquiry to new, open, handled or spam. Use handled for the workshop action. |
| `note` | `handle` | Change only the note. Never rewrite a submitted answer. |

**Handle is a right.** There is no operation named handle. The page requires read throughout and additionally requires handle for either change. Leave visitor submission, export and permanent deletion out of this page. A personal-data marker is no grant to a project. Never query tables, read private files or import implementation modules.

Wiblet must check each request as the signed-in person against the approved page, enabled plugin, site and current stage. Reject unauthorised requests before returning even counts. The host must restrict rows and fields **before** project code sees them. Never fetch full records to hide fields in the browser. Keep names, messages, addresses, notes and extra answers out of this example, including logs and caches.

## Try the layout offline

Run this from the repository root with Python 3. It reads the public declaration and draws two invented summaries. It uses no sessions, credentials, network or installation.

```sh
python3 - <<'PY'
import json
from pathlib import Path

package = json.loads(Path("plugins/forms/plugin.json").read_text())
assert (package["publisher"], package["id"], package["version"], package["contract"]) == (
    "wiblet-works", "forms", "1.0.4", 1)
ops = package["operations"]
assert ops["read"] == {"by": "read", "do": "list", "of": "enquiry"}
assert ops["sort"] == {"by": "handle", "do": "move", "in": "enquiry",
                       "to": ["new", "open", "handled", "spam"]}
assert ops["note"] == {"by": "handle", "do": "set", "in": "enquiry", "columns": ["note"]}

# Invented display data only. These tuples are not an API response format.
summaries = [("question", "open"), ("enquiry", "handled"), ("enquiry", "new")]
labels = {"question": "Short question", "enquiry": "Workshop enquiry"}
print("Workshop follow-up · Test")
for state in ("new", "open"):
    for form, current in summaries:
        if state == current:
            print(state.title(), labels[form], sep=" · ")
PY
```

Expect **Workshop follow-up · Test**, then **New · Workshop enquiry** and **Open · Short question**. The handled row stays out of the list. A failed assertion means the example needs review against the package. Nothing is saved or sent.

## Check the page when registration exists

1. Try a reader on Test. They should see the two permitted summaries and no action buttons. A direct change request must also fail. Try an editor without read, including a direct page visit. Show **You do not have access to enquiries** without any counts.
2. As a reader with handle, use the keyboard to mark one entry handled. The host must bind the action to the selected row, current version and one attempt key. Confirm the save before refreshing the list. If another person changed the entry, reload it and review their change. After an uncertain result reconcile the same attempt before acting again.
3. Revoke access or change stage while a read is pending. Clear the view, discard late replies and recheck access. A Test grant must never reveal Production rows. A failed read should report that the list is unavailable, never that it is empty.
4. Disable the custom page during a task. Return to the authorised standard view and check the last saved state. No permission, stored enquiry or notification setting should change.

## What still needs a public contract

The [plugin design](../architecture/02a-plugin-system.md) describes a plugin’s own screen. It does not delegate those operations to a project. Wiblet still needs to publish project page registration, session and stage binding, permitted operation references, safe field selection, pagination, row references, versioned action requests, retry results and fallback behaviour. Until these exist, leave the custom page unregistered. Do not invent an endpoint or put session secrets into project code.

The [Forms developer guide](../../plugins/forms/guides/build.md) and [user manual](../../plugins/forms/guides/use.md) cover the underlying workflow. This exercise checks the declaration and layout only. It supplies no evidence of runtime authorisation or accessibility.
