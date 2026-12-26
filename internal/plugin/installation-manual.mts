// A local private catalogue. All inputs apart from search/topic/asset IDs belong to the trusted host.
// No renderer, authentication, persisted activation or database is supplied by this module.
import { createHash } from 'node:crypto';
import { captureStoredPackage } from './store.mts';
import { check, fields, id } from './declarations.mts';

export type Audience = 'editor' | 'developer' | 'agent' | 'maintainer';
export type ManualPin = { publisher: string; id: string; version: string; digest: string };
export type ManualContext = { site: string; stage: string; locale: string; audiences: readonly Audience[];
  grants: readonly ManualPin[]; providers?: readonly { capability: string; pin: ManualPin }[]; siteGrants?: readonly { id: string; digest: string }[]; receiptRelease?: string; pending?: boolean };
export type ManualBlock = { kind: 'heading' | 'paragraph' | 'list' | 'code'; text: string; level?: number };
type Link = { topic: string; optional?: boolean } | { capability: string; target: string; optional: true };
type AssetSpec = { id: string; path: string; digest: string };
type Guide = { topic: string; title: string; locale: string; audience: Audience[]; path: string;
  digest: string; contracts: string[]; related: Link[]; assets: AssetSpec[] };
export type ReviewedGuide = Omit<Guide, 'path' | 'assets'> & { bytes: Uint8Array;
  assets: (Omit<AssetSpec, 'path'> & { bytes: Uint8Array })[] };
export type PackageGuideReview = { pin: ManualPin; contract: 1; topics: Guide[]; manifestDigest?: string };
type Content = { id: string; title: string; locale: string; audience: Audience[]; version: string;
  digest: string; contracts: string[]; refs: Link[]; blocks: ManualBlock[];
  assets: Map<string, { bytes: Uint8Array; digest: string }>; pin?: ManualPin; provided?: string[] };
export type ManualState = 'active' | 'pending' | 'retained' | 'core' | 'site';
export type ManualTopic = { id: string; title: string; locale: string; audience: Audience[]; version: string;
  digest: string; contracts: string[]; state: ManualState; release?: string; blocks: ManualBlock[];
  related: ManualSummary[]; assets: string[] };
export type ManualSummary = Omit<ManualTopic, 'blocks' | 'related' | 'assets'>;
type SlotState = 'active' | 'pending' | 'off' | 'quarantine';
export type ManualPackageSlot = { pin: ManualPin; state: SlotState; review?: PackageGuideReview };
export type ManualStage = { site: string; stage: string; release: string; packages: ManualPackageSlot[];
  siteVersion: string; siteGuides: ReviewedGuide[]; siteContracts: string[] };
type Snapshot = { release: string; site: Content[]; slots: { pin: ManualPin; state: SlotState; topics: Content[] }[] };
type Visible = { content: Content; state: ManualState; release?: string };
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const validLocale = (v: unknown): v is string => typeof v === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/.test(v);
const validTopic = (v: unknown): v is string => typeof v === 'string' && v.length <= 240 &&
  v.split('/').length === 4 && v.split('/').slice(0, 3).every(p => /^[a-z][a-z0-9-]{0,62}$/.test(p)) && validLocale(v.split('/')[3]);
