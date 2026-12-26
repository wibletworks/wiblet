import type { Happened, Job, Member } from './people-access.ts';
import { lower } from './words.ts';

const listed = (words: string[]) => new Intl.ListFormat('en-GB').format(words);
export const JOBS: { id: Job; label: string; help: string }[] = [
  { id: 'editor', label: 'Editor', help: 'Writes. Changes what is shared and sends it for approval.' },
  { id: 'reviewer', label: 'Reviewer', help: 'Checks. Approves changes and publishes them.' },
  { id: 'owner', label: 'Owner', help: 'Runs the site. Everything, with people and settings too.' },
];
/** The names of someone’s jobs, as in “Editor and Reviewer”. */
export const named = (jobs: Job[]) => listed(JOBS.filter(j => jobs.includes(j.id)).map(j => j.label));
/** With Owner the others say nothing more. */
export const settled = (jobs: Job[]): Job[] => jobs.includes('owner') ? ['owner'] : (['editor', 'reviewer'] as const).filter(j => jobs.includes(j));
export const sameJobs = (a: Job[], b: Job[]) => settled(a).join() === settled(b).join();

/**
 * Exactly what these jobs open, as the server gives it: internal/persistence/members.sql has the rule, and this only says it.
 * `several` is what the site calls the entries of its own collection, such as Exhibitions.
 */
export function permits(jobs: Job[], several: string): { can: string[]; cannot: string[] } {
  const all = lower(several), held = settled(jobs), edits = held.includes('editor'), reviews = held.includes('reviewer');
  if (!held.length) return { can: [], cannot: [] };
  if (held[0] === 'owner') return {
    can: [`Open and change everything on the site: what is here now, and what anyone adds later. That includes what is kept to the owners.`, 'Send changes for approval, approve them and publish them.',
      'Use everything in Settings: General, People, Agents, and Collections and fields. They can give other people access and take it away.'],
    cannot: ['Change their own access, or that of whoever claimed this installation.'],
  };
  return {
    can: [edits ? `Open and change all ${all} and everything else that is shared: what is here now, and what anyone adds later.` : `Open and read all ${all} and everything else that is shared: what is here now, and what anyone adds later.`,
      ...(edits ? [`Add ${all}, and add to collections that aren’t only for owners.`, 'Send changes for approval.'] : []), ...(reviews ? ['Approve changes and publish them.'] : [])],
    cannot: [...(edits ? [] : ['Change or add anything.']), ...(reviews ? [] : ['Approve or publish.']), 'See or change what is kept to the owners.', 'Use Settings, apart from their own account.'],
  };
}

/** For someone who has no job here, but has access from before this screen or from a command. */
export function asTheyAre({ has, acts }: Pick<Member, 'has' | 'acts'>, several: string): string {
  const { create = false, read = 0, save = 0 } = has ?? {}, only = read - save, all = lower(several);
  const can = [...(create ? [`add ${all}`] : []), ...(save ? [`change ${save} of the entries there are now`] : []), ...(only > 0 ? [`read ${only}${save ? ' more' : ' of the entries there are now'}`] : []),
    ...(acts.length ? [listed(acts.map(a => ({ prepare: 'send changes for approval', approve: 'approve', publish: 'publish' })[a]))] : [])];
  return `Got access outside this screen. ${can.length ? `Can ${listed(can)}.` : 'Can open nothing now.'} Choose what they may do, and they get what others add from then on too.`;
}

const DID: { [what: string]: (e: Happened) => string } = {
  invited: e => `${e.by} invited ${e.about} as ${named(e.jobs ?? [])}`,
  joined: e => `${e.by} joined as ${named(e.jobs ?? [])}`,
  'took-back': e => `${e.by} took back a link for ${e.about}`,
  changed: e => `${e.by} changed what ${e.about} may do${e.was?.length ? ` from ${named(e.was)}` : ''} to ${named(e.jobs ?? [])}`,
  removed: e => `${e.by} took away ${e.about}’s access`,
  'made-link': e => `${e.by} made a new sign-in link for ${e.about}`,
  approval: e => `${e.by} chose who approves changes${e.stage ? ` on ${e.stage}` : ''}: ${e.independent ? 'someone who didn’t work on the change' : 'the owner alone'}`,
  'recovery-made': e => `Whoever runs this installation made a code for ${e.about} to replace a lost authenticator`,
  recovered: e => `${e.by} replaced a lost authenticator`,
  'used-link': e => `${e.by} chose a new password with a link`,
};
/** One line of the record. */
export const told = (e: Happened) => (DID[e.what] ?? (() => `${e.by} did something this page doesn’t know`))({ ...e, by: e.by ?? 'Someone no longer here', about: e.about ?? 'someone no longer here' });
