# Capture a Test notice in memory

[Owner guide](resend.md) · [Registry](provider-registry.md) · [Adapter](resend-api.md)

This developer exercise uses a trusted local checkout and Node 24. Run from the repository root without a service, account or API key.

```sh
node --test tools/resend-check/capture.test.mts internal/plugin/providers.test.mts plugins/resend/adapter.test.ts
node --input-type=module <<'JS'
import { captureLab } from './tools/resend-check/capture.mts'
const lab = captureLab('test')
const revision = () => lab.revision('owner')
console.log(lab.status('owner'))
lab.change('owner', revision(), 'configure')
lab.change('owner', revision(), 'select')
console.log(lab.status('owner'))
console.log(await lab.test('owner', revision(), 'first'))
console.log(lab.captures('owner'))
JS
```

Expect a registered provider without a selection, then a configured and selected provider with delivery still off. One capture contains a Test subject, a short message and two invented addresses. There is no request to Resend or evidence of acceptance. Ending the process clears all state.

## Host contract

The [fixture](../../tools/resend-check/capture.mts) checks the installed Forms 1.0.4 and Resend 0.2.1 package digests before importing the local adapter. Forms has no email grant. Only a distinct in-memory 1.1.0 candidate declares the optional notice. Use a stationary checkout. Inventory validation does not isolate executing code.

- One instance holds one stage. Only the synthetic Test owner may change settings or start tests. The role argument is a fixture input. It provides no authentication or agent authorisation. Production stays unavailable. No configuration is inherited.
- Read the current revision before a change. Configure supplies fixed example settings and a simulated presence flag. Select binds the one reviewed provider and approves the one fixed template and office. Revoke removes the selection. Clear removes both. Each successful change advances the generation. No command accepts addresses, secrets, URLs or message content.
- Status reports version 1, provider, stage, capability, selection and configured flags. Delivery stays off. An injected trusted inspection function can compare this projection with the integration contract on a copied snapshot. A mismatch, generation change during inspection or failed read returns only unavailable. Never display an earlier successful result after a failure. Status alone grants no permission.
- A fresh test uses a host job UUID and the generic registry decision. The enabled flag exercises selection in memory only. A competing edit can run before the final check. Resolution, fixed adapter preparation and the inbox append run synchronously over private state in one JavaScript event loop. No foreign callback or yield separates them. This models a critical section within this fixture only. It proves no PostgreSQL lock, concurrent process fencing or delivery guarantee.
- The same event ID keeps its first outcome, including off or held. A pending duplicate initiates nothing. A denied call reserves nothing. At 30 distinct admitted events, new tests report full. Only the prepared body is retained. A fresh copy is returned to the synthetic owner.

The [tests](../../tools/resend-check/capture.test.mts) cover selection, stale changes, competing tests, revoke followed by reselect, stage and role isolation, bounds and the exact local body. The separate browser prototype and the installed admin have no connection to this fixture.