const safeString = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const contractId = (s: unknown): s is string => safeString(s, 160) && /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+(?:@[1-9][0-9]*)?$/.test(s);
const audiences = ['editor', 'developer', 'agent', 'maintainer'] as const;
const same = (a: ManualPin, b: ManualPin) => a.publisher === b.publisher && a.id === b.id && a.version === b.version && a.digest === b.digest;
const scope = (site: string, stage: string) => id(site, 'manual.site') + '/' + id(stage, 'manual.stage');
const clonePin = (pin: ManualPin): ManualPin => ({ publisher: pin.publisher, id: pin.id, version: pin.version, digest: pin.digest });
function pinValid(pin: ManualPin) {
  id(pin.publisher, 'manual.publisher'); id(pin.id, 'manual.package');
  check(!['core', 'site'].includes(pin.publisher) && safeString(pin.version, 100) && digest(pin.digest), 'manual.pin');
}
function decode(bytes: Uint8Array, max: number): string {
  check(bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.byteLength <= max, 'manual.bytes');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  check(!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(text.replace(/[\t\n\r]/g, '')), 'manual.control');
  return text.replaceAll('\r\n', '\n');
}
/** Render only safe text blocks. Markdown links lose their destination; only reviewed related IDs are navigable. */
export function manualBlocks(bytes: Uint8Array): ManualBlock[] {
  const result: ManualBlock[] = [];
  let code: string[] | undefined, fence = '', para: string[] = [];
  const add = (block: ManualBlock) => { check(result.length < 512 && block.text.length <= 12000, 'manual.block'); result.push(block); };
  const flush = () => { if (para.length) add({ kind: 'paragraph', text: para.join('\n') }); para = []; };
  for (const line of decode(bytes, 131072).split('\n')) {
    check(line.length <= 12000, 'manual.line');
    if (code) {
      if (line.trim() === fence) { add({ kind: 'code', text: code.join('\n') }); code = undefined; }
      else code.push(line);
      continue;
    }
    const opening = /^\s*(`{3,}|~{3,})[a-zA-Z0-9_-]*\s*$/.exec(line);
    if (opening) { flush(); code = []; fence = opening[1]!; continue; }
    const unquoted = line.replace(/`[^`]*`/g, '');
    check(!/<[!/?A-Za-z]|!\[/.test(unquoted), 'manual.raw-html-or-embed');
    const text = line.replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1');
    const heading = /^(#{1,6})\s+(.+)$/.exec(text);
    if (!text.trim()) flush();
    else if (heading) { flush(); add({ kind: 'heading', text: heading[2]!, level: heading[1]!.length }); }
    else if (/^\s*(?:[-*]|\d+\.)\s+/.test(text)) { flush(); add({ kind: 'list', text }); }
    else para.push(text);
  }
  check(code === undefined, 'manual.code-fence'); flush();
  check(result.length, 'manual.empty'); return result;
}
/** Revision digest includes reviewed metadata and raw file/asset digests, not merely the Markdown bytes. */
export function manualGuideRevision(prefix: string, version: string, guide: ReviewedGuide, pin?: ManualPin) {
  return hash(Buffer.from(JSON.stringify([prefix, version, pin ? clonePin(pin) : null, guide.topic, guide.title, guide.locale,
    guide.audience, guide.digest, guide.contracts, guide.related.map(r => 'topic' in r ? [r.topic, !!r.optional] : [r.capability, r.target, true]), guide.assets.map(a => [a.id, a.digest])])));
}
function topic(prefix: string, version: string, guide: ReviewedGuide, allowed: readonly string[], pin?: ManualPin): Content {
  const name = id(guide.topic, 'manual.topic');
  check(validLocale(guide.locale) && safeString(guide.title, 160) && safeString(version, 100) && digest(guide.digest), 'manual.topic-meta');
  check(Array.isArray(guide.audience) && guide.audience.length > 0 && guide.audience.length <= 4 &&
    guide.audience.every(a => audiences.includes(a)) && new Set(guide.audience).size === guide.audience.length, 'manual.audience');
  check(Array.isArray(guide.contracts) && guide.contracts.length <= 32 && guide.contracts.every(c => contractId(c) && allowed.includes(c)) &&
    new Set(guide.contracts).size === guide.contracts.length, 'manual.contracts');
  check(Array.isArray(guide.related) && guide.related.length <= 32 && guide.related.every(l => {
    if ('topic' in l) {
      fields(l, 'manual.related', ['topic'], ['optional']); return validTopic(l.topic) && (l.optional === undefined || typeof l.optional === 'boolean');
    }
    fields(l, 'manual.provider-link', ['capability', 'target', 'optional']);
    return contractId(l.capability) && allowed.includes(l.capability) && id(l.target, 'manual.provider-topic') && l.optional === true;
  }) && new Set(guide.related.map(l => 'topic' in l ? l.topic : l.capability + '/' + l.target)).size === guide.related.length, 'manual.related');
  check(guide.bytes instanceof Uint8Array && guide.bytes.byteLength <= 131072 && hash(guide.bytes) === guide.digest, 'manual.guide-digest');
  const assets = new Map<string, { bytes: Uint8Array; digest: string }>();
  check(Array.isArray(guide.assets) && guide.assets.length <= 8, 'manual.assets');
  for (const asset of guide.assets) {
    id(asset.id, 'manual.asset'); check(!assets.has(asset.id) && digest(asset.digest), 'manual.asset-meta');
    decode(asset.bytes, 65536); check(hash(asset.bytes) === asset.digest, 'manual.asset-digest');
    assets.set(asset.id, { bytes: Uint8Array.from(asset.bytes), digest: asset.digest });
  }
  return { id: prefix + '/' + name + '/' + guide.locale, title: guide.title, locale: guide.locale,
    audience: [...guide.audience], version, digest: manualGuideRevision(prefix, version, guide, pin), contracts: [...guide.contracts], refs: guide.related.map(r => ({ ...r })),
    blocks: manualBlocks(guide.bytes), assets, ...(pin && { pin: clonePin(pin) }) };
}
async function packageTopics(store: string, pin: ManualPin, review: PackageGuideReview | undefined) {
  pinValid(pin);
  const stored = await captureStoredPackage(store, pin.digest);
  check(same(stored.pin, pin), 'manual.package-pin');
  // The existing validator already parsed/validated these exact manifest bytes as unique-key JSON.
  const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(stored.files.get('plugin.json')!));
  check(review && same(review.pin, pin) && review.contract === manifest.contract, 'manual.review');
  // New packages may carry the structured manifest; legacy pins need an explicit trusted per-pin review.
  // A packaged manifest cannot silently differ from the review or be bypassed by a legacy override.
  const docManifest = stored.files.get('manual.json');
  if (docManifest) {
    check(digest(review.manifestDigest) && docManifest.byteLength <= 65536 && hash(docManifest) === review.manifestDigest, 'manual.metadata-digest');
    const canonical = JSON.stringify({ contract: review.contract, topics: review.topics });
    check(decode(docManifest, 65536).trim() === canonical, 'manual.metadata-reviewed');
  } else check(review.manifestDigest === undefined, 'manual.metadata-missing');
  check(Array.isArray(review.topics) && review.topics.length >= 2 && review.topics.length <= 32, 'manual.topics');
  const wanted = new Set<string>(manifest.guides);
  const covered = new Set<string>();
  const allowed = Object.keys(manifest.operations ?? {}).map(key => pin.id + '.' + key);
  const provided = (manifest.provides ?? []).map((descriptor: { service: string; major: number }) => descriptor.service + '@' + descriptor.major);
  for (const descriptor of [...(manifest.uses ?? []), ...(manifest.provides ?? [])]) allowed.push(descriptor.service + '@' + descriptor.major);
  const topics = review.topics.map(spec => {
    fields(spec, 'manual.topic', ['topic', 'title', 'locale', 'audience', 'path', 'digest', 'contracts', 'related', 'assets']);
    check(wanted.has(spec.path), 'manual.guide-declaration'); covered.add(spec.path);
    const bytes = stored.files.get(spec.path); check(bytes, 'manual.guide');
    check(Array.isArray(spec.assets) && spec.assets.length <= 8, 'manual.assets');
    const assets = spec.assets.map(asset => {
      fields(asset, 'manual.asset', ['id', 'path', 'digest']);
      check(typeof asset.path === 'string' && asset.path.endsWith('.txt') && stored.files.has(asset.path), 'manual.asset-declaration');
      return { id: asset.id, digest: asset.digest, bytes: stored.files.get(asset.path)! };
    });
    return { ...topic(pin.publisher + '/' + pin.id, pin.version, { ...spec, bytes, assets }, allowed, pin), provided: [...provided] };
  });
  check([...wanted].every(path => covered.has(path)) && topics.some(t => t.audience.includes('editor')) && topics.some(t => t.audience.includes('developer')), 'manual.coverage');
  return topics;
}
function distinct(topics: readonly Content[]) { check(new Set(topics.map(t => t.id)).size === topics.length, 'manual.topic-collision'); }
function bounded(topics: readonly Content[]) {
  check(topics.length <= 128 && topics.reduce((total, t) => total + t.blocks.reduce((n, b) => n + Buffer.byteLength(b.text), 0)
    + [...t.assets.values()].reduce((n, a) => n + a.bytes.byteLength, 0), 0) <= 1048576, 'manual.catalogue-size');
}
function summary(v: Visible): ManualSummary {
  const { id, title, locale, audience, version, digest, contracts } = v.content;
  return { id, title, locale, audience: [...audience], version, digest, contracts: [...contracts], state: v.state, ...(v.release && { release: v.release }) };
}
/** No persistent pointer or permission source yet. The caller is trusted to bind commit to the verified activation transaction. */
export class ManualCatalogue {
  readonly #core: Content[];
  readonly #stages = new Map<string, { revision: number; current: Snapshot; retained: Map<string, Snapshot>; quarantined: Set<string> }>();
  readonly #prepared = new WeakMap<object, { key: string; revision: number; snapshot: Snapshot }>();
  readonly #store: string;
  readonly #indexReady: () => boolean;
  constructor(store: string, core: { version: string; guides: ReviewedGuide[]; contracts: string[] }, indexReady = () => true) {
    this.#store = store; this.#indexReady = indexReady;
    check(core.guides.length <= 32, 'manual.core-size');
    this.#core = core.guides.map(g => topic('core/wiblet', core.version, g, core.contracts));
    distinct(this.#core); bounded(this.#core);
  }
  async prepare(input: ManualStage): Promise<object> {
    // Snapshot host-supplied values before awaiting capture. No caller can mutate a prepared pointer.
    const data = structuredClone(input);
    const key = scope(data.site, data.stage);
    const earlier = this.#stages.get(key);
    const revision = earlier?.revision ?? 0;
    check(digest(data.release) && data.packages.length <= 32 && data.siteGuides.length <= 32, 'manual.stage-input');
    const site = data.siteGuides.map(g => topic('site/' + data.site, data.siteVersion, g, data.siteContracts));
    const slots: Snapshot['slots'] = [];
    const ids = new Set<string>(), pins = new Set<string>(), publishers = new Map<string, string>();
    for (const item of data.packages) {
      pinValid(item.pin);
      check(!publishers.has(item.pin.id) || publishers.get(item.pin.id) === item.pin.publisher, 'manual.publisher-conflict');
      publishers.set(item.pin.id, item.pin.publisher);
      check(['active', 'pending', 'off', 'quarantine'].includes(item.state) && !pins.has(item.pin.digest), 'manual.slot'); pins.add(item.pin.digest);
      const key = item.pin.publisher + '/' + item.pin.id + '/' + item.state;
      check(!ids.has(key), 'manual.slot-collision'); ids.add(key);
      check(!earlier?.quarantined.has(item.pin.digest) || (item.state === 'off' || item.state === 'quarantine'), 'manual.quarantined-pin');
      const topics = item.state === 'active' || item.state === 'pending' ? await packageTopics(this.#store, item.pin, item.review) : [];
      distinct(topics); slots.push({ pin: clonePin(item.pin), state: item.state, topics });
    }
    const active = slots.filter(s => s.state === 'active').flatMap(s => s.topics);
    distinct([...this.#core, ...active, ...site]);
    bounded([...site, ...slots.flatMap(s => s.topics)]);
    // Required links must resolve in the chosen release; optional links can be absent. Permission is checked at read time.
    const known = new Set([...this.#core, ...active, ...site].map(t => t.id));
    for (const t of [...active, ...site]) for (const ref of t.refs) if ('topic' in ref) check(ref.optional || known.has(ref.topic), 'manual.required-link');
    const token = Object.freeze({}); this.#prepared.set(token, { key, revision, snapshot: { release: data.release, site, slots } });
    return token;
  }
  commit(token: object) {
    const next = this.#prepared.get(token); check(next, 'manual.prepared');
    this.#prepared.delete(token);
    const old = this.#stages.get(next.key); check((old?.revision ?? 0) === next.revision, 'manual.stale-preparation');
    const retained = new Map(old?.retained);
    check(!old || old.current.release !== next.snapshot.release, 'manual.release-reuse');
    if (old) retained.set(old.current.release, old.current);
    // No silently replacing older retained release content, even on rollback: the host requests that exact stored release.
    check(!retained.has(next.snapshot.release), 'manual.release-reuse');
    check(retained.size <= 16 && (old || this.#stages.size < 8), 'manual.retention-limit');
    const quarantined = new Set(old?.quarantined);
    for (const slot of next.snapshot.slots) if (slot.state === 'quarantine') quarantined.add(slot.pin.digest);
    check(quarantined.size <= 128, 'manual.quarantine-limit');
    this.#stages.set(next.key, { revision: next.revision + 1, current: next.snapshot, retained, quarantined });
  }
  /** Emergency closure changes visibility, even if the index or another package is unavailable. The host must confirm closure. */
  close(site: string, stage: string, pin: ManualPin, state: 'off' | 'quarantine', expectedRelease: string) {
    const key = scope(site, stage), old = this.#stages.get(key);
    check(old && old.current.release === expectedRelease && ['off', 'quarantine'].includes(state), 'manual.close-context');
    check(old.current.slots.some(s => same(s.pin, pin)), 'manual.close-pin');
    const current = { ...old.current, slots: old.current.slots.map(s => same(s.pin, pin) ? { ...s, state } : s) };
    const quarantined = new Set(old.quarantined);
    if (state === 'quarantine') quarantined.add(pin.digest);
    // Emergency closure must still succeed at the bound; keep the current slot closed and refuse any further activation.
    this.#stages.set(key, { revision: old.revision + 1, current, retained: old.retained, quarantined });
  }
  async rollback(site: string, stage: string, release: string, expectedCurrent: string) {
    const key = scope(site, stage), old = this.#stages.get(key);
    check(old && old.current.release === expectedCurrent && digest(release), 'manual.rollback-context');
    const to = old.retained.get(release); check(to, 'manual.rollback-release');
    for (const slot of to.slots) if (slot.state === 'active' || slot.state === 'pending') {
      check(!old.quarantined.has(slot.pin.digest), 'manual.rollback-quarantine');
      const captured = await captureStoredPackage(this.#store, slot.pin.digest);
      check(same(captured.pin, slot.pin), 'manual.rollback-pin');
    }
    check(this.#stages.get(key) === old, 'manual.rollback-stale');
    const retained = new Map(old.retained); retained.delete(release); retained.set(old.current.release, old.current);
    this.#stages.set(key, { revision: old.revision + 1, current: to, retained, quarantined: old.quarantined });
  }
  #visible(ctx: ManualContext): Visible[] {
    const key = scope(ctx.site, ctx.stage);
    check(validLocale(ctx.locale) && Array.isArray(ctx.audiences) && ctx.audiences.every(a => audiences.includes(a)) &&
      Array.isArray(ctx.grants) && ctx.grants.length <= 64 && (!ctx.receiptRelease || digest(ctx.receiptRelease)) &&
      (!ctx.pending || (!ctx.receiptRelease && ctx.audiences.includes('maintainer'))) && (!ctx.siteGrants || (Array.isArray(ctx.siteGrants) && ctx.siteGrants.length <= 64)) &&
      (!ctx.providers || (Array.isArray(ctx.providers) && ctx.providers.length <= 32)), 'manual.context');
    const entry = this.#stages.get(key);
    const value: Visible[] = this.#core.map(content => ({ content, state: 'core' }));
    if (!entry) return value;
    const snapshot = ctx.receiptRelease && ctx.receiptRelease !== entry.current.release ? entry.retained.get(ctx.receiptRelease) : entry.current;
    if (!snapshot) return value;
    const old = snapshot !== entry.current;
    for (const content of snapshot.site) if (ctx.siteGrants?.some(g => g.id === content.id && g.digest === content.digest))
      value.push({ content, state: old ? 'retained' : 'site', release: snapshot.release });
    for (const slot of snapshot.slots) {
      const usePending = ctx.pending && !old && snapshot.slots.some(s => s.state === 'pending' && s.pin.id === slot.pin.id);
      if (slot.state !== (usePending ? 'pending' : 'active') || entry.quarantined.has(slot.pin.digest) || !ctx.grants.some(g => same(g, slot.pin))) continue;
      // If the current plugin is off/quarantined its historical guide is not an action guide. Keep only core recovery.
      if (old && (!entry.current.slots.some(s => s.state === 'active' && s.pin.publisher === slot.pin.publisher && s.pin.id === slot.pin.id) ||
        entry.current.slots.some(s => same(s.pin, slot.pin) && (s.state === 'off' || s.state === 'quarantine')))) continue;
      for (const content of slot.topics) value.push({ content, state: old ? 'retained' : slot.state, release: snapshot.release });
    }
    return value;
  }
  #permitted(ctx: ManualContext) {
    return this.#visible(ctx).filter(v => v.state === 'core' || v.content.audience.some(a => ctx.audiences.includes(a)));
  }
  #pick(ctx: ManualContext, topicId: string) {
    check(validTopic(topicId), 'manual.topic-id'); return this.#permitted(ctx).find(v => v.content.id === topicId);
  }
  read(ctx: ManualContext, topicId: string): ManualTopic | undefined {
    const v = this.#pick(ctx, topicId); if (!v) return;
    return { ...summary(v), blocks: v.content.blocks.map(b => ({ ...b })), related: this.related(ctx, topicId), assets: [...v.content.assets.keys()] };
  }
  related(ctx: ManualContext, topicId: string): ManualSummary[] {
    const v = this.#pick(ctx, topicId); if (!v) return [];
    return v.content.refs.flatMap(ref => {
      if ('topic' in ref) { const visible = this.#pick(ctx, ref.topic); return visible ? [summary(visible)] : []; }
      // The authenticated host supplies a currently approved selection, not an installed-provider guess.
      const choices = ctx.providers?.filter(p => p.capability === ref.capability) ?? [];
      if (choices.length !== 1) return [];
      const pin = choices[0]!.pin;
      const prefix = pin.publisher + '/' + pin.id + '/' + ref.target + '/';
      const visible = this.#permitted(ctx).filter(x => x.content.pin && same(x.content.pin, pin) &&
        x.content.id.startsWith(prefix) && x.content.contracts.includes(ref.capability) && x.content.provided?.includes(ref.capability) && x.state !== 'pending');
      const chosen = visible.find(x => x.content.locale === ctx.locale) ?? visible.find(x => x.content.locale === 'en');
      return chosen ? [summary(chosen)] : [];
    });
  }
  asset(ctx: ManualContext, topicId: string, assetId: string) {
    id(assetId, 'manual.asset-id'); const v = this.#pick(ctx, topicId); const a = v?.content.assets.get(assetId);
    if (a) return { bytes: Uint8Array.from(a.bytes), digest: a.digest, contentType: 'text/plain; charset=utf-8' as const };
  }
  search(ctx: ManualContext, query: string, mode: 'read' | 'discover' = 'read') {
    check(typeof query === 'string' && query.length <= 160 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(query), 'manual.query');
    // Filter beforehand, never generate an index containing disallowed titles or body text.
    const visible = this.#permitted(ctx);
    const language = new Map<string, Visible>();
    const rank = (v: Visible) => v.content.locale === ctx.locale ? 2 : v.content.locale === 'en' ? 1 : 0;
    for (const v of visible) {
      const key = v.content.id.slice(0, v.content.id.lastIndexOf('/'));
      if (!language.has(key) || rank(v) > rank(language.get(key)!)) language.set(key, v);
    }
    const permitted = [...language.values()];
    try { if (!this.#indexReady()) return { available: false, count: 0, hits: [] }; }
    catch { return { available: false, count: 0, hits: [] }; }
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = permitted.flatMap(v => {
      const segments = mode === 'discover' ? [v.content.title, v.content.id] :
        [v.content.title, v.content.id, v.content.version, ...v.content.contracts, ...v.content.blocks.map(b => b.text)];
      if (!terms.every(word => segments.some(text => text.toLowerCase().includes(word)))) return [];
      const snippet = mode === 'discover' ? v.content.title : segments.find(s => terms.some(word => s.toLowerCase().includes(word))) ?? segments[0]!;
      return [{ ...summary(v), snippet: snippet.slice(0, 240) }];
    });
    return { available: true, count: hits.length, hits: hits.slice(0, 50) };
  }
}
