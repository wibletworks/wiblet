import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admin, one, PROJECT, record } from './structure-world.ts';

// Several hundred exhibitions with the statistics PostgreSQL gathers by itself a minute after an import: on every large table, and never on the
// site’s few fields. The number and the length of these names matter: with them the old way read every entry again for each field. Counts the rows that are read, not the time, so a busy computer changes nothing here.
const MANY = 300, FIELDS = [...PROJECT.fields.map(f => f.id), 'closes', 'room', 'artist'];

/** How many rows of the drafts’ tables this question reads for each exhibition. */
async function each(question: string): Promise<number> {
  const client = await admin.connect();
  try {
    await client.query('BEGIN');
    const { rows: [{ n }] } = await client.query(question); assert.equal(Number(n), MANY);
    return Number((await client.query("SELECT sum(seq_tup_read + coalesce(idx_tup_fetch, 0)) AS n FROM pg_stat_xact_user_tables WHERE schemaname = 'drafts'")).rows[0].n) / MANY;
  } finally { await client.query('ROLLBACK'); client.release(); }
}

test('there are several hundred exhibitions, and no statistics on their fields', async () => {
  await admin.query("INSERT INTO link_fields VALUES ('ninefold-yard', 'cover', 'asset'), ('ninefold-yard', 'artist', 'people')");
  await admin.query("INSERT INTO link_targets VALUES ('ninefold-yard', 'asset', 'kite', 'Kite', 'data:image/png;base64,AA=='), ('ninefold-yard', 'people', 'iris', 'Iris', NULL)");
  await admin.query("INSERT INTO link_grants VALUES ('ninefold-yard', 'asset', 'kite', 'jo'), ('ninefold-yard', 'people', 'iris', 'jo')");
  await record('ninefold-yard', { ...PROJECT, fields: [...PROJECT.fields, { id: 'closes', label: 'Closes', type: 'date' }, { id: 'room', label: 'Room', type: 'text' }, { id: 'artist', label: 'Artist', type: 'choice' }] });
  await admin.query(`DO $$ DECLARE called text; made text; BEGIN FOR i IN 1..${MANY} LOOP
    called := gen_random_uuid(); made := create_draft('ninefold-yard', called, '{${FIELDS}}');
    INSERT INTO draft_grants SELECT 'ninefold-yard', called, 'jo', a, f FROM unnest('{read,save}'::text[]) a, unnest('{${FIELDS}}'::text[]) f;
    PERFORM save_edit(made, 'jo', 'first', 0, '{"title": "Number", "opens": null, "cover": {"asset": "kite", "alt": "A kite."}, "summary": "Words", "artist": "iris"}');
  END LOOP; END $$`);
  await admin.query('ANALYZE drafts, edits, site_drafts, draft_fields, entry_collections, draft_grants');
  assert.equal(await one("SELECT count(*)::int FROM pg_stats WHERE schemaname = 'drafts' AND tablename = 'collection_fields'"), 0);
});

test('a draft is filled from its own entry and fields, whatever is known of the tables', async () => {
  const read = await each("SELECT count(fill(draft, '{}')) AS n FROM site_drafts WHERE site = 'ninefold-yard'");
  // PostgreSQL may read a table this small whole to find one row in it, and never more than once.
  assert.ok(read < 2.2 * MANY, `${read} rows for each`);
});

test('who may read a draft is found out without going through the others either', async () => {
  const read = await each("SELECT count(*) AS n FROM site_drafts WHERE site = 'ninefold-yard' AND cardinality(granted_fields(site, name, 'jo', 'read')) = 7");
  assert.ok(read < 2.2 * MANY, `${read} rows for each`);
});

test('when each last changed is found out in the newest edits alone', async () => {
  const read = await each("SELECT count(*) AS n FROM json_object_keys(last_changes('ninefold-yard', (SELECT id FROM collections WHERE site = 'ninefold-yard' AND owner = 'project'), 'jo'))");
  assert.ok(read < 3 * MANY, `${read} rows for each`);
});
