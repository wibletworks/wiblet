import type { NavItem } from '../../src/index.ts';
import { HELP, HOME } from './at.ts';
import { inOrder, prepares } from '../places.ts';
import type { Place } from '../release-connection.ts';

/** What a step is about. The server keeps this word and nothing else of it. */
export const STEPS = ['home', 'content', 'media', 'changes', 'help'] as const;
export type StepId = typeof STEPS[number];
export interface Step { id: StepId; /** What the place is called in the sidebar. */ title: string; says: string; /** Where the list of places is, as this screen has it. */ list?: { beside: string; behind: string }; href: string; /** It offers the page to practise on. */ practice?: true }

type Item = Pick<NavItem, 'label' | 'href'>;
/** What this person can do in one list. `some` is left out while it isn’t known whether anything is in it. */
export interface List { some?: boolean | undefined; adds: boolean; /** Of what is in it. */ changes: boolean | 'some' }
export interface Around {
  /** The places this person has now, in groups as the sidebar has them. A step is only ever about one of these. */
  sections: { label?: string; items: Item[] }[];
  /** The addresses of their settings. */ settings: string[];
  /** The stages they take part in. */ places: Place[];
  /** Each list by its address. Pages that are only in the site’s code don’t count as some. */ lists: { [href: string]: List };
  /** They own the site. */ owns: boolean;
  /** The server says that publishing is on, though they take part in no stage. */ published?: boolean | undefined;
}

const named = (places: Place[]) => places.map(p => p.label).reduce((all, one, n, { length }) => `${all}${n === length - 1 ? ' and ' : ', '}${one}`);
/** Who gets to see each stage. Nothing is said of one that isn’t private and isn’t Production, such as a test site from before there were stages. */
function stages(places: Place[]): string {
  const live = places.find(p => p.id === 'production' && !p.private), shut = inOrder(places).filter(p => p.private);
  return `${live ? ` Visitors see ${live.label}.` : ''}${shut.length ? ` ${named(shut)} ${shut.length > 1 ? 'are' : 'is'} private, for checking.` : ''}`;
}
/** Approval is set for each stage, so someone can publish to one by themselves and not to the next. */
function goingOut(places: Place[], releases: boolean): string {
  const able = inOrder(places).filter(prepares), self = able.filter(p => p.alone), rest = able.filter(p => !p.alone), checks = releases && places.some(p => !p.alone && (p.may.includes('approve') || p.may.includes('publish')));
  return `${!rest.length ? 'You look through it, then publish it yourself.' : !self.length ? 'You send what is ready, and someone else approves it.' : `You publish to ${named(self)} yourself. For ${named(rest)}, someone else approves.`}${checks ? ' What others send is under Releases.' : ''}`;
}
const LATER = 'What you type is saved as a draft. Visitors don’t see it until someone publishes it.';
const inside = ({ some, adds, changes }: List) => some === false ? adds ? `There are none yet. Make the first, and write it beside a preview. ${LATER}` : 'There are none yet. Once others have made some, you can read them here.'
  : changes === 'some' ? `Open one to see it beside a preview. If you can’t change it, it says Read only. ${LATER}` : changes ? `Open one to change its words and pictures beside a preview. ${LATER}` : adds ? `Make a new one, and write it beside a preview. ${LATER}` : 'Open one to read it beside a preview. You can look at everything here. Others make the changes.';

/**
 * What this person is shown, from the places in their own sidebar. So a step can’t name a place that they don’t have, and somebody with little
 * to do has a short tour. It is worked out anew each time: what someone may do can change half-way.
 */
export function stepsFor({ sections, settings, places, lists, owns, published }: Around): Step[] {
  const all = sections.flatMap(s => s.items), at = (href: string) => all.find(i => i.href === href);
  const home = at(HOME), pages = at('#/pages'), media = at('#/media'), changes = at('#/changes'), releases = at('#/releases');
  /** First a list where they can write, then one with something to read. Pages that only a developer changes come last. */
  const kinds = [...(pages && lists[pages.href]?.some !== false ? [pages] : []), ...(sections.find(s => s.label === 'Content')?.items.filter(i => lists[i.href] && i !== pages) ?? [])];
  const writes = (i: Item) => !!lists[i.href]?.adds || !!lists[i.href]?.changes, content = kinds.find(writes) ?? kinds[0] ?? pages, writing = !!content && kinds.includes(content) && writes(content);
  const able = places.some(prepares), may = (part: 'approve' | 'publish') => places.some(p => p.may.includes(part));
  const steps: Step[] = [];
  if (home) steps.push({ id: 'home', title: home.label, href: home.href, says: `Home shows ${able ? 'what is ready to go out, ' : ''}what needs you${able ? ',' : ''} and where you left off.`, list: { beside: 'The sidebar lists only what you can use.', behind: 'Menu lists only what you can use.' } });
  if (content) steps.push({ id: 'content', title: content.label, href: content.href, ...(writing ? { practice: true as const } : {}), says: kinds.includes(content) ? inside(lists[content.href] ?? { adds: false, changes: false }) : 'Every page of the site. Their words are in the site’s code, so only a developer can change them. Open one to look at it.' });
  if (media) steps.push({ id: 'media', title: media.label, href: media.href, says: 'Every picture and document you can see on this site. Choose one to see its details and where it is used.' });
  if (changes) steps.push({ id: 'changes', title: changes.label, href: changes.href, says: `Everything that is saved but not published yet. ${goingOut(places, !!releases)}${stages(places)}` });
  else if (releases) steps.push({ id: 'changes', title: releases.label, href: releases.href, says: `Changes that others send wait here ${may('approve') ? 'for you to check before they are published' : may('publish') ? 'for you to publish' : 'until they are published'}. Earlier releases are here too.${stages(places)}` });
  else if (owns && !published && settings.includes('#/installation')) steps.push({ id: 'changes', title: 'Publishing', href: '#/installation', says: 'Visitors can’t see your changes until publishing is turned on. General has the command, under Publishing. It starts with Test site, on the computer where Wiblet runs. Production can be added later. Neither puts the site on the internet.' });
  steps.push({ id: 'help', title: 'Help', href: HELP, says: `You can take this tour again here${writing ? ', or practise on a made-up page' : ''}. Settings has your account${owns ? ', and People, where you invite others' : ''}.` });
  return steps;
}
/** Up to five, in words. */
export const counted = (n: number) => ['no', 'one', 'two', 'three', 'four', 'five'][n] ?? String(n);
/** Fewer than this is no tour. Somebody who has been given nothing yet isn’t asked, and is once there is something to show. */
export const ENOUGH = 3;
/** Where someone goes on. A place that they no longer have gives way to the next one, and after the last there is only the last. */
export const goOn = (steps: Step[], id: StepId | null): Step => steps.find(s => STEPS.indexOf(s.id) >= (id ? STEPS.indexOf(id) : 0)) ?? steps.at(-1)!;
