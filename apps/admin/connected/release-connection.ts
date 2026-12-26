import type { PublishedGateway, RecoveryStore, Served } from '../src/contracts.ts';
import type { Between, Candidate, Comparison, Destination, FreezeResult, ActResult, PastRelease, ReleaseGateway, ReleaseHistory, StageGateway, StillServed, Together, WaitingCopy } from '../src/release-contracts.ts';

/** What the signed-in connection lends to publishing. It ends with that connection, and so does everything kept through it. */
export interface Line {
  /** One request to this server as this person. Rejects on anything but a 2xx answer, and once the connection has ended. */
  request(path: string, body: unknown): Promise<unknown>;
  /** A corner of this person’s store in this tab. */
  keep(name: string): RecoveryStore;
  /** Entries with unsent work in this tab. */
  keptIn(): string[];
}
export type Part = 'prepare' | 'approve' | 'publish';
export interface Place extends Destination {
  commands?: true;
  may: Part[];
  /** One person may prepare, approve and publish here without anyone else, and this is such a person. */
  alone?: true;
  /** Only for those who take part, who are let in through Wiblet. Left out for a test site from before stages, which has only its address. */
  private?: boolean;
}
export interface Releases extends ReleaseGateway, ReleaseHistory, PublishedGateway, StageGateway {
  /** Where this person takes part in publishing. Empty when this server doesn’t publish at all. */
  places(): Promise<Place[]>;
  /** A page as a copy, or the release it starts from, has it. Null when it can’t be shown to this person. */
  page(candidateId: string, side: 'before' | 'after', path: string): Promise<string | null>;
  servedPage(path: string, destinationId: string): Promise<string | null>;
  /** What every stage still serves of a field, or of a collection through the fields that link to it. Null for whoever isn’t an owner, and from a server that can’t say. */
  still(what: { collection: string; field?: string }): Promise<StillServed[] | null>;
}

const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: { [k: string]: unknown }, ...keys: string[]) => keys.every(k => typeof v[k] === 'string');
const serving = (v: unknown) => plain(v) && texts(v, 'releaseId') && Number.isSafeInteger(v.generation);
const destination = (v: unknown): v is Destination => plain(v) && texts(v, 'id', 'label', 'url');
const links = (v: unknown) => Array.isArray(v) && v.every(x => plain(x) && texts(x, 'path', 'label'));
const each = (v: unknown, ...keys: string[]) => Array.isArray(v) && v.every(x => plain(x) && texts(x, ...keys));
/** An answer in any other shape is no answer. A screen must never fill in what is missing, least of all that something was published. */
function check<T>(v: unknown, fits: boolean): T { if (!fits) throw new Error('Unexpected release answer'); return v as T; }

const strings = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === 'string');
const side = (v: unknown) => v === 'source' || v === 'target';
const releaseNames = (v: unknown) => Array.isArray(v) && v.every(x => x === null || typeof x === 'string');
const lines = (v: unknown) => Array.isArray(v) && v.every(l => plain(l) && texts(l, 'recordId', 'recordTitle') && (l.fieldId === null || typeof l.fieldId === 'string') && 'source' in l && 'target' in l && (l.take === null || side(l.take)) && (l.has === undefined || side(l.has)));
/** Exactly the two stages that were asked about, so that no answer about others is ever taken for theirs. */
const isBetween = (v: unknown, from: string, to: string): v is Between => plain(v) && [[v.from, from], [v.to, to]].every(([x, id]) => destination(x) && serving(x) && x.id === id) && releaseNames(v.base) && [v.goes, v.kept, v.choose].every(lines)
  && (v.design === undefined || (plain(v.design) && texts(v.design, 'source', 'target') && ['goes', 'kept', 'choose'].includes(String(v.design.verdict)) && (v.design.take === null || side(v.design.take))))
  && typeof v.exact === 'boolean' && typeof v.nothing === 'boolean' && each(v.drops, 'fieldId', 'recordId', 'recordTitle') && links(v.removes) && strings(v.wrong);

const refusal = (v: unknown) => plain(v) && (v.status === 'denied' || (v.status === 'changed' && typeof v.message === 'string' && (v.removes === undefined || links(v.removes))));
const isTogether = (t: unknown): t is Together => plain(t) && texts(t, 'id', 'digest', 'policyVersion', 'note') && destination(t.destination) && serving(t.base) && Number.isSafeInteger(t.changes) && (t.design === undefined || (plain(t.design) && texts(t.design, 'before', 'after')))
  && (t.restores === undefined || (plain(t.restores) && texts(t.restores, 'releaseId', 'part'))) && (t.removes === undefined || links(t.removes)) && (t.drops === undefined || strings(t.drops));
