import type { Tone } from '../src/index.ts';
import type { Need, Seen, Uses } from './secret-access.ts';
import { onDay, when } from './when.ts';

// What the screen for keys says about each. ../../../docs/user-messages.md lists it for whoever reads it there.

export interface KeyState {
  tone: Tone; word: string; detail: string;
  /** What someone has to know or do about it, for the sign beside the stage’s name. */
  sign?: string; stop?: true;
  /** Nothing is wrong. The sign only says more. */
  help?: true;
  /** It asks for something else than an owner allowed. */
  asks?: true;
}
const labelOf = (seen: Seen, stage: string) => seen.stages.find(s => s.id === stage)?.label ?? stage;

/** How one secret is on one stage, the most important thing first. */
export function stateOf(seen: Seen, need: Need, stage: string): KeyState {
  const at = need.at[stage]!, { held, waiting } = at, uses = seen.uses[need.plugin]?.[stage] ?? 'separate', label = labelOf(seen, stage);
  if (waiting?.what === 'put') return { tone: 'busy', word: 'Waits for the stage', detail: `Entered by ${waiting.by}, ${when(waiting.at)}.`, sign: `${label} can’t be reached. The new key waits here, sealed, and is handed over when it is back. Until then it uses the one before, if it had one.` };
  if (waiting?.what === 'remove') return { tone: 'stop', word: 'Not removed yet', detail: `${waiting.by} asked for that, ${when(waiting.at)}.`, sign: `${label} can’t be reached, so it still has the key. To end it now, end it at the service.`, stop: true };
  if (!held) return { tone: 'none', word: 'Can’t be reached', detail: `What ${label} has isn’t known now.` };
  const { now, next, before, file, used } = held, wants = held.allowed !== null && held.allowed !== at.digest, last = used ? ` Last used ${onDay(used)}.` : '';
  const again = 'Nobody can open the one that was here any more, because the stage lost its own key or was paired again.';
  if (file) {
    if (file === 'unusable') return { tone: 'stop', word: 'Can’t be used', detail: 'It is set on the server.', sign: 'There is a file for it on the server, and no key in it that can be used. Whoever runs the server has to put that right.', stop: true };
    if (held.allowed !== at.digest) return { tone: 'draft', word: 'Needs your yes', detail: 'It is set on the server.', sign: 'It isn’t used until you allow what it is for. That is under More.', asks: true };
    return { tone: 'ok', word: 'Set on the server', detail: `It can’t be changed here.${now ? ' One that was entered doesn’t count.' : ''}${last}` };
  }
  if (!now) return waiting ? { tone: 'stop', word: 'Enter it again', detail: `Entered by ${waiting.by}, ${when(waiting.at)}.`, sign: waiting.why === 'value' ? 'The stage couldn’t use it. It isn’t something that this service takes as a key.' : 'It couldn’t be handed over, because the stage has another key of its own now.', stop: true }
    : next ? { tone: 'stop', word: 'Refused by the service', detail: `Entered by ${next.by}, ${when(next.at)}.`, sign: 'The service doesn’t take this key, so it wasn’t kept. Enter the right one.', stop: true }
      : { tone: 'none', word: 'Not entered', detail: need.optional ? `${need.of} can do without.` : `${need.of} can’t do this without it.` };
  const typed = `Entered by ${now.by}, ${onDay(now.at)}.${last}`;
  if (now.again) return { tone: 'stop', word: 'Enter it again', detail: typed, sign: again, stop: true };
  if (uses !== 'off' && now.shared !== (uses === 'same')) return { tone: 'draft', word: 'Enter it', detail: uses === 'same' ? 'It uses the same one as Production.' : `${label} has one of its own.`,
    sign: uses === 'same' ? 'Enter the key that Production uses once more. Nobody can read the one that is there.' : 'The one that is here is Production’s, and isn’t used any more. Enter one for this stage.' };
  if (wants || held.allowed === null) return { tone: 'draft', word: 'Needs your yes', detail: typed, sign: `${need.of} wants to use it for something else than you allowed, so it isn’t used now. Look at where it goes, then allow it under More.`, asks: true };
  const other = uses === 'same' ? need.at.production?.held?.now : null;
  const sign = next?.state === 'refused' ? 'The service refused the newer one, so the one before stays.' : next ? 'The newer one couldn’t be tried, so the one before stays. Ask the service again under More.'
    : waiting ? 'The newer one couldn’t be handed over, so the one before stays. Enter it again.' : other && other.typing !== now.typing ? 'Production has another one now. Enter it once more for both.'  : undefined, more = before ? `In what the service signs, the one before is believed until ${when(before)}.` : undefined;
  const is = { works: { tone: 'ok', word: 'Works' }, refused: { tone: 'stop', word: 'Refused by the service' }, untried: { tone: 'none', word: 'Not tried' } } as const;
  return { ...is[now.state], detail: typed, ...(now.state === 'refused' ? { sign: 'It worked before, and the service doesn’t take it any more. Enter another.', stop: true as const } : sign ? { sign } : more ? { sign: more, help: true as const } : {}) };
}

