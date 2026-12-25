import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { adminPool, identityPool, type DatabaseSettings } from '../database.ts';
import { canonical, writeDelivery } from '../../../../internal/publishing/delivery.ts';
import { writeStage } from '../../../../internal/publishing/access.ts';
import { assemble, type Built, type Content } from './design.ts';
import { endVisits, hold, letterOf, within, type Right, type Terms } from './stages.ts';

const releaseSql = readFileSync(new URL('../../../../internal/publishing/release.sql', import.meta.url), 'utf8');
const bridgeSql = readFileSync(new URL('../bridge.sql', import.meta.url), 'utf8');
const secretsSql = readFileSync(new URL('../secrets.sql', import.meta.url), 'utf8');
const receiptSql = readFileSync(new URL('../../../../internal/publishing/receipts.sql', import.meta.url), 'utf8');

/** Run after `setUp`. Safe to repeat. No destination, people or content. */
export async function setUpPublishing(s: DatabaseSettings): Promise<void> {
  const admin = adminPool(s), identity = identityPool(s);
  try {
    await admin.query(releaseSql);
    await admin.query(receiptSql);
    await admin.query(bridgeSql);
    // Reviewers see who did what by name. The draft login still can't read accounts.
    await identity.query(`
      CREATE OR REPLACE FUNCTION identity.person_name(who text) RETURNS text
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$ SELECT name FROM identity."user" WHERE id = who $fn$;
      REVOKE ALL ON FUNCTION identity.person_name FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION identity.person_name TO wiblet_drafts`);
    // It adds to the record and can't rewrite it, set a policy or give anyone a right. UPDATE (id) is what locking a destination takes.
    await admin.query(`
      GRANT USAGE ON SCHEMA releases TO wiblet_drafts;
      GRANT SELECT ON ALL TABLES IN SCHEMA releases TO wiblet_drafts;
      GRANT INSERT ON releases.files, releases.large_files, releases.contents, releases.bundles, releases.candidates, releases.approvals, releases.pairs, releases.evidence, releases.operations, releases.activations, releases.previews TO wiblet_drafts;
      GRANT EXECUTE ON FUNCTION releases.owns TO wiblet_drafts;
      GRANT UPDATE (id) ON releases.destinations TO wiblet_drafts;
      GRANT UPDATE (until) ON releases.previews TO wiblet_drafts;
      GRANT UPDATE (check_state, check_at, check_pages) ON releases.activations TO wiblet_drafts;
      GRANT USAGE ON SCHEMA intake TO wiblet_drafts;
      GRANT SELECT, INSERT ON intake.receipts TO wiblet_drafts;
      GRANT USAGE ON SCHEMA bridges TO wiblet_drafts;
      GRANT SELECT, INSERT, UPDATE ON bridges.policies TO wiblet_drafts`);
    await admin.query(secretsSql);
  } finally { await Promise.all([admin.end(), identity.end()]); }
}

export interface Destination { id: string; label: string; url: string }

/**
 * Creates a destination that serves an empty site, so every release has something before it. Repeating it changes nothing. It is made whole or not
 * at all: with `terms`, never for a moment without them. Left out, it is a test site as it was before there were stages.
 */
