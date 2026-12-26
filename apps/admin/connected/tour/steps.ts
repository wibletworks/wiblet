import type { NavItem } from '../../src/index.ts';
import { HELP, HOME } from './at.ts';
import { prepares } from '../places.ts';
import type { Place } from '../release-connection.ts';

/** What a step is about. The server keeps this word and nothing else of it. */
export const STEPS = ['home', 'content', 'media', 'changes', 'help'] as const;
export type StepId = typeof STEPS[number];
export interface Step { id: StepId; /** What the place is called in the sidebar. */ title: string; says: string; /** More, where the list of places is behind a button. */ onPhone?: string; href: string; /** It offers the page to practise on. */ practice?: true }

type Item = Pick<NavItem, 'label' | 'href'>;
export interface Around {
  /** The places this person has now, in groups as the sidebar has them. A step is only ever about one of these. */
  sections: { label?: string; items: Item[] }[];
  /** The addresses of their settings. */ settings: string[];
  /** The stages they take part in. */ places: Place[];
  /** Some page has its words here, and not in the site’s code. */ written: boolean;
  /** They may change something of the content. */ edits: boolean;
  /** They own the site. */ owns: boolean;
}

/** One stage in a sentence, by who gets to see it. */
const stage = ({ id, label, private: shut }: Place) => shut ? `${label} is for checking it first, and visitors can’t open it.` : id === 'production' ? `${label} is what visitors see.` : '';
const stages = (places: Place[]) => ['dev', 'test', 'production'].flatMap(id => places.find(p => p.id === id) ?? []).slice(-2).map(stage).filter(Boolean).join(' ');

/**
 * What this person is shown, from the places in their own sidebar. So a step can’t name a place that they don’t have, and somebody with little
 * to do has a short tour. It is worked out anew each time: what someone may do can change half-way.
 */
export function stepsFor({ sections, settings, places, written, edits, owns }: Around): Step[] {
  const all = sections.flatMap(s => s.items), at = (href: string) => all.find(i => i.href === href);
  const home = at(HOME), pages = at('#/pages'), media = at('#/media'), changes = at('#/changes'), releases = at('#/releases');
  /** Where there is something to write, before a list of pages that only a developer changes. */
  const content = (written ? pages : undefined) ?? sections.find(s => s.label === 'Content')?.items.find(i => i !== pages && i !== media) ?? pages, fixed = !written && content === pages, writes = edits && !fixed;
  const able = places.some(prepares), alone = places.some(p => p.alone), where = stages(places);
  const steps: Step[] = [];
  if (home) steps.push({ id: 'home', title: home.label, href: home.href, says: `Start here. It shows ${able ? 'what can be published, ' : ''}what needs you${able ? ',' : ''} and where you left off. The sidebar lists only what you can use.`, onPhone: 'Menu opens it.' });
  if (content) steps.push({ id: 'content', title: content.label, href: content.href, ...(writes ? { practice: true as const } : {}), says: fixed
    ? 'Every page of the site. The words on these are in the site’s code, so only a developer can change them. Open one to look at it.' : writes
    ? 'Open one to change its words and pictures beside a preview. What you type is saved as a draft. Visitors don’t see it until it is published.'
    : 'Open one to read its draft beside a preview. You can look at everything here, and others make the changes.' });
  if (media) steps.push({ id: 'media', title: media.label, href: media.href, says: 'Every picture and document you can use on this site. Open one to see its description, and where it is used.' });
  if (changes) steps.push({ id: 'changes', title: changes.label, href: changes.href, says: `Everything that is saved but not published yet. ${alone ? 'You look through it, then publish it yourself.' : 'You send what is ready, and someone else approves it.'}${where && ` ${where}`}` });
  else if (releases) steps.push({ id: 'changes', title: releases.label, href: releases.href, says: `When someone sends changes, they arrive here to be checked before they are published. What waits for you is on Home too. Earlier releases stay here.${where && ` ${where}`}` });
  else if (owns && settings.includes('#/installation')) steps.push({ id: 'changes', title: 'Publishing', href: '#/installation', says: 'Visitors see nothing you save until publishing is turned on. General says how. After that, Changes shows what is ready to go. With stages, you check it on Test first, and visitors see Production.' });
  steps.push({ id: 'help', title: 'Help', href: HELP, says: `You can take this tour again here${writes ? ', or practise on a made-up page' : ''}. Settings has your own account${owns ? ', and the people who can use this site' : ''}.` });
  return steps;
}
/** Fewer than this is no tour. Somebody who has been given nothing yet isn’t asked, and is once there is something to show. */
export const ENOUGH = 3;
/** Where someone goes on. A place that they no longer have gives way to the next one, and after the last there is only the last. */
export const goOn = (steps: Step[], id: StepId | null): Step => steps.find(s => STEPS.indexOf(s.id) >= (id ? STEPS.indexOf(id) : 0)) ?? steps.at(-1)!;
