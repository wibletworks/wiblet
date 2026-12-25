// Only the host supplies these projections of a reviewed package and a fresh stage decision.
export interface Registration {
  site: string;
  stage: string;
  publicOperations: readonly string[];
  plugin: string;
  pin: string;
  table: string;
  list: readonly string[];
  states: readonly string[];
  operations: Record<string, { do: 'list'; by: 'read'; of: string } | { do: 'move'; by: 'handle'; in: string; to: readonly string[] }>;
}
export interface Access {
  site: string;
  approvedRevision?: string;
  person: string | null;
  stage: string;
  grant: { site: string; person: string; stage: string; plugin: string; pin: string; rights: readonly string[] };
  enabled: boolean;
  allowed: readonly string[]; // Operations allowed by the owner on this stage.
}
type Column = { field: string; label: string };
type Block = { kind: 'heading' | 'text'; words: string } | { kind: 'table' | 'list'; columns: Column[]; size: number };
export interface PluginPage {
  version: 1;
  id: string;
  title: string;
  right: 'read';
  read: string;
  blocks: Block[];
  move?: { operation: string; right: 'handle' };
  custom?: { element: string; tokens: 1 };
}

function requirePage(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid plugin page');
}
function shape(value: unknown, keys: string): asserts value is Record<string, unknown> {
  requirePage(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(k => keys.split(' ').includes(k)));
}
function id(value: unknown): asserts value is string {
  requirePage(typeof value === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(value)
    && value !== 'constructor' && value !== 'prototype');
}
function words(value: unknown, limit: number) {
  requirePage(typeof value === 'string' && value.trim() && value.length <= limit && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value));
}

/** Input is a private, unique-key JSON snapshot. No plugin objects or code cross this boundary. */
function validate(reg: Registration, pages: unknown, prefix: string) {
  id(reg.plugin);
  requirePage(Array.isArray(pages) && pages.length > 0 && pages.length <= 8);
  const seen = new Set<string>();
  for (const page of pages) {
    shape(page, 'version id title right read blocks move custom');
    requirePage(page.version === 1 && typeof page.id === 'string' && page.id.startsWith(prefix) && !seen.has(page.id));
    id(page.id.slice(prefix.length));
    seen.add(page.id);
    words(page.title, 40);
    id(page.read);
    const read = reg.operations[page.read];
    requirePage(Object.hasOwn(reg.operations, page.read) && read?.do === 'list' && read.of === reg.table && page.right === read.by && read.by === 'read');
    if ('move' in page) {
      shape(page.move, 'operation right');
      id(page.move.operation);
      const move = reg.operations[page.move.operation];
      requirePage(Object.hasOwn(reg.operations, page.move.operation) && move?.do === 'move' && move.in === reg.table
        && page.move.right === move.by && move.by === 'handle');
    }
    if ('custom' in page) {
      shape(page.custom, 'element tokens');
      id(page.custom.element);
      requirePage(page.custom.tokens === 1); // Reserved metadata only. Native blocks are mandatory.
    }
    requirePage(Array.isArray(page.blocks) && page.blocks.length >= 1 && page.blocks.length <= 3);
    const kinds = new Set<string>();
    for (const [index, block] of page.blocks.entries()) {
      if (index < page.blocks.length - 1) {
        shape(block, 'kind words');
        requirePage((block.kind === 'heading' || block.kind === 'text') && !kinds.has(block.kind));
        kinds.add(block.kind);
        words(block.words, block.kind === 'heading' ? 40 : 120);
      } else {
        shape(block, 'kind columns size');
        requirePage((block.kind === 'table' || block.kind === 'list') && typeof block.size === 'number'
          && Number.isInteger(block.size) && block.size >= 1 && block.size <= 30);
        requirePage(Array.isArray(block.columns) && block.columns.length >= 1 && block.columns.length <= 2);
        const fields = new Set<string>();
        for (const column of block.columns) {
          shape(column, 'field label');
          requirePage(typeof column.field === 'string' && reg.list.includes(column.field) && !fields.has(column.field) && column.field !== 'state');
          fields.add(column.field);
          words(column.label, 20);
        }
      }
    }
  }
  return structuredClone(pages as PluginPage[]);
}

export interface Catalogue {
  reg: Registration;
  pages: PluginPage[];
  project?: { revision: string; pages: PluginPage[] };
}

export function registerPages(reg: Registration, pages: unknown): Catalogue {
  requirePage(reg.plugin !== 'site');
  return { reg: structuredClone(reg), pages: validate(reg, pages, reg.plugin + '.') };
}

/** The host binds the source independently of the contents of the project file. */
export function extendPages(base: Catalogue, source: { site: string; stage: string; revision: string; pin: string }, file: unknown): Catalogue {
  const { reg } = base;
  requirePage(!base.project && source.site === reg.site && source.stage === reg.stage && source.pin === reg.pin && source.revision);
  shape(file, 'version plugin pages');
  requirePage(file.version === 1 && file.plugin === reg.plugin);
  const pages = validate(reg, file.pages, 'site.' + reg.plugin + '.');
  for (const p of pages) requirePage(reg.publicOperations.includes(p.read) && (!p.move || reg.publicOperations.includes(p.move.operation)));
  return { ...base, project: { revision: source.revision, pages } };
}

export function mayReadRecords(reg: Registration, access: Access) {
  const { person, stage, grant } = access;
  return !!person && !!access.site && reg.site === access.site && grant.site === access.site && reg.stage === stage && !!stage && !!reg.pin && grant.person === person && grant.stage === stage
    && grant.plugin === reg.plugin && grant.pin === reg.pin && grant.rights.includes('read');
}

/** Resolve against the current host catalogue again at dispatch. Never take a page or right from a caller. */

export function resolvePage({ reg, pages, project }: Catalogue, access: Access, key: string) {
  if (!access.enabled || !mayReadRecords(reg, access)) return;
  const page = pages.find(p => p.id === key) ?? (project && project.revision === access.approvedRevision
    ? project.pages.find(p => p.id === key) : undefined);
  if (!page || !access.allowed.includes(page.read)) return;
  const move = page.move;
  const op = move && reg.operations[move.operation];
  const targets = move && op?.do === 'move' && access.allowed.includes(move.operation) && access.grant.rights.includes(op.by)
    ? op.to.filter(state => reg.states.includes(state)) : [];
  return { page, targets, nav: { label: page.title, href: '#/plugins/' + key } };
}
