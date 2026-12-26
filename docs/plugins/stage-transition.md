# Choosing a package version on private Test

Owners review installation and use separately. In the [local rehearsal](../../internal/plugin/stage-transition.test.mts), installing a second version keeps the original selection. Switching requires a new decision for the exact retained copy and a newer signed release. To go back, choose a previously selected, still approved copy and issue a **new** release. This changes the selection only. It cannot reverse a database migration.

Withdrawing the selected copy leaves no selection. Withdrawing another copy leaves the selection alone. No fallback happens automatically. A withdrawn copy stays on disk and cannot be reselected in this model. Lost files must never prevent withdrawal. Reconcile a stale request against current state before asking again.

There is no new CLI, MCP operation, admin control or launcher. The [store](offline-store.md) still marks every copy OFF. The model changes no grants, data, routes or running code. Run `node --test internal/plugin/*.test.mts` with Node 24. The two-version test uses tracked Forms 1.0.4 and an invented 1.0.5.

## Integration contract

Use [stagePackages](../../internal/plugin/stage-transition.mts) only inside a trusted, serialized Test turn scoped to one installation, site, database, pairing epoch, owner key, publisher and plugin ID. Never take its callbacks or scope from the caller.

* The SDK owns package validation and signed acquisition. The host reopens the exact local OFF copy. It must verify the owner session, both current authorities and the confirmed signed exchange before returning a held decision. Copy only the projection from a successful read after the transaction completes. The receipt alone grants nothing. A missing dispatcher cannot be replaced by this model or a seeded file.
* The host independently supplies the exact approved action, target receipt, current revision and prior selection. Acquisition generation, selection revision and release generation have distinct lifetimes. Rechecking the same confirmed installation against the current revision leaves it unchanged. Stale requests fail. Switching means first use of a copy. Rollback means reselecting a previously used copy, even after withdrawal of a different version.
* The living guide consumer calls selected() inside an independently authorized read. The host must return the current verified stamp and freshly opened disk pin. Missing, withdrawn or mismatched state yields no active guide. Only the selected pin leaves that reader. The consumer still checks current caller rights. Never publish the internal stamp or use its cached value as evidence.
* This in-memory model does no signing or persistence. Before actual use, central runtime must bind the signed release to the exact schema, rights, pin and recovery point, fence previous leases, persist receipt history, selection and revocation atomically and test restart, stale writers and rollback on compatible data. No automatic reconstruction from the store. A separate reviewed multi-version receiver is needed where Test transport permits only one version.

## Check the signed receipt boundary

The following optional Node 24 check uses a clean local archive of SDK commit `dbccb542f67d066c09580d237b9905dfd506a729` as the working directory. Set CANDIDATE to the absolute path of this checkout. Run the block as a module on standard input. It uses the SDK's disposable Harbor keys and scripted database plus a temporary local store. It tests projection compatibility only. It does not exercise MFA, PostgreSQL, the outer socket or live release authority.

```js
import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { stageFixture, recordingStage } from './tools/plugin-sdk/stage-fixture.mjs';
import { stageExchange } from './tools/plugin-sdk/stage-receipt.mts';
const load = name => import(pathToFileURL(join(process.env.CANDIDATE,'internal/plugin',name)));
const { stagePackages } = await load('stage-transition.mts');
const { installOff } = await load('store.mts');
const { host, state, review, original, exchange } = stageFixture();
const { connect } = recordingStage(state, original);
const act = action => stageExchange(host, connect, review, original, action);
const { ask, answer } = exchange();
assert.equal(await act({mode:'reserve',ask}),true);
assert.equal(await act({mode:'confirm',ask,answer}),true);
let confirmed;
assert.equal(await act({mode:'read',compare:async data => { confirmed = data; return true; }}),true);
const { installation, site, database, epoch, owner, ownerSpki, pin, sourcePin } = review;
const scope = { installation, site, stage:'test', database, epoch, owner, ownerSpki,
  publisher:pin.publisher, id:pin.id };
const { job, request, proof, generation } = confirmed.receipt;
const receipt = { job, request, proof, generation, sourcePin };
const decision = { scope, revision:0, active:null, pin, receipt, action:'install-off' };
const dir = await mkdtemp(join(tmpdir(),'stage-contract-'));
try {
  const store = join(dir,'store'), source = join(dir,'source');
  await mkdir(store,{mode:0o700});
  await cp('tools/plugin-sdk/harbor/plugins/inquiries',source,{recursive:true});
  await chmod(source,0o700);
  const disk = await installOff(store,source,pin.digest);
  const model = stagePackages(scope, () => ({decision,confirmed,disk}), () => undefined);
  assert.deepEqual(model.change(decision),{scope,revision:1,active:null});
  assert.equal(model.selected(),undefined);
} finally { await rm(dir,{recursive:true,force:true}); }
```
