# Private Test desktop connection on macOS

This opt-in client exposes at most the seven Test draft tools. It needs Node 24, the locked server workspace dependencies, a browser and an independently supervised private Test installation. A claimed installation alone cannot accept this connection. The ordinary #216 launcher leaves the HTTPS handler unmounted.

## Supervisor and installation operator

Use a dedicated approved instance. The example below assumes the supervisor owns a trusted TLS listener on `127.0.0.1:47813` and the certificate covers that IP. Use the same canonical HTTPS origin and approved client ID everywhere. The example client ID must be fresh at registration. Only the callback port is selected dynamically.

```ts
import { testDesktop } from './mcp/test-desktop.ts';
import { prepareTestIssuer } from './mcp/generation.ts';

const plan = testDesktop('https://127.0.0.1:47813', 'wiblet-test-desktop');
const target = { installation: installationId, site, workspace: 'main', stage: 'test' } as const;
const setup = prepareTestIssuer({writer, identity}, target, plan.issuer, secret);
```

Keep setup under exclusive operator custody. Follow [installed issuer setup](installed-issuer.md) for physical verification, backup and enrolment of all accounts. With management stopped, use `await setup.migrate()`, then `await setup.register()` once. First migration can end sessions. Do not register on restart. The registered callback is `http://127.0.0.1/callback`. Never pass the setup handle or writer credentials into the listening process.

In the separate [Test supervisor](../../../../docs/plugins/test-off-supervisor.md), use the same public plan and the result of confirmed delivery. Only the operator can supply the approved Keeper, selection, reader and TLS inputs. Pass the exact certificate and matching private key as buffers from operator custody.

```ts
const runtime = await delivered.startOwnerHttps(installation,
  {keeper, selected, readers, issuer: plan.issuer}, {cert, key});
```

Follow the [listener procedure](owner-enrolment.md#start-the-private-https-listener-after-test-delivery) for the signed approval, visitor witness and active release. The Workbench origin is runtime.origin. The MCP resource is `https://127.0.0.1:47813/mcp`. The OAuth issuer is `https://127.0.0.1:47813/api/auth`. Stop both listeners with `await runtime.stop()`. A claimed site without a live supervisor cannot start this connection. Do not point the desktop client at an ordinary Workbench port.

The trusted operator must independently approve the exact client with `await setup.approve(headers)` using the approving owner's fresh strict HTTPS MFA session. Require a true result. Never export a cookie, put it on the command line or make this an automatic sign-in action. This client supplies neither a listener for the management origin nor the operator approval interface. Stop if those facilities are absent.

## Owner and agent

1. In the supervised Workbench, sign in with MFA. Under Agents, open the Test connection review. Verify the site, Test stage, client ID, callback and MCP resource. Select 1–720 hours or Never expires and confirm. Keep the opaque reference for comparison.
2. With the browser and Node both trusting the private certificate, run from the repository root

   ```sh
   node apps/server/src/mcp/test-desktop-client.ts --check https://127.0.0.1:47813 wiblet-test-desktop
   ```

   The browser opens on the private origin. Sign in if prompted, compare the Test grant and allow access. The CLI checks a site read and exits without printing site content or tokens.
3. For an MCP host that supports stdio, use absolute paths. Allow more than two minutes for interactive sign-in. Start the client only when you are at the Mac.

   ```json
   {
     "mcpServers": {
       "wiblet-test": {
         "command": "/absolute/path/to/node",
         "args": ["/absolute/path/to/wiblet/apps/server/src/mcp/test-desktop-client.ts", "--stdio", "https://127.0.0.1:47813", "wiblet-test-desktop"]
       }
     }
   }
   ```

Each process requests browser consent and keeps OAuth credentials in memory. The callback uses a random local port and waits up to two minutes. If the session expires, restart and approve access to the existing eligible grant. Never expires applies only to the creator-bound grant. End it under Agents to revoke access. Restarting cannot restore a revoked grant or lost authority. After an interrupted edit, reread the draft before retrying with the same operation ID.

The client filters discovery and calls to the seven draft selectors. The server remains responsible for all permission decisions. This filter does not narrow the underlying Test grant or confer installation-wide Full Owner access. The earlier 216b live run used a different synthetic callback and driver. The desktop browser, callback listener and stdio handoff need their own isolated verification.

## Supervisor expiry and restart

The desktop process can reconnect only while the original delivery and its supervisor authority remain current. The signing challenge allows at most ten minutes. A signed delivery binds its original expiry and enrolled public key. A fresh browser session cannot extend that delivery. Stop on supervisor withdrawal, expiry or process loss. Do not repeat registration, replay an old approval or replace an expired receipt with a fresh timestamp.

## Explicitly resume a supervised Test connection

The initial OFF exchange, intake approval, visitor witness, active switch, approved native client and owner grant still require the supervised installation above. There is no connection from a claim alone. Use this procedure only on the private Test installation with the same owner and current credentials.

1. While the original supervisor is live and the switch committed, call `await runtime.resumeEvidence()`. Retain the returned public plan, signed exchange references and active stamp together under private operator custody. Keep the actual stage and management stores. Do not save a session, key, database password or listener ticket in the checkpoint.
2. With management stopped and after backup, the trusted installation writer calls `await signer.migrateResume()` once after the [signer migration](../../../../docs/plugins/test-owner-signer.md). Preserve both old decisions. Their signatures are checked against management history, even after the original plan expires.
3. Reestablish Keeper with the current witnessed stamp, verified release build and restricted stage reader. Supply `ports` with that keeper, Bridge folder, management peer folder, management package store and a live `systems()` measurement of all three PostgreSQL system identifiers. Never return the checkpoint IDs as a substitute for measurement. Keeper must abort its signal when it loses the pairing or authority.
4. Sign in with strict MFA. Independently pin a **new** external Ed25519 public key. Use the original owner enrolment challenge with the fresh session, authenticator and external proof. With the returned lease, review the following separate approval immediately.

```ts
const review = await lease.resume(retained, plan.issuer, ports);
// The operator reviews review.message in full and signs outside Wiblet.
const approved = await review.approve(externalSignature);
const listener = await approved.start(installation.database, {cert, key});
```

Check the exact site, owner and credential epochs, Test pair, measured systems, package receipt, active release, issuer, callback and expiry before signing. Approval expires within 60 seconds and within two minutes of the fresh challenge. The lease ends at most ten minutes after that challenge. Start once. Run the desktop check above using the existing approved grant. Call `await listener.stop()` on shutdown. Withdrawal and expiry close the listener. External authority changes are checked before and after requests and at idle intervals of ten seconds.

Resume opens only the private OAuth and MCP listener for the original owner's eligible Test grant. It cannot issue a grant, activate a package, restart intake or restore a withdrawn owner. Any lost checkpoint, switch, visitor evidence, package copy, signer history, pairing or changed owner epoch requires reconciliation. Never copy the old expiry forward. This procedure requires trusted supervisor code and separate operator approval. Ordinary Workbench startup does not run it.
