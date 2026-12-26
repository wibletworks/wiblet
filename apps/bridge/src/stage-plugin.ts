import { Refusal } from '../../../internal/bridge/link.ts';
import { registerOff, stageStore, type Pin } from '../../../internal/plugin/store.mts';
import type { Stage } from './folder.ts';

function fields(value: unknown, names: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== names.length || !names.every(key => Object.hasOwn(value, key))) throw new Error();
}

/** Only called after signature, stage, epoch, freshness and database checks.
 * The paired admin attests to the owner. No file modes, links or destination in the protocol. */
export async function receivePluginOff(folder: string, stage: Stage, request: unknown) {
  try {
    fields(request, ['stage', 'action', 'owner', 'pin', 'files']);
    const { action, owner, pin, files } = request;
    if (stage !== request.stage || action !== 'install-off' || typeof owner !== 'string' || !owner.trim() ||
        !Array.isArray(files) || files.length > 256) throw new Error();
    fields(pin, ['publisher', 'id', 'version', 'digest']);
    const bytes = new Map<string, Buffer>();
    for (const item of files) {
      if (!Array.isArray(item) || item.length !== 2) throw new Error();
      const [name, encoded] = item;
      if (typeof name !== 'string' || bytes.has(name) || typeof encoded !== 'string') throw new Error();
      const file = Buffer.from(encoded, 'base64');
      if (file.toString('base64') !== encoded) throw new Error();
      bytes.set(name, file);
    }
    const store = await stageStore(folder);
    return await registerOff(store, bytes, pin as Pin);
  } catch {
    throw new Refusal('package', 'Could not confirm installation off. Check the reviewed copy and stage store before retrying.');
  }
}
