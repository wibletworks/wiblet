// What an owner signs to install, update, withdraw or remove one ordinary plugin, and what each
// decision leads to. Shared by the admin, which has it signed, and the Bridge, which applies it.
// No state here is ever on. Forms and email providers have their own path and are refused.
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { validatePlugins } from './validate.mts';

export type Pin = ReturnType<typeof validatePlugins>[number];
export type Files = ReadonlyMap<string, Uint8Array>;
/** The installation, site, stage and owner that one decision is good for. */
export type Scope = { installation: string; site: string; stage: 'test'; database: string; epoch: number; owner: string };
export type Action = 'install' | 'update' | 'withdraw' | 'remove';
export type Decision = Scope & Pin & {
  action: Action;
  /** The plugin's own revision that the owner saw. 0 if it was never here. */
  revision: number;
  once: string; issued: number; expires: number;
};
export type State = 'off' | 'withdrawn' | 'removed';
/** `instance` is given once, at the first install, and stays with the ID through every later change. */
export type Family = Pin & { instance: string; revision: number; state: State };
export type Receipt = Family & { once: string; action: Action };

export const CALL = 'plugin.ordinary.v1';
/** The paired link takes a million bytes in one question. This is for the files in it, written out. The signed words need the rest. */
const WRITTEN = 950_000;
export const LIFETIME = 900;
const FORMAT = 'wiblet-ordinary-plugin/v1';
const RESERVED = ['forms'];
const keys = ['installation', 'site', 'stage', 'database', 'epoch', 'owner', 'action', 'publisher', 'id', 'version', 'digest',
  'revision', 'once', 'issued', 'expires'] as const;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

function need(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why);
}
const label = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\p{Cc}\p{Cs}\p{Cf}]/u.test(value);
const whole = (value: unknown, least: number) => Number.isSafeInteger(value) && (value as number) >= least;
const newer = (a: string, b: string) => {
  const [x, y] = [a, b].map(version => version.split('.').map(Number)) as [number[], number[]];
  const at = x.findIndex((part, i) => part !== y[i]);
  return at >= 0 && x[at]! > y[at]!;
};

/** The exact bytes to sign. One decision has one spelling. */
export function decisionBytes(input: Decision): Buffer {
  const d = structuredClone(input);
  need(same(Object.keys(d).sort(), [...keys].sort()), 'Unexpected field in a plugin decision.');
  need(d.stage === 'test' && uuid.test(d.installation) && uuid.test(d.database) && label(d.site) && label(d.owner) && whole(d.epoch, 1),
    'Expected one paired Test stage.');
  need(['install', 'update', 'withdraw', 'remove'].includes(d.action) && whole(d.revision, 0), 'Unknown plugin decision.');
  need(typeof d.once === 'string' && /^[A-Za-z0-9_-]{24}$/.test(d.once) && whole(d.issued, 1) && whole(d.expires, d.issued + 1) &&
    d.expires - d.issued <= LIFETIME, 'A plugin decision is good for at most 15 minutes.');
  validatePlugins([], [{ publisher: d.publisher, id: d.id, version: d.version, digest: d.digest }]);
  need(!RESERVED.includes(d.id), 'This plugin has its own installation path.');
  return Buffer.from(JSON.stringify({ format: FORMAT, ...Object.fromEntries(keys.map(key => [key, d[key]])) }));
}

/** Reads signed words back. Refuses any other spelling of the same decision. */
export function readDecision(text: string): Decision {
  need(typeof text === 'string' && text.length <= 4096, 'Unexpected plugin decision.');
  const { format, ...decision } = JSON.parse(text);
  need(format === FORMAT && decisionBytes(decision).toString() === text, 'Unexpected plugin decision.');
  return decision;
}

export function ownerKey(spki: string): KeyObject {
  const key = createPublicKey({ key: Buffer.from(spki, 'base64url'), format: 'der', type: 'spki' });
  need(key.asymmetricKeyType === 'ed25519' && key.export({ format: 'der', type: 'spki' }).toString('base64url') === spki,
    'Expected an Ed25519 owner key.');
  return key;
}

/** The decision in `text`, if this owner key signed exactly that. */
export function signedDecision(text: string, signature: string, spki: string): Decision {
  const bytes = Buffer.from(signature, 'base64url');
  need(bytes.length === 64 && bytes.toString('base64url') === signature && verify(null, Buffer.from(text), ownerKey(spki), bytes),
    'That isn’t the owner’s signature.');
  return readDecision(text);
}

/** Files as the link carries them. */
export const written = (files: Files) => [...files].map(([path, bytes]) => [path, Buffer.from(bytes).toString('base64')] as const);

/** One complete package that stands alone. Nothing in it is run or loaded. */
export function inspectOrdinary(files: Files) {
  const [pin] = validatePlugins([files]);
  need(pin, 'Expected a plugin package.');
  const data = JSON.parse(Buffer.from(files.get('plugin.json')!).toString());
  need(!RESERVED.includes(pin.id) && !Object.hasOwn(data, 'provides'), 'This plugin has its own installation path.');
  need(JSON.stringify(written(files)).length <= WRITTEN, 'This package is too large to install here. The limit is about 700,000 bytes.');
  const tables = Object.entries<any>(data.tables), operations = Object.entries<any>(data.operations);
  return { pin, brings: {
    // The publisher's own words. Show them as plain text.
    name: data.name as string, says: data.says as string,
    tables: tables.map(([name, table]) => ({ name, columns: Object.keys(table.columns), personal: table.personal as string[] })),
    operations: operations.map(([name, op]) => ({ name: `${pin.id}.${name}`, does: op.do as string, by: op.by as string })),
    rights: { ...data.rights } as Record<string, string>,
    services: ((data.uses ?? []) as { service: string }[]).map(use => use.service),
    site: Object.hasOwn(data, 'site'),
  } };
}

type History = { family: Family | null; versions: Map<string, { digest: string; withdrawn: boolean }> };
export const nothing = (): History => ({ family: null, versions: new Map() });

/** What one decision leads to. The database enforces the same rules. Reading replays them to check it. */
export function decide(before: History, d: Decision, instance: string): History {
  const { publisher, id, version, digest, action } = d, was = before.family;
  const pin = { publisher, id, version, digest }, known = before.versions.get(version);
  need(d.revision === (was?.revision ?? 0), 'The plugin changed after it was reviewed.');
  need(!was || (was.id === id && was.publisher === publisher), 'Another publisher has this ID here.');
  need(!known || known.digest === digest, 'This version was here with other bytes.');
  const versions = new Map(before.versions);
  let state: State = 'off';
  if (action === 'install' || action === 'update') {
    need(!known?.withdrawn, 'This version was withdrawn.');
    if (action === 'install') need(!was || was.state === 'removed', 'It is installed already.');
    else need(was && was.state !== 'removed' && newer(version, was.version), 'An update needs a newer version of an installed plugin.');
    versions.set(version, { digest, withdrawn: false });
  } else {
    need(was && was.version === version && was.digest === digest && (was.state === 'off' || (action === 'remove' && was.state === 'withdrawn')),
      'This version isn’t the installed one.');
    if (action === 'withdraw') versions.set(version, { digest, withdrawn: true });
    state = action === 'withdraw' ? 'withdrawn' : 'removed';
  }
  need(uuid.test(instance) && (!was || was.instance === instance), 'The plugin’s identity changed.');
  return { family: { ...pin, instance, revision: d.revision + 1, state }, versions };
}
