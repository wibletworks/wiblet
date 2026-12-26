import type { Files, Pin } from './index.mjs';
export * from './index.mjs';

export type Column = {
  name: string; personal: boolean;
  kind: 'state' | 'form' | 'text' | 'long' | 'email' | 'answers' | 'link';
};
export type Right = 'read' | 'handle' | 'export' | 'delete';
export type Effect = 'read' | 'write' | 'disclosure' | 'destructive';
export type Approval = 'current-grant' | 'separate-review';
export type Described = {
  name: string; major: 1; action: 'list' | 'move' | 'set' | 'export' | 'delete'; table: string;
  right: Right; description: string; effect: Effect; approval: Approval; columns: Column[];
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
  annotations: { readOnlyHint: boolean; destructiveHint: boolean };
  permission: { plugin: string; right: Right; scope: string[] };
  status: 'off'; registered: false; agents: false;
};
export type Description = {
  format: 2; kit: '0.5.0'; pin: Pin; contract: 1; operations: Described[]; visitor: string[];
  services: { role: 'consumer' | 'provider'; service: 'email.transactional'; major: 1; status: 'off' }[];
  valid(operation: string, text: string): boolean;
  state: 'off'; registered: false; grants: false; provider: false;
};
export function describePlugin(files: Files, history?: readonly Pin[]): Description;

export type Block = { kind: 'heading' | 'text'; words: string } |
  { kind: 'list' | 'table'; columns: { field: string; label: string }[]; size: number };
export type SitePage = {
  version: 2; id: string; title: string; right: 'read'; read: string; blocks: Block[];
  move?: { operation: string; right: 'handle' };
};
export type Page = SitePage & {
  personal?: string[];
  note?: { operation: string; right: 'handle'; column: string };
  export?: { operation: string; right: 'export'; columns: string[] };
  delete?: { operation: string; right: 'delete' };
};
export type Pages = { version: 2; pin: Pin; table: string; exports: string[]; pages: Page[] };
export type SitePages = { version: 2; plugin: string; pages: SitePage[] };
export type PagesPreview = {
  version: 2; pin: Pin; registration: string; pages: Page[];
  extension: null | { revision: string; digest: string; pages: SitePage[] };
  reference: { origin: 'plugin' | 'project'; page: string; operations: {
    name: string; major: 1; right: Right; effect: Effect; approval: Approval; description: string;
    exported: boolean; columns: string[]; personal: string[]; readable?: boolean;
  }[] }[];
  guides: { path: string; digest: string }[];
  state: 'off'; drawn: false; registered: false; grants: false; provider: false;
};
export function previewPages(files: Files, history: readonly Pin[], descriptor: string,
  project?: { revision: string; registration: string; digest: string; file: string }): PagesPreview;
