import { sign, verify, type KeyObject } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { checkExport, type Export } from './export.ts';

// Offline preview. It proves to someone elsewhere that an exported site is the one that was approved for that place. It sends nothing, puts nothing
// online and decides nothing: who approves, which key is theirs and how the files travel is up to whoever calls this. A stage with its Bridge has a
// shipment of its own, in tools/deployment-export, and neither passes for the other.

export interface Shipment { format: 'wiblet.static-shipment.preview.1'; site: string; /** Where it may go, as `https://example.test`. */ destination: string; release: string; /** The SHA-256 of `export.json`, which names every file and the headers it needs. */ record: string }
/** The same words for everyone, so they say nothing about what was tried. */
export class Refused extends Error { constructor() { super('Shipment refused'); } }
function must(ok: unknown): asserts ok { if (!ok) throw new Refused(); }

const FILE = 'shipment.json', PREFIX = 'wiblet static shipment preview 1\n';
const message = (shipment: Shipment) => Buffer.from(PREFIX + canonical(shipment));
const isKey = (key: KeyObject, type: 'public' | 'private') => key.type === type && key.asymmetricKeyType === 'ed25519';

/** What someone approves, by its digest. The folder is read whole first. */
export async function planShipment(folder: string, { site, destination }: Pick<Shipment, 'site' | 'destination'>): Promise<{ shipment: Shipment; digest: string }> {
  must(/^[a-z0-9][a-z0-9-]{0,63}$/.test(site) && URL.canParse(destination) && new URL(destination).protocol === 'https:' && new URL(destination).origin === destination);
  const record = sha256(await fs.readFile(join(folder, 'export.json'))), { release } = await checkExport(folder, record), shipment: Shipment = { format: 'wiblet.static-shipment.preview.1', site, destination, release, record };
  return { shipment, digest: sha256(canonical(shipment)) };
}
/** Signs exactly what was approved, and only if the folder is still that. A folder is signed once. */
export async function signShipment(folder: string, its: Pick<Shipment, 'site' | 'destination'>, approved: string, key: KeyObject): Promise<void> {
  const { shipment, digest } = await planShipment(folder, its);
  must(digest === approved && isKey(key, 'private'));
  await fs.writeFile(join(folder, FILE), canonical({ shipment, signature: sign(null, message(shipment), key).toString('base64url') }), { flag: 'wx' });
}
/** Whether what arrived is what was approved for this place. The digest and the key have to come another way than the files, or they prove nothing. */
export async function checkShipment(folder: string, its: Pick<Shipment, 'site' | 'destination'>, approved: string, trusted: KeyObject): Promise<Export> {
  try {
    // Nothing beside it either, which nobody signed.
    const there = await fs.readdir(folder, { withFileTypes: true });
    must(there.length === 3 && there.every(e => e.name === 'site' ? e.isDirectory() : ['export.json', FILE].includes(e.name) && e.isFile()));
    const { shipment, digest } = await planShipment(folder, its), at = join(folder, FILE);
    must(isKey(trusted, 'public') && digest === approved && (await fs.stat(at)).size <= 4096);
    const text = await fs.readFile(at, 'utf8'), { signature } = JSON.parse(text) as { signature: string };
    must(typeof signature === 'string' && text === canonical({ shipment, signature }));
    const proof = Buffer.from(signature, 'base64url');
    must(proof.toString('base64url') === signature && verify(null, message(shipment), trusted, proof));
    // The files were read above, and this is the record they were held against.
    return await checkExport(folder, shipment.record);
  } catch { throw new Refused(); }
}