export async function addDestination(s: DatabaseSettings, site: string, to: Destination, folder: string, design: Built, terms?: Terms): Promise<void> {
  const admin = adminPool(s);
  try {
    await within(admin, async c => {
      const { rowCount: fresh } = await c.query('INSERT INTO releases.destinations (site, id, label, url) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [site, to.id, to.label, to.url]);
      await hold(c, site, to.id);
      await c.query('INSERT INTO releases.policies (site, destination, version, independent) SELECT $1, $2, 1, true WHERE NOT EXISTS (SELECT FROM releases.policies WHERE site = $1 AND destination = $2)', [site, to.id]);
      if (fresh && terms) {
        await writeStage(folder, { id: to.id, ...terms });
        await c.query('INSERT INTO releases.terms (site, destination, version, body) VALUES ($1, $2, 1, $3)', [site, to.id, terms]);
      }
      const recorded = (await c.query('SELECT FROM releases.activations WHERE site = $1 AND destination = $2', [site, to.id])).rowCount;
      const delivery = writeDelivery(folder, undefined, letterOf(to.id)), live = await delivery.live();
      if (live && recorded) return;
      // One without the other is a lost folder or a lost database. Starting afresh would hide which.
      if (recorded) throw new Error(`${to.label} has a history in the database, but its delivery folder is empty. Put the folder back.`);
      if (live && live.generation > 0) throw new Error(`The delivery folder already serves ${live.releaseId}, which this database doesn’t know. Use another folder.`);
      const content: Content = { records: {}, links: {} }, empty = await assemble(design, content, async () => { throw new Error('an empty site has no pictures'); });
      for (const [hash, bytes] of empty.files) await c.query('INSERT INTO releases.files VALUES ($1, $2) ON CONFLICT DO NOTHING', [hash, bytes]);
      await c.query('INSERT INTO releases.contents VALUES ($1, $2) ON CONFLICT DO NOTHING', [empty.manifest.content, canonical(content)]);
      await c.query('INSERT INTO releases.bundles VALUES ($1, $2) ON CONFLICT DO NOTHING', [empty.digest, canonical(empty.manifest)]);
      const first = live ?? await delivery.activate(empty, { expected: -1, bundle: empty.digest, approved: null, operationId: 'setup', actor: 'setup', by: 'Setup', at: new Date().toISOString() }, async () => {});
      if (first.bundle !== empty.digest) throw new Error(`The delivery folder of ${to.label} was begun with another page design. Remove that folder, then repeat this.`);
      await c.query(`INSERT INTO releases.activations (site, destination, generation, release, bundle, operation, actor, name, at) VALUES ($1, $2, 0, $3, $4, $5, $6, $7, $8)`,
        [site, to.id, first.releaseId, first.bundle, first.operationId, first.actor, first.by, first.at]);
    });
  } finally { await admin.end(); }
}

/** Whether someone who worked on a change may approve it. A new version ends the approvals given under the old one. What the stage is set to stays. */
export async function setPolicy(s: DatabaseSettings, site: string, destination: string, independent: boolean): Promise<void> {
  const admin = adminPool(s);
  try { await within(admin, c => putPolicy(c, site, destination, independent)); } finally { await admin.end(); }
}
const putPolicy = (c: PoolClient, site: string, destination: string, independent: boolean) => c.query(`INSERT INTO releases.policies (site, destination, version, independent)
  SELECT site, destination, version + 1, $3 FROM (SELECT * FROM releases.policies WHERE site = $1 AND destination = $2 ORDER BY version DESC LIMIT 1) now WHERE independent <> $3`, [site, destination, independent]);

/**
 * Without a reviewer the site’s owner prepares, approves and publishes alone. With one, the owner prepares and the reviewer does the rest.
 * Everyone else’s rights at this destination end, and every approval that rested on one. What an owner gave someone under People
 * isn’t this command’s to end: they get what their job has here, also when the destination is newer than they are.
 * `folder` is where a private stage keeps who may look. `independent` without a reviewer leaves approving to the people with jobs.
 */
export async function takeParts(s: DatabaseSettings, site: string, destination: string, owner: string, fields: string[], reviewer?: string, folder?: string, independent = !!reviewer): Promise<void> {
  const admin = adminPool(s);
  try {
    await within(admin, async c => {
      await c.query('SELECT pg_advisory_xact_lock_shared(drafts.structure_turn($1))', [site]); // Nobody joins or leaves meanwhile.
      await hold(c, site, destination);
      await putPolicy(c, site, destination, independent);
      // Only what the new arrangement doesn’t have: a right that ends takes its approvals with it, so repeating this must not.
      const them = [owner, reviewer ?? owner], { rowCount: ended } = await c.query(`DELETE FROM releases.grants WHERE site = $1 AND destination = $2 AND NOT (action = 'prepare' AND actor = $3 OR action <> 'prepare' AND actor = $4)
        AND actor NOT IN (SELECT t.actor FROM drafts.team($1) t WHERE t.actor <> $3)`, [site, destination, ...them]);
      const { rows: team } = await c.query('SELECT releases.give_acts($1, t.actor, t.jobs, $2) AS ended FROM drafts.team($1) t WHERE t.actor <> ALL ($3::text[])', [site, destination, them]);
      if (folder && (ended || team.some(t => t.ended))) await endVisits(c, site, destination, folder);
      await give(c, site, destination, owner, reviewer ? ['prepare'] : ['prepare', 'approve', 'publish']);
      if (!reviewer) return void await c.query('INSERT INTO drafts.site_owners VALUES ($1, $2) ON CONFLICT DO NOTHING', [site, owner]);
      await give(c, site, destination, reviewer, ['approve', 'publish']);
      await letRead(c, site, reviewer, fields);
    });
  } finally { await admin.end(); }
}

/** A reviewer has to see everything in a copy. Someone without a job under People gets no new ones by themselves, so repeat this after adding an exhibition. */
export async function letRead(c: Pick<PoolClient, 'query'>, site: string, reviewer: string, fields: string[]): Promise<void> {
  // Each entry has its own collection’s fields. What an owner keeps to the owners, a field or a collection, stays theirs. `fields` is for a site with no collections.
  await c.query(`INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT m.site, m.name, $2, 'read', f.id FROM drafts.site_drafts m
    LEFT JOIN drafts.entry_collections e ON e.site = m.site AND e.name = m.name LEFT JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection
    CROSS JOIN LATERAL (SELECT x.id FROM drafts.collection_fields x WHERE x.site = c.site AND x.collection = c.id AND x.shared AND c.seen_by IS DISTINCT FROM 'owners' UNION ALL SELECT unnest($3::text[]) WHERE c.id IS NULL) f
    WHERE m.site = $1 ON CONFLICT DO NOTHING`, [site, reviewer, fields]);
  await c.query('INSERT INTO drafts.link_grants (site, kind, id, actor) SELECT site, kind, id, $2 FROM drafts.link_targets WHERE site = $1 ON CONFLICT DO NOTHING', [site, reviewer]);
}

/** Gives a person these release rights for good, on top of any they have. */
export async function allowReleasing(s: DatabaseSettings, site: string, destination: string, actor: string, actions: Right[]): Promise<void> {
  const admin = adminPool(s);
  try { await give(admin, site, destination, actor, actions); } finally { await admin.end(); }
}
const give = (c: Pick<PoolClient, 'query'>, site: string, destination: string, actor: string, actions: Right[]) => c.query(`INSERT INTO releases.grants (site, destination, actor, action) SELECT $1, $2, $3, unnest($4::text[])
  ON CONFLICT (site, destination, actor, action) DO UPDATE SET expires_at = NULL`, [site, destination, actor, actions]);
