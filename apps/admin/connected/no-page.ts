// What the editor says where an entry’s page would be, when there is none.
import type { NoPageHere } from '../src/index.ts';
import type { Collection } from './connection.ts';
import { onSite, whyNoPage, type NoPage } from './on-site.ts';
import type { Everything } from './site-preview.ts';

const TITLES: { [why in NoPage['why']]: string } = {
  stopped: 'The site’s pages can’t be shown', unlinked: 'Not on any page', unshown: 'Not on any page', unfilled: 'No page yet', unnamed: 'Can’t tell which page is its own', 'left-out': 'No page of its own', unseen: 'No page that you can see', closed: 'Only owners can see this',
};
/**
 * Why there is no page beside these fields, and what puts that right. `all` is the site as it is stored, or null when its template
 * stopped. Null where there is a page, where it isn’t known, and where it is quite in order that there is none.
 */
export function noPageHere(all: Everything | null | undefined, collections: Collection[], entry: string, collection: string, structure: string): NoPageHere | null {
  const c = collections.find(x => x.id === collection), main = collections.find(x => x.main);
  if (!c || all === undefined) return null;
  // A template that stops takes every page with it, those of the site’s own parts too.
  const problem = all === null ? main ? onSite(null, collections, main.id).problem : null : c.main ? whyNoPage(all, entry) : onSite(all, collections, c.id).problem;
  return problem && { title: TITLES[problem.why], says: problem.says, fix: problem.fix,
    ...(problem.fields ? { fields: problem.fields } : problem.why === 'unlinked' ? { link: { label: 'Collections and fields', href: `${structure}/${main!.id}` } } : {}),
    ...(['stopped', 'unnamed', 'unseen', 'closed'].includes(problem.why) ? {} : { spot: 'pages' as const }) };
}
