# Resend email for enquiry notices

**Offline preview only.** You can try the settings and activity screens in a separate local preview. The installed admin has no live connection or sending controls. Leave real addresses and API keys out of Wiblet. You can [try a simulated notice](resend-api.md) on your computer with no account or installation.

An enquiry receipt means Wiblet kept the entry. Email is optional. The proposed notice says “A new enquiry is ready to read in Wiblet.” It goes to one office mailbox chosen by the owner. It contains no visitor name, reply address, answers, attachments or link. Anyone with access to that mailbox could learn when someone wrote. Reading the enquiry itself still requires separate permission.

## Try the settings screens

Open the local preview file created by [the developer instructions](resend-admin.md). No account is required. The owner, site and enquiries are examples.

1. Start in **Test**. Resend is registered, but **Email provider** is **None**. The connection stays offline. The dots beside **Sending key** are an illustration. No key is stored.
2. Choose an example **From address**, then select **Resend** as the provider. Changing the sender later clears that selection.
3. Choose **Capture test**. Open **Activity** to see the example subject and sender under **Local tests**. A capture means the browser kept a local example. It says nothing about delivery. The other outcomes below it illustrate cases an owner might need to investigate.
4. Switch to **Dev** to see a missing sender and key. **Production** stays switched off. Return to Test to find the original capture. Choosing another sender never changes or replays an earlier notice.

The preview keeps up to 30 tests in this tab. Reload to clear the examples and reset your choices. It cannot contact a provider or change a site.

## What installed and off means

An operator can now [check a private copy and keep it switched off](offline-store.md). Check the package name, publisher, version and reviewed digest. Expect **off** when the operator opens the store again. This adds no sender, key, permission or active connection. If the digest changed, stop and review the replacement. Never remove a declaration to make it pass.

## What happens to an earlier enquiry

In the [local worker check](email-dispatch.md), only a newly saved request with alerts allowed could reach the simulated mailbox. Cancelling the save left nothing for the worker. No email left the computer.

The [combined offline exercise](email-admission.md) saved four invented enquiries and requested just one alert. The first two had alerts off. The third had an unavailable service. Reconnecting later left those three alone, even after restarting the check’s database. Only the fourth, new enquiry requested a notice. Opening its receipt again requested nothing more.

The [PostgreSQL check](email-admission.md#try-postgresql-with-the-forms-examples) confirmed that the enquiry and its alert decision save together. Even when the reply was lost, submitting the same request again left just one alert request. Removing the example answers leaves the original receipt and alert status in place so the same request cannot trigger a new notice. A waiting job means **Alert requested**. It gives no delivery confirmation. If a visitor already has a receipt, look up the enquiry instead of asking them to start again.

The current Forms package still works independently of email. The check uses a temporary version with optional alerts to demonstrate the future path. There is no live setting to change.

## What the mock delivery check shows

The [local delivery check](email-dispatch.md) simulates a provider accepting a notice. No message leaves the computer. If approval changes while an alert is waiting, the check holds the original job. Correcting the setting applies to new enquiries only. If a send might already have happened, the result is **Unknown**. Ask the operator to reconcile the original attempt before considering another message.

## Prepare for a future connection

1. Decide who should receive the notice and who may read entries. Keep the mailbox under your control. A visitor cannot choose where a notice goes. Describe the notification and the data shared with the provider in your privacy information.
2. Choose a sender on a verified domain. Resend would see this address, the office address, the notice and a request identifier. Plan a separate [Sending access key restricted to that domain](https://resend.com/docs/dashboard/api-keys/permissions) for each stage that needs mail. Do not grant full account access or share keys with a site developer or agent.
3. Keep Development and Test on local capture and Production off until separately approved. An owner must approve the provider, addresses and Forms notices for each stage. Sharing an external key would require a separate owner decision and warning. A test could then spend live quota or contact real people. This preview offers no sharing or sending switch.
4. Review a captured notice before deciding about a live connection. Development and Test notices carry a stage label. Adding a provider never selects it. Publishing a page gives nobody permission to change mail settings.

## What to do when a notice is missing

These are the outcomes modelled in the [offline checks](resend-api.md). There is no inbox or delivery tracker here.

| Outcome | Next action |
| --- | --- |
| Suppressed | Mail was off or set to local capture when the enquiry arrived. Turning it on applies only to new enquiries. A captured copy stays on its original stage. |
| Alerts unavailable | The chosen service could not prepare the notice. Check the sender and office addresses. Correcting an address applies only to new enquiries. |
| Denied | Read the stored enquiries directly when Forms is available. Ask the owner to check the stage and recipient. Connecting later must never send a backlog. |
| Accepted | The provider took the request. Delivery is unconfirmed. Check the mailbox and spam folder. |
| Waiting or quota reached | Leave a short delay to the worker. If it stops, have the owner check provider limits. Do not submit the form again. |
| Failed | Check the sender domain, address and key permissions with the owner. Keep the entry. |
| Held | The worker could not confirm the original approval. Check the stage settings. Restoring access will not release that notice. |
| Unknown or conflicting | Stop even if a worker later reports success. Ask the owner to compare the original attempt with provider records. Another message could arrive twice. Any intentional resend requires a fresh, recorded decision. |

If a worker stops after requesting an alert, check the saved alert status before taking action. The worker also stops if it sees its clock move backwards. A message can still arrive while its status is Unknown. Keep the original enquiry and ask the owner to check provider records before considering a new alert.

In the offline check, switching off alerts before the worker starts the message blocks it. Switching them back on does not release the blocked notice. Switching off cannot recall a request that already started.

If the address changes or a key may have leaked, suspend the connection and revoke the affected key at the provider. Review waiting notices separately before authorising a replacement. Never forward old notices to a new mailbox automatically.
