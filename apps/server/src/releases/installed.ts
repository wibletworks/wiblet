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
 * What a running server needs to publish, or undefined until there is a destination. The site can be imported or updated and
 * the command above run while it is up, so it looks each time which version is there. It has only the server’s own login.
 */
export function installedPublishing(folders: Folders, reach?: string): (pool: Pool) => Promise<Publishing | undefined> {
  let ready: { digest: string; made: Promise<Publishing> } | undefined;
  return async pool => {
    const { rows: [now] } = await pool.query(`SELECT site ->> 'digest' AS digest, site ->> 'id' AS id FROM (SELECT installation.version() AS site) i
      WHERE EXISTS (SELECT FROM releases.activations a WHERE a.site = i.site ->> 'id' AND a.destination = $1)`, [DESTINATION]);
    if (!now) return undefined;
    if (ready?.digest === now.digest) return ready!.made;
    const made = (async (): Promise<Publishing> => {
      const { rows: [{ schema, template }] } = await pool.query('SELECT installation.imported_schema($1) AS schema, installation.template($1) AS template', [now.digest]);
      const site: Imported = { ...now, schema: JSON.parse(schema) }; // This login gets every value as text.
      return { destination: DESTINATION, delivery: writeDelivery(join(folders.delivery, DESTINATION)), builds: folders.builds, schema: site.schema, design: await design(site, template, folders.builds), ...(reach ? { reach } : {}) };
    })(), mine = ready = { digest: now.digest, made };
    made.catch(() => { if (ready === mine) ready = undefined; });
    return made;
  };
}
