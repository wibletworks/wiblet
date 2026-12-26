import { isDeepStrictEqual as same } from 'node:util';
import { validatePlugins } from './validate.mjs';

const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const name = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const requireMatch = ok => { if (!ok) throw Error('Unavailable'); };

// A comparison with independently authenticated host evidence. This function
// never issues evidence, authenticates a caller or authorizes a transition.
export async function reviewStage(files, request, readHeld) {
  try {
    const review = structuredClone(request);
    const { action, site, stage, database, epoch, generation, policy, sourcePin, pin } = review;
    requireMatch(same(request, { action, site, stage, database, epoch, generation, policy, sourcePin, pin }) &&
      name(site) && name(database) && ['dev', 'test', 'production'].includes(stage) &&
      Number.isSafeInteger(epoch) && epoch > 0 && Number.isSafeInteger(generation) && generation >= 0 &&
      hash(policy) && hash(sourcePin));
    const first = structuredClone(await readHeld());
    const { state, history } = first;
    requireMatch(same(first, { ...review, current: true, state, history }) && Array.isArray(history));
    const verify = () => requireMatch(same(validatePlugins([files], history), [pin]));
    verify();
    const family = history.filter(item => item.id === pin.id);
    let proposed;
    if (action === 'install-off') {
      requireMatch(state === 'absent' && !family.length);
      proposed = 'off';
    } else {
      requireMatch(family.some(item => same(item, pin)));
      if (action === 'activate') {
        const data = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
        requireMatch(state === 'off' && family.length === 1 && !data.uses && !data.provides);
        proposed = 'enabled';
      } else {
        requireMatch(action === 'withdraw' && (state === 'off' || state === 'enabled'));
        proposed = 'withdrawn';
      }
    }
    requireMatch(same(first, await readHeld()) && same(request, review));
    verify();
    return { request: review, proposed, applied: false, registered: false, grants: false, provider: false };
  } catch {
    throw Error('Stage review unavailable');
  }
}
