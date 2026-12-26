export type Files = ReadonlyMap<string, Uint8Array>;
export type Pin = { id: string; publisher: string; version: string; digest: string };
export type Candidate = {
  name: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
  annotations: { readOnlyHint: boolean };
  permission: { plugin: string; right: 'read' | 'handle'; scope: string[] };
  registered: false;
  agents: false;
};
export type Report = {
  format: 1; sdk: '0.5.0'; pin: Pin; contract: 1;
  navigation: null | { version: 1; icon: 'entries'; place: 'visitors'; pages: {
    all: { title: string; right: 'read'; read: string; actions: [string] };
  }};
  lifecycle: { initial: 'off'; activation: false; migration: false; removal: false };
  mcp: { tools: never[]; candidates: Candidate[]; excluded: { id: string; reason: 'visitor' | 'unsupported' }[] };
};
export function validatePlugins(packages: readonly Files[], history?: readonly Pin[]): Pin[];
export function generate(files: Files, history?: readonly Pin[]): {
  report: Report; declarations: string; validator: string;
  valid(operation: string, text: string): boolean;
};

export type ProjectPlan = {
  format: 1;
  lock: { format: 1; plugins: (Pin & { required: true; source: { kind: 'local'; path: string } })[] };
  prepare: { pin: Pin; needs: Pin[]; state: 'off' }[];
  expected: { v: 1; status: 'ok'; operations: {
    operation: string; major: 1; pin: Pin; action: 'list' | 'set' | 'move' | 'add' | 'export' | 'delete';
    right: 'visitor' | 'read' | 'handle' | 'export' | 'delete';
    effect: 'read' | 'write' | 'disclosure' | 'destructive'; actor: 'visitor' | 'delegable';
    approval: 'checked-visitor-attempt' | 'current-grant' | 'separate-review'; status: 'off';
  }[]; services: ({
    major: 1; pin: Pin; status: 'off';
  } & (
    | { role: 'consumer' | 'provider'; service: 'email.transactional' }
    | { role: 'provider'; service: 'analytics.events' }
  ))[] };
};
export function planProject(packages: readonly Files[], history?: readonly Pin[]): ProjectPlan;
export function checkRegistration(packages: readonly Files[], history: readonly Pin[], lock: unknown,
  catalogue: unknown): { format: 1; compatible: true; registered: false };

export type StageReview = {
  action: 'install-off' | 'activate' | 'withdraw';
  site: string; stage: 'dev' | 'test' | 'production'; database: string;
  epoch: number; generation: number; policy: string; sourcePin: string; pin: Pin;
};
export type Held = StageReview & {
  current: true; state: 'absent' | 'off' | 'enabled' | 'withdrawn'; history: Pin[];
};
export function reviewStage(files: Files, request: StageReview, readHeld: () => Promise<Held>):
  Promise<{ request: StageReview; proposed: 'off' | 'enabled' | 'withdrawn';
    applied: false; registered: false; grants: false; provider: false }>;

export type NativeBlock = { kind: 'heading' | 'text'; words: string } |
  { kind: 'list' | 'table'; columns: { field: 'form'; label: string }[]; size: number };
export type NativePage = {
  version: 1; id: string; title: string; read: string; right: 'read'; blocks: NativeBlock[];
  move?: { operation: string; right: 'handle' };
  custom?: { element: string; tokens: 1 };
};
export type Registration = { version: 1; pin: Pin; table: string; exports: string[]; pages: NativePage[] };
export type ProjectPages = { version: 1; plugin: string; pages: NativePage[] };
export type ProjectReview = { revision: string; registration: string; digest: string; file: string };
export type RegistrationPreview = {
  version: 1; pin: Pin; registration: string; pages: NativePage[];
  extension: null | { revision: string; digest: string; pages: NativePage[] };
  reference: { origin: 'plugin' | 'project'; page: string; operations: {
    name: string; major: 1; right: 'read' | 'handle'; effect: 'read' | 'write';
    description: string; exported: boolean;
  }[] }[];
  guides: { path: string; digest: string }[];
  mcp: Report['mcp']; state: 'off'; registered: false; grants: false; provider: false;
};
export function previewRegistration(files: Files, history: readonly Pin[], descriptor: string,
  project?: ProjectReview): RegistrationPreview;
