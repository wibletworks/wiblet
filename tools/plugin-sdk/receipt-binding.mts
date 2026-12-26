// Private Test-only reconciliation. No installation, persistence, grant or key issuance.
import { isDeepStrictEqual as same } from 'node:util';
import { isFrom, MOST } from '../../internal/bridge/link.ts';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import type { HeldBinding, Selection } from './bearer-off.mts';
import { inspectionFingerprint, type Review } from './paired-off.mts';

type Signed = { text: string; signature: string };
type Pin = Review['pin'];
type Evidence = {
  // Independently held consent references an immutable pre-dispatch association.
  held: { selection: Selection; until: number; fingerprint: string; once: string; job: string; proof: string };
  ask: Signed; answer: Signed;
  // Narrow projection from one verified current stage join. No package files.
  stage: { site: string; stage: 'test'; database: string; epoch: number; generation: number;
    owner: string; ownerSpki: string; sourcePin: string; active: true };
  job: { job: string; request: string; generation: number; epoch: number; owner: string; state: 'spent' };
  receipt: { job: string; request: string; proof: string; generation: number; packages: 1 };
  installed: Pin & { job: string; state: 'off'; sourcePin: string };
};
const hex = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
function check(ok: unknown): asserts ok { if (!ok) throw Error('Unavailable'); }

function envelope(key: string, word: 'ask' | 'answer', { text, signature }: Signed) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= MOST &&
    typeof signature === 'string' && signature.length === 86 &&
    Buffer.from(signature, 'base64url').toString('base64url') === signature &&
    isFrom(key, word, text, signature));
  const body = JSON.parse(text);
  check(JSON.stringify(body) === text && typeof body.moment === 'string' && body.moment.length > 0);
  return body;
}

// The runtime reader owns freshness, locks and the one-use nonce association.
// Use only inside central offInspection, never as a caller-supplied assertion.
export function reconciledBinding(review: Review,
  read: (...args: Parameters<HeldBinding>) => Promise<Evidence | undefined>): HeldBinding {
  return async (value, selection) => {
    try {
      const r = structuredClone(review);
      const fingerprint = inspectionFingerprint(r);
      const original = structuredClone(selection);
      const evidence = await read(value, structuredClone(original));
      check(evidence && same(original, selection) && fingerprint === inspectionFingerprint(review));
      const { held, stage, job, receipt, installed } = evidence;
      const { once, proof, job: id, until } = held;
      const { site, database, epoch, owner, ownerSpki, generation, sourcePin, request, pin } = r;
      const { agent, plugin } = selection;
      check(typeof agent === 'string' && agent.length > 0 && agent !== owner &&
        hex(plugin.fingerprint) && same(r.operations, [plugin.operation]) &&
        same(selection, { site, stage: 'test', sponsor: owner, agent,
          plugin: { ...pin, major: 1, operation: plugin.operation, fingerprint: plugin.fingerprint } }));
      check(Number.isSafeInteger(until) && until > Math.floor(Date.now() / 1000));
      check(hex(id) && hex(proof) && typeof once === 'string' && /^[A-Za-z0-9_-]{24}$/.test(once) &&
        same(held, { selection, until, fingerprint, once, job: id, proof }));
      check(same(stage, { site, stage: 'test', database, epoch, generation, owner, ownerSpki, sourcePin, active: true }) &&
        same(job, { job: id, request, generation: generation - 1, epoch, owner, state: 'spent' }) &&
        same(receipt, { job: id, request, proof, generation, packages: 1 }) &&
        same(installed, { ...pin, job: id, state: 'off', sourcePin }));

      const ask = envelope(r.admin, 'ask', evidence.ask);
      const answer = envelope(r.bridge, 'answer', evidence.answer);
      const files = ask.given.files;
      check(same(ask, { format: 1, stage: 'test', epoch, once, moment: ask.moment, call: 'plugins.installOff',
        given: { stage: 'test', action: 'install-off', owner, pin, files } }) &&
        same(answer, { format: 1, once, moment: answer.moment, value: { ...pin, state: 'off' } }));
      check(Array.isArray(files) && files.length <= 256);
      const bytes = new Map<string, Buffer>();
      for (const entry of files) {
        check(Array.isArray(entry) && entry.length === 2);
        const [name, data] = entry;
        check(typeof name === 'string' && !bytes.has(name) && typeof data === 'string');
        const file = Buffer.from(data, 'base64');
        check(file.toString('base64') === data);
        bytes.set(name, file);
      }
      check(same(validatePlugins([bytes]), [pin]));
      const manifest = JSON.parse(bytes.get('plugin.json')!.toString('utf8'));
      const key = plugin.operation.slice(pin.id.length + 1);
      const declaration = Object.hasOwn(manifest.operations, key) && manifest.operations[key];
      check(declaration?.do === 'list' && declaration.by === 'read');
      check(fingerprint === inspectionFingerprint(review) && until > Math.floor(Date.now() / 1000));
      return fingerprint;
    } catch { return undefined; }
  };
}
