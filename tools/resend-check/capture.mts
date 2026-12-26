// Trusted local fixture only. No network, loader for user packages, credentials or durable job.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { decide, notice, request, type Pin, type Registry } from '../../internal/plugin/providers.mts';

function snapshot(id: 'forms' | 'resend') {
  const root = fileURLToPath(new URL('../../plugins/' + id + '/', import.meta.url));
  const files = new Map<string, Buffer>();
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue;
    assert(item.isFile());
    const path = join(item.parentPath, item.name);
    files.set(relative(root, path), readFileSync(path));
  }
  return files;
}

const forms = snapshot('forms'), files = snapshot('resend');
const installed = validatePlugins([forms, files]);
assert.equal(installed[0]!.digest, 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd');
assert.equal(installed[1]!.digest, 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8');
const manifest = JSON.parse(forms.get('plugin.json')!.toString());
assert.equal(manifest.uses, undefined);
const { provides, name } = JSON.parse(files.get('plugin.json')!.toString());
const { uses: service, major, ...purpose } = notice;
const uses = [{ service, major, ...purpose }] as const;
// A distinct, validated candidate. No grant is attached to the installed consumer.
const candidate = new Map(forms).set('plugin.json', Buffer.from(JSON.stringify({
  ...manifest, version: '1.1.0', settings: { office: { type: 'email', required: true } }, uses,
})));
const [buyer, seller] = validatePlugins([candidate, files], installed);
const consumer: Pin = { ...buyer!, contract: 1 }, provider: Pin = { ...seller!, contract: 1 };
const { prepare } = await import('../../plugins/resend/adapter.ts');

type Stage = 'dev' | 'test' | 'production';
type Actor = 'owner' | 'editor';
type Command = 'configure' | 'select' | 'revoke' | 'clear';
type State = 'off' | 'unavailable' | 'pending' | 'held' | 'captured';
type Current = { site: string; stage: Stage; generation: number; provider: Pin };
type Inspector = (registry: Registry, review: Current & { actor: string; owner: boolean },
  files: ReadonlyMap<string, Uint8Array>, setup: Current & { senderConfigured: boolean; credentialConfigured: boolean },
  stage: string) => unknown;

// One instance per independent synthetic stage. The actor is fixture data, never authentication.
export function captureLab(stage: Stage, inspect?: Inspector) {
  assert(stage === 'dev' || stage === 'test' || stage === 'production');
  const scope = { site: 'studio', stage };
  let generation = 1, configured = false, selected = false;
  const outcomes = new Map<string, State>();
  const inbox = new Map<string, string>();
  function registry(): Registry {
    const active = { ...scope, installed: true, enabled: stage !== 'production' };
    const binding = { ...scope, service, major, provider, generation };
    return { ...scope, generation, registrations: [
      { ...active, pin: consumer, uses }, { ...active, pin: provider, provides },
    ], bindings: selected ? [binding] : [], ownerGrants: selected ? [
      { ...binding, ...purpose, consumer, right: 'notify', sender: provides[0].sender, secret: provides[0].secret },
    ] : [] };
  }
  function status(actor: Actor) {
    if (actor !== 'owner') return { v: 1, status: 'denied' } as const;
    if (stage === 'production') return { v: 1, status: 'unavailable' } as const;
    const current = { ...scope, generation, provider };
    const projected = { v: 1, status: 'ok', stage, service, major, provider: name as string,
      selected, configured, delivery: 'off' } as const;
    if (inspect) {
      const args = structuredClone([registry(), { ...current, actor, owner: true }, files,
        { ...current, senderConfigured: configured, credentialConfigured: configured }, stage] as const);
      try {
        const checked = inspect(...args);
        if (isDeepStrictEqual(checked, projected) && current.generation === generation) return projected;
      } catch { /* Never expose an inspector exception or its input. */ }
      return { v: 1, status: 'unavailable' } as const;
    }
    return projected;
  }
  function change(actor: Actor, expected: number, command: Command) {
    if (actor !== 'owner' || stage !== 'test' || expected !== generation) return false;
    switch (command) {
      case 'select': if (!configured) return false; selected = true; break;
      case 'configure': configured = true; selected = false; break;
      case 'clear': configured = selected = false; break;
      case 'revoke': selected = false; break;
      default: return false;
    }
    generation++;
    return true;
  }
  async function test(actor: Actor, expected: number, id: string) {
    if (actor !== 'owner' || stage !== 'test' || expected !== generation ||
        typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id)) return 'denied';
    const prior = outcomes.get(id);
    if (prior) return prior;
    if (outcomes.size >= 30) return 'full';
    const finish = (state: State) => { outcomes.set(id, state); return state; };
    const event = { ...scope, event: id, job: randomUUID(), consumer };
    // "enabled" allows only the in-memory route exercise. No worker or external queue exists.
    const { decision } = decide(registry(), event, configured && selected, notice, 'new');
    if (decision.status !== 'queued') return finish(decision.status);
    finish('pending');
    await Promise.resolve(); // Expose a deterministic interleaving for a competing owner change.
    // Single event loop, private state. No callbacks or yields from final resolution to local append.
    const route = request(registry(), event, configured && selected, decision);
    if (!route || route.generation !== expected || route.provider.digest !== provider.digest) return finish('held');
    const draft = prepare(stage, route.job, { stage, approvedStage: stage, consumer: route.consumer.id,
      generation: route.generation, sender: 'hello@example.invalid', office: 'desk@example.invalid' }, route.notice);
    if (!draft) return finish('unavailable');
    inbox.set(id, draft.body);
    return finish('captured');
  }
  return Object.freeze({ status, change, test,
    revision: (actor: Actor) => actor === 'owner' ? generation : undefined,
    captures: (actor: Actor) => actor === 'owner' ? [...inbox.values()].map(body => JSON.parse(body)) : [] });
}