const isFinding = (f: unknown) => plain(f) && ['hidden', 'file', 'link'].includes(String(f.kind)) && ['new', 'there', 'fixed'].includes(String(f.state)) && links(f.pages) && Number.isSafeInteger(f.on) && texts(f, 'message') && (f.stops === undefined || f.stops === true);
const isReport = (r: unknown) => plain(r) && texts(r, 'check', 'version', 'message') && ['missing', 'failed', 'unstable', 'passed'].includes(String(r.state)) && Array.isArray(r.said) && r.said.every(s => plain(s) && texts(s, 'version', 'at') && typeof s.passed === 'boolean' && typeof s.counts === 'boolean' && each(s.found, 'path', 'what'));
/** For whoever may see where it came from, all of it. For anyone else, only what stops showing here. */
const isBrings = (b: unknown) => plain(b) && strings(b.drops) && (b.elsewhere === true || (destination(b.from) && serving(b.from) && releaseNames(b.base) && typeof b.exact === 'boolean' && lines(b.kept)));
const isCandidate = (c: unknown): c is Candidate => plain(c) && texts(c, 'id', 'digest', 'preparedBy', 'preparedAt', 'note', 'policyVersion') && destination(c.destination) && serving(c.base)
  && each(c.included, 'recordId', 'recordTitle', 'fieldId') && each(c.leftOut, 'recordId', 'recordTitle', 'fieldId') && links(c.pages) && (c.removes === undefined || links(c.removes)) && each(c.blockers, 'message')
  && (c.approval === null || (plain(c.approval) && texts(c.approval, 'by', 'at'))) && (c.serving === null || serving(c.serving)) && plain(c.may) && [c.may.approve, c.may.publish].every(m => m === true || typeof m === 'string')
  && (c.findings === undefined || (Array.isArray(c.findings) && c.findings.every(isFinding))) && (c.reports === undefined || (Array.isArray(c.reports) && c.reports.every(isReport)))
  && (c.brings === undefined || isBrings(c.brings)) && (c.together === undefined || (isTogether(c.together) && c.together.destination.id !== c.destination.id))
  && (c.activation === null || (serving(c.activation) && plain(c.activation) && texts(c.activation, 'by', 'at') && plain(c.activation.check) && ['not-checked', 'matched', 'failed'].includes(String(c.activation.check.state)) && each(c.activation.check.pages, 'path', 'result')));

/** A server from before stages has no such address, and nothing to say about them. */
const none = (error: { status?: unknown } | undefined) => { if (error?.status === 404) return null; throw error; };

export function releaseConnection(line: Line): Releases {
  const ask = (name: string, body: object) => line.request(`/api/release/${name}`, body);
  const act = async (name: string, body: object) => { const v = await ask(name, body); return check<ActResult>(v, refusal(v) || (plain(v) && v.status === 'applied')); };
  const frozen = async (name: string, body: object) => { const v = await ask(name, body); return check<FreezeResult>(v, refusal(v) || (plain(v) && v.status === 'frozen' && typeof v.candidateId === 'string')); };
  const html = async (name: string, body: object) => { const v = await ask(name, body); return check<{ html: string | null }>(v, plain(v) && (v.html === null || typeof v.html === 'string')).html; };
  return {
    async places() {
      // A server from before publishing has no such address.
      const v = await ask('destinations', {}).catch(error => { if (error?.status === 404) return []; throw error; });
      return check<Place[]>(v, Array.isArray(v) && v.every(x => destination(x) && Array.isArray((x as unknown as Place).may) && ['undefined', 'boolean'].includes(typeof (x as unknown as Place).private)));
    },
    async compare(request) {
      const v = await ask('compare', request);
      return check<Comparison | null>(v, v === null || (plain(v) && destination(v.destination) && serving(v.serving) && each(v.differences, 'recordId', 'recordTitle', 'fieldId') && each(v.blockers, 'message') && plain(v.records)));
    },
    freeze: r => frozen('freeze', r),
    restore: r => frozen('restore', r),
    bring: r => frozen('bring', r),
    async candidate(candidateId) {
      const v = await ask('candidate', { candidateId });
      return check(v, plain(v) && (v.status === 'missing' || v.status === 'denied' || (v.status === 'ok' && isCandidate(v.candidate) && v.candidate.id === candidateId)));
    },
    approve: i => act('approve', i),
    activate: i => act('activate', i),
    async check(r) { await ask('check', r); },
    async operation(operationId) {
      const v = await ask('operation', { operationId });
      return check(v, plain(v) && (v.status === 'not-applied' || v.status === 'unknown' || (v.status === 'applied' && typeof v.candidateId === 'string')));
    },
    async releases(destinationId) {
      const v = await ask('history', { destinationId });
      return check<{ releases: PastRelease[] | null }>(v, plain(v) && (v.releases === null || (Array.isArray(v.releases) && v.releases.every(r => serving(r) && plain(r) && texts(r, 'by', 'at', 'note') && links(r.removes) && (r.check === undefined || ['not-checked', 'matched', 'failed'].includes(String(r.check))))))).releases;
    },
    async waiting(destinationId) {
      const v = await ask('waiting', { destinationId });
      return check<{ copies: WaitingCopy[] | null }>(v, plain(v) && (v.copies === null || (each(v.copies, 'candidateId', 'preparedBy', 'preparedAt', 'note') && (v.copies as { approved: unknown; mayApprove: unknown }[]).every(c => typeof c.approved === 'boolean' && typeof c.mayApprove === 'boolean')))).copies;
    },
    async between(r) {
      const v = await ask('between', r).catch(none);
      return check<Between | null>(v, v === null || isBetween(v, r.from, r.to));
    },
    async preview(r) {
      const v = await ask('preview', r).catch(none);
      return check<{ url: string; until: string } | null>(v, v === null || (plain(v) && texts(v, 'url', 'until') && /^https?:\/\//.test(String(v.url)) && !Number.isNaN(Date.parse(String(v.until)))));
    },
    async endPreview(r) { await ask('end-preview', r).catch(none); },
    async served(recordId) {
      const v = await ask('served', { recordId });
      return check<{ served: Served[] }>(v, plain(v) && Array.isArray(v.served) && v.served.every(s => plain(s) && destination(s.destination) && texts(s, 'releaseId', 'activatedAt') && plain(s.body))).served;
    },
    async still(what) {
      const v = await ask('still', what).catch(none);
      return v === null ? null : check<{ stages: StillServed[] | null }>(v, plain(v) && (v.stages === null || (Array.isArray(v.stages) && v.stages.every(s => plain(s) && destination(s.destination) && (s.count === null || Number.isInteger(s.count)) && strings(s.titles))))).stages;
    },
    page: (candidateId, side, path) => html('page', { candidateId, side, path }),
    servedPage: (path, destinationId) => html('served-page', { path, destinationId }),
  };
}