/** What a connection can use on a stage. */
export const CHOICES = (stage: string): { uses: Uses; label: string }[] => stage === 'production' ? [{ uses: 'separate', label: 'On' }, { uses: 'off', label: 'Off' }]
  : [{ uses: 'separate', label: 'A key of its own' }, { uses: 'same', label: 'Same as Production' }, { uses: 'off', label: 'Off' }];
export const meaning = (stage: string, uses: Uses): string => uses === 'off' ? 'Nothing goes to the service from there.' : stage === 'production' || uses === 'same' ? 'What happens at the service is real.' : 'For example one for testing, from the service.';
/** Before one of these is chosen: what then happens, and the button that does it. */
export function choosing(of: string, stage: string, label: string, uses: Uses, was: Uses): { title: string; detail: string; does: string } {
  if (uses === 'off') return { title: `Turn off ${of} on ${label}?`, detail: 'Nothing goes to the service from there any more, and what needs it stops. The keys stay.', does: 'Turn it off' };
  if (uses === 'same') return { title: `Let ${label} use Production’s key for ${of}?`, detail: `What happens at the service is real then, so a mistake on ${label} can do there what Production could. Enter the key once more afterwards, because nobody can read the one that is there.`, does: 'Use the same key' };
  if (stage === 'production') return { title: `Turn on ${of} on ${label}?`, detail: 'What happens at the service is real from then on.', does: 'Turn it on' };
  return was === 'same' ? { title: `Give ${label} a key of its own for ${of}?`, detail: `It stops using Production’s at once, and does nothing until you have entered one for it.`, does: 'Use its own key' }
    : { title: `Turn on ${of} on ${label}?`, detail: 'It uses the key that is entered for this stage alone.', does: 'Turn it on' };
}

/** One line of the record. */
export function told(seen: Seen, { by, stage, plugin, name, what, uses }: Seen['record'][number]): string {
  const need = seen.needs.find(n => n.plugin === plugin && n.name === name), of = need?.of ?? seen.needs.find(n => n.plugin === plugin)?.of ?? plugin, it = `${of}’s ${need?.title ?? name ?? 'key'}`, on = labelOf(seen, stage), someone = by || 'Someone no longer here';
  switch (what) {
    case 'allowed': return `${someone} allowed what ${it} is for on ${on}`;
    case 'typed': return `${someone} entered ${it} for ${on}`;
    case 'works': return `The service took ${it} for ${on}, tried by ${someone}`;
    case 'refused': return `The service refused ${it} for ${on}, tried by ${someone}`;
    case 'untried': return `${it} for ${on} couldn’t be tried, entered by ${someone}`;
    case 'replaced': return `${someone} replaced ${it} on ${on}`;
    case 'removed': return `${someone} removed ${it} from ${on}`;
    case 'echoed': return `The service sent ${it} back to ${on}, so that answer wasn’t passed on`;
    case 'file': return `The server supplies ${it} for ${on}`;
    case 'no-file': return `The server doesn’t supply ${it} for ${on} any more`;
    case 'use': return `${someone} set ${of} on ${on} to “${CHOICES(stage).find(c => c.uses === uses)?.label ?? uses}”`;
    default: return `${it} on ${on}: ${what}`;
  }
}
