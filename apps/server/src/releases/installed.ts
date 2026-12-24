import { join } from 'node:path';
import type { Pool } from 'pg';
import type { RecordSchema } from '../../../admin/src/contracts.ts';
import { writeDelivery } from '../../../../internal/publishing/delivery.ts';
import { adminPool, type DatabaseSettings } from '../database.ts';
import { Stop } from '../installation.ts';
import { templateDesign, type Built } from './design.ts';
import type { Publishing } from './gateway.ts';
import { addDestination, takeParts } from './setup.ts';

/** The one destination of an installation: a site on this computer that only reads what was published. */
export const DESTINATION = 'test';
export interface Folders {
  /** What the test site reads. Nothing private goes in it. */
  delivery: string;
  /** The site’s template, built for publishing. */
  builds: string;
}
interface Imported { id: string; digest: string; schema: RecordSchema }

const design = ({ id, schema }: Imported, template: string, builds: string): Promise<Built> => templateDesign(id, schema, template, builds);

/** `wiblet publishing`. Creates the test site, serving nothing yet, and says who does what there. Repeating it switches between the two. Gives the site’s fields, and what it calls its entries. */
export async function openPublishing(s: DatabaseSettings, folders: Folders, url: string, mode: 'solo' | 'team', colleague: (site: string) => Promise<string>): Promise<RecordSchema> {
  const admin = adminPool(s);
  try {
    const [here] = (await admin.query('SELECT s.id, s.digest, s.schema, s.template, i.owner FROM installation.sites s, installation.installation i')).rows as (Imported & { template: string; owner: string })[];
    if (!here) throw new Stop('There is no site yet, so there is nothing to publish. Import one first. Nothing was changed.');
    const kit = mode === 'team' ? await colleague(here.id) : undefined;
    await addDestination(s, here.id, { id: DESTINATION, label: 'Test site', url }, join(folders.delivery, DESTINATION), await design(here, here.template, folders.builds));
    await takeParts(s, here.id, DESTINATION, here.owner, here.schema.fields.map(f => f.id), kit);
    return here.schema;
  } finally { await admin.end(); }
}

/**
 * What a running server needs to publish, or undefined until there is a destination. The site can be imported and the
 * command above run while it is up, so it asks until it finds one. It has only the server’s own login.
 */
export function installedPublishing(folders: Folders, reach?: string): (pool: Pool) => Promise<Publishing | undefined> {
  let ready: Promise<Publishing> | undefined;
  return async pool => {
    if (ready) return ready;
    const { rows: [now] } = await pool.query(`SELECT site || jsonb_build_object('schema', installation.imported_schema(site ->> 'digest')) AS site, installation.template(site ->> 'digest') AS template FROM (SELECT installation.inventory('') -> 'site' AS site) i
      WHERE EXISTS (SELECT FROM releases.activations a WHERE a.site = i.site ->> 'id' AND a.destination = $1)`, [DESTINATION]);
    if (!now) return undefined;
    const site: Imported = JSON.parse(now.site); // This login gets every value as text.
    ready ??= design(site, now.template, folders.builds).then(built => ({
      destination: DESTINATION, delivery: writeDelivery(join(folders.delivery, DESTINATION)), builds: folders.builds, schema: site.schema, design: built, ...(reach ? { reach } : {}),
    }));
    ready.catch(() => { ready = undefined; });
    return ready;
  };
}
