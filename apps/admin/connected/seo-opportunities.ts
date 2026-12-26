import type { advice,listings } from './seo-page-window.ts';

export type Selection = {
  installation:string;site:string;workspace:'main';stage:'dev'|'test'|'production';
  destination:'dev'|'test'|'production';release:string;path:string;
};
export type FieldSelection = Selection & {field:'title'|'description'};
export type Override = {mode:'inherit'|'omit'|'override';value:string|null};
export type Edit = FieldSelection & Override & {expected:string;operationId:string};
export type FieldState = Override & {field:FieldSelection['field'];revision:string};
export type Sample = {total:number;paths:string[]};
export type Opportunity = {
  release:string;stage:Selection['stage'];path:string;address:string;bundle:string;policy:number;
  title:string|null;description:string|null;preferred:string|null;listing:keyof typeof listings;
  sitemap:'excluded'|'check-canonical'|'verify-delivery';
  graph:{depth:number|null;incoming:Sample;outgoing:Sample;broken:number};
  sameTitle:Sample;sameDescription:Sample;structured:{scripts:number;invalidJson:number};imagesWithoutAlt:number;
  actions:{code:keyof typeof advice;priority:'high'|'review';field:string;reason:string;action:string}[];
};
export type Outcome<T> = {status:'ok';result:T}|{status:'denied'|'invalid'|'unknown'|'unavailable'|'conflict'};
export type SeoActions = {
  audit(input:Selection):Promise<Outcome<Opportunity>>;
  inspect(input:FieldSelection):Promise<Outcome<FieldState>>;
  edit(input:Edit):Promise<Outcome<FieldState>>;
};
