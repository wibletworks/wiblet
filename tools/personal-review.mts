import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { canonical } from '../internal/publishing/delivery.ts';
import { decisionBytes, personalHost } from '../internal/bridge/personal-host.ts';
import { rehearsePersonal } from '../internal/bridge/personal-rehearsal.ts';
import { fingerprint, personalRegistry, reviewWire, scopeOf, type Proposal } from '../internal/bridge/personal-review.ts';

if (process.argv.length > 3 || process.argv.length === 3 && !['--exercise', '--confirm'].includes(process.argv[2]!)) {
  console.error('Usage: node tools/personal-review.mts [--exercise | --confirm]');
  process.exit(2);
}

// Synthetic role play only. This process owns all three ephemeral keys.
const owner = generateKeyPairSync('ed25519'), developer = generateKeyPairSync('ed25519'), device = generateKeyPairSync('ed25519');
const { request } = JSON.parse(readFileSync(new URL('./personal-bridge-example.json', import.meta.url), 'utf8'));
const proposal: Proposal = { format: 1, request: { ...request, deviceSha256: fingerprint(device.publicKey) },
  owner: 'lake', ownerSha256: fingerprint(owner.publicKey), developerSha256: fingerprint(developer.publicKey),
  expiresAt: Date.now() + 300_000 };
const registration = { scope: scopeOf(proposal.request), owner: proposal.owner, ownerKey: owner.publicKey,
  developerKey: developer.publicKey, deviceKey: device.publicKey, deadline: proposal.expiresAt };

if (process.argv[2] === '--confirm') {
  const pin = () => fingerprint(generateKeyPairSync('ed25519').publicKey);
  const host = personalHost(registration, randomBytes(32).toString('hex'), { management: pin(), bridge: pin() });
  const pending = host.request(reviewWire('request', proposal, developer.privateKey, device.privateKey));
  if (!pending.ok) process.exit(1);
  const { manifest } = pending;
  const proof = (role: 'owner' | 'developer' | 'device') =>
    sign(null, decisionBytes(role, manifest), { owner, developer, device }[role].privateKey).toString('base64url');
  console.log(JSON.stringify({ proposal, pending }));
  console.error('Synthetic owner: inspect the request and both pins. Type approve or revoke.');
  const lines = createInterface({ input: process.stdin });
  const timer = setTimeout(() => lines.close(), 300_000);
  let exit = 2, phrase = '';
  for await (const line of lines) {
    if (line === 'revoke') {
      const result = host.withdraw(reviewWire('revoke', proposal, owner.privateKey));
      console.log(JSON.stringify(result));
      exit = result.ok ? 0 : 1;
    } else if (!phrase && line === 'approve') {
      const approved = host.approve(reviewWire('approve', proposal, owner.privateKey),
        canonical({ step: 'owner', signature: proof('owner') }));
      console.log(JSON.stringify(approved));
      if (!approved.ok) { exit = 1; break; }
      phrase = 'confirm ' + approved.decision.slice(0, 12);
      console.error('Synthetic developer: compare the decision. Type ' + phrase + ' or revoke.');
      continue;
    } else if (phrase && line === phrase) {
      const result = host.confirm(reviewWire('status', proposal, developer.privateKey, device.privateKey),
        canonical({ step: 'developer', signature: proof('developer'), deviceSignature: proof('device') }));
      console.log(JSON.stringify(result));
      exit = result.ok ? 0 : 1;
    }
    break;
  }
  clearTimeout(timer);
  lines.close();
  process.stdin.pause();
  process.exitCode = exit;
} else {
  const registry = personalRegistry();
  registry.register(registration);
  const send = (action: 'request' | 'status') => registry.human(reviewWire(action, proposal, developer.privateKey, device.privateKey));
  const pending = send('request');
  console.log(JSON.stringify({ proposal, pending }));
  if (!pending.ok) process.exit(1);
  if (process.argv[2] === '--exercise') console.error('Approval also runs one disposable local worker with temporary synthetic storage and a throwaway key.');
  console.error('Synthetic owner review only. Type approve or revoke within five minutes. Anything else stops.');
  const lines = createInterface({ input: process.stdin });
  const timer = setTimeout(() => lines.close(), 300_000);
  let exit = 2;
  for await (const decision of lines) {
    if (decision === 'approve' || decision === 'revoke') {
      const result = registry.human(reviewWire(decision, proposal, owner.privateKey));
      const status = send('status');
      const exercise = decision === 'approve' && process.argv[2] === '--exercise'
        ? await rehearsePersonal(proposal, reviewWire('status', proposal, developer.privateKey, device.privateKey),
          registry, async digest => digest === pending.receipt) : undefined;
      console.log(JSON.stringify({ result, status, exercise }));
      exit = result.ok && status.ok && (!exercise || exercise.ok) ? 0 : 1;
    }
    break;
  }
  clearTimeout(timer);
  lines.close();
  process.stdin.pause();
  process.exitCode = exit;
}
