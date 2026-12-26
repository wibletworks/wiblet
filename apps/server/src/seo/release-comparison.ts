import { canonical, digestOf, sha256, type Activation } from '../../../../internal/publishing/delivery.ts';
import { letterOf } from '../releases/stages.ts';
import { binding, technicalReport, type Inventory, type Parser, type Row } from './technical.ts';

export interface ApprovedCopy {
  activation: Pick<Activation,'format'|'generation'|'releaseId'|'bundle'|'approved'>;
  inventory: Inventory;
  files: ReadonlyMap<string,string>;
  completeAccess: true;
}
export type Pair = { before:ApprovedCopy; after:ApprovedCopy; actor:string; sponsor:string };
export const changes = ['new','worse','persistent','improved','cleared','removed','unverified'] as const;
export const priorities = ['high','medium','review'] as const;
export const areas = ['indexing','metadata','structured','links','redirects','accessibility'] as const;
type Change = typeof changes[number];
type Area = typeof areas[number];
export interface Difference {
  change:Change; priority:typeof priorities[number]; area:Area; path:string;
  code:string; beforeCount:number; afterCount:number; advice:string;
}

function area(code:string):Area {
  if (code.startsWith('jsonld-')) return 'structured';
  if (code.startsWith('redirect-') || code === 'refresh') return 'redirects';
  if (['heading-gap','heading-missing','language-missing','image-alt','link-name'].includes(code)) return 'accessibility';
  if (code.startsWith('link-') || code === 'home-missing' || code === 'unreachable') return 'links';
  if (code.startsWith('title-') || code.startsWith('description-')) return 'metadata';
  return 'indexing';
}

// Host verifies approval history and all source bytes under one hold. Bind that exact ordered pair.
export function pairBinding(pair:Pair) {
  const pin = (copy:ApprovedCopy) => [copy.activation,binding(copy.inventory)];
  return sha256(canonical([pin(pair.before),pin(pair.after)]));
}

export function approved(copy:ApprovedCopy) {
  const { activation:a,inventory:s } = copy;
  const grant = a.approved;
  return copy.completeAccess === true && a.format === 1 && Number.isSafeInteger(a.generation) && a.generation > 0 &&
    a.releaseId === letterOf(s.target.stage)+'-'+a.generation && digestOf(s.manifest) === a.bundle &&
    !!grant && typeof grant.approval === 'string' && !!grant.approval.trim() && grant.policy === 'p'+s.policy &&
    typeof grant.candidateId === 'string' && /^c-[1-9][0-9]*$/.test(grant.candidateId) && grant.candidateId === s.target.candidateId &&
    typeof grant.digest === 'string' && /^sha256:[a-f0-9]{64}$/.test(grant.digest) && grant.digest === s.target.digest;
}
const compare = (a:string,b:string) => a === b ? 0 : a < b ? -1 : 1;
async function findings(copy:ApprovedCopy,parse:Parser) {
  // Duplicate groups use the first page. Give both reports the same deterministic route ordering.
  const inventory = structuredClone(copy.inventory);
  inventory.manifest.pages.sort((a,b)=>compare(a.path,b.path));
  const report = await technicalReport(inventory,copy.files,parse);
  const map = new Map<string,Row>();
  for (const row of report) {
    if (row.kind !== 'finding') continue;
    const key = canonical([row.path,row.code]);
    const known = map.get(key);
    if (known) known.count += row.count;
    else map.set(key,{...row});
  }
  return map;
}

// Both sides have already passed the same held authorization and approval checks.
export async function differences(pair:Pair, parse:Parser) {
  const old = await findings(pair.before,parse), current = await findings(pair.after,parse);
  const a = pair.before.inventory, b = pair.after.inventory;
  const paths = (copy:Inventory) => new Set(copy.manifest.pages.map(p=>p.path));
  const before = paths(a), after = paths(b), rules = new Set(b.redirects.map(r=>r.from));
  const originChanged = a.origin !== b.origin;
  const policyChanged = a.access !== b.access || a.search !== b.search || a.policy !== b.policy || originChanged;
  const homeChanged = before.has('/') !== after.has('/');
  const rows:Difference[] = [];
  for (const key of new Set([...old.keys(),...current.keys()])) {
    const previous = old.get(key), latest = current.get(key);
    const { path,priority,code,advice } = (latest ?? previous)!;
    if (!advice || priority === 'info') throw Error('Unknown audit rule');
    const beforeCount = previous?.count ?? 0, afterCount = latest?.count ?? 0;
    const section = area(code);
    const gone = code.startsWith('redirect-') ? !rules.has(path) : code !== 'home-missing' && !after.has(path);
    // An unchanged absolute link may enter or leave local coverage and change the entire Home graph.
    const changedCoverage = originChanged && section === 'links';
    const change:Change = changedCoverage ? 'unverified' : !latest && gone ? 'removed' :
      (code === 'unreachable' && homeChanged || policyChanged && section === 'indexing') ? 'unverified' :
      !previous ? 'new' : !latest ? 'cleared' : beforeCount < afterCount ? 'worse' :
      beforeCount > afterCount ? 'improved' : 'persistent';
    rows.push({ path,code,change,priority,area:section,beforeCount,afterCount,
      advice:changedCoverage ? 'Review local links and reachability against each approved origin. External targets were not checked.' :
        change === 'removed' ? 'Confirm the removed route or rule was intentional and review incoming links.' :
        change === 'cleared' ? 'Verify the change on the approved page before closing this issue.' :
        change === 'unverified' ? 'Review the changed indexing policy or Home coverage before comparing these findings.' : advice });
  }
  const active = (r:Difference) => r.afterCount > 0 && r.change !== 'unverified';
  rows.sort((x,y)=> Number(active(y))-Number(active(x)) ||
    priorities.indexOf(x.priority)-priorities.indexOf(y.priority) || changes.indexOf(x.change)-changes.indexOf(y.change) ||
    y.afterCount-x.afterCount || compare(x.path,y.path) || compare(x.code,y.code));
  const summary = {
    pagesBefore:before.size,pagesAfter:after.size,policyChanged,homeChanged,
    activeRoutes:new Set(rows.filter(active).map(r=>r.path)).size,
    highOpen:rows.filter(r=>active(r) && r.priority==='high').length,
    counts:Object.fromEntries(changes.map(c=>[c,rows.filter(r=>r.change===c).length])),
  };
  return { rows,summary };
}
