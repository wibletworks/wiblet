import {advice} from './seo-page-window.ts';
import type {Selection} from './seo-opportunities.ts';

export const guidance={
  ...advice,
  'image-missing':['Image source missing','Check the numbered image sources and use approved media paths.'],
  'heading-missing':['No text in a main heading','Give the page a descriptive h1. Check image-only headings for an accessible name first.'],
  'heading-multiple':['Several main headings','Check whether one h1 and subordinate headings would make the page easier to navigate.'],
  'language-missing':['No page language','Set the language of the page on the html element so screen readers can choose a voice.'],
  'test-noindex':['No general noindex in HTML','Check the Test response headers and template. Keep private access controls in place.'],
  orphan:['No incoming links','Link here from a relevant page that visitors can reach from Home.'],
  'dead-end':['No onward links','Offer a relevant next step or a way back to Home.'],
  deep:['Four or more links from Home','Consider a shorter route through a related section.'],
  'canonical-cycle':['Preferred addresses form a loop','Choose one preferred page and point every page in the loop directly to it.'],
  'canonical-chain':['Indirect preferred address','Check the destination and use one direct canonical link to the final preferred page.'],
} as const;
export type Issue=keyof typeof guidance;
export const urgent:Issue[]=['broken-link','image-missing','canonical-cycle','canonical-invalid','canonical-multiple','title-missing'];
export type Query=Omit<Selection,'path'>&{limit:number;cursor:string|null;issue:Issue|'all';priority:'high'|'review'|'all';prefix:string};
export type Finding={path:string;code:Issue;priority:'high'|'review';reason:string;action:string;
  field:'title'|'description'|null;depth:number|null;incoming:number;outgoing:number;occurrences:number;preferredPath:string|null;duplicatePath:string|null;linkPositions:number[];imagePositions:number[]};
export type Report={status:'ok';receipt:string;release:string;bundle:string;policy:number;stage:'test';
  counts:{pages:number;affected:number;findings:number;high:number;matching:number;byIssue:Record<Issue,number>;
    links:number;broken:number;unreachable:number|null};
  rows:Finding[];next:string|null};
export type AuditResult=Report|{status:'invalid'|'invalid-cursor'|'incomplete'|'unknown'|'unavailable'|'denied'};
export type SiteAudit=(input:Query)=>Promise<AuditResult>;
