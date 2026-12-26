import type { Serving } from '../src/release-contracts.ts';

export const advice = {
  'broken-link':['Broken link','Check the links in this page and point missing destinations to an existing page.'],
  'canonical-invalid':['Invalid preferred address','Check the canonical link in the page head against the approved page addresses.'],
  'canonical-multiple':['Several preferred addresses','Keep one canonical link in the page head.'],
  'title-missing':['Missing title','Give this page a short, descriptive title.'],
  'title-multiple':['Several titles','Keep one title in the page head.'],
  'title-duplicate':['Repeated title','Name what distinguishes this page from the other pages.'],
  'description-missing':['Missing description','Add a short summary to the description in the page head.'],
  'description-multiple':['Several descriptions','Keep one description in the page head.'],
  'description-duplicate':['Repeated description','Summarise what visitors can find on this particular page.'],
  'canonical-missing':['Missing preferred address','Check which address should appear in search before setting a canonical link.'],
  'canonical-alternate':['Different preferred address','Confirm that this page should point to another page for search.'],
  'unreachable':['No path from Home','Add a relevant link from a page reachable from Home.'],
  'jsonld-invalid':['Unreadable structured data','Correct the JSON syntax in the page’s JSON-LD scripts.'],
  'image-alt':['Image without alternative text','Describe meaningful images and use empty alternative text for decorative ones.'],
} as const;
export const listings={'private':'Private','stage-excluded':'Stage excludes listing',noindex:'Page excludes listing',
  'bot-restricted':'Some bots restricted','no-block-observed':'No block observed'};
// Narrow structural view of the approved pages response. The parent discards data on a session or site change.
export interface AuditWindow {
  status:'ok';stage:string;serving:Serving;bundle:string;policy:number;receipt:string;next:string|null;
  counts:{pages:number;affected:number;findings:number};
  pages:{path:string;label:string;address:string;title:string|null;description:string|null;preferred:string|null;
    links:number;depth:number|null;listing:keyof typeof listings;broken:number;imagesWithoutAlt:number;invalidJson:number;
    outgoing:string[];findings:(keyof typeof advice)[]}[];
}
