-- Discussions on the fields of a draft. The table itself is threadTable() in field-threads.ts, which setUpThreads runs first.
-- Run by the migration owner after draft.sql, structure.sql and the identity tables, in one transaction. Safe to repeat.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

CREATE INDEX IF NOT EXISTS field_threads_of_a_draft ON drafts.field_thread_events (place) WHERE version = 1;

-- The fields of one entry that this actor can read now and that are in use, each with what makes it the field it is. An ID
-- names one field of a site for good, so this changes only for another field. Null where there is nothing for this actor.
CREATE OR REPLACE FUNCTION drafts.thread_fields(place text, label text, who text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_object_agg(f.id, jsonb_build_array(f.site, f.collection, f.id, f.owner, f.type, coalesce(f.target, '')))
  FROM drafts.entry_collections e JOIN drafts.collection_fields f ON f.site = e.site AND f.collection = e.collection
  WHERE e.site = place AND e.name = label AND NOT drafts.is_away(place, e.collection)
    AND f.id = ANY (drafts.granted_fields(place, label, who, 'read')) AND f.id <> ALL (coalesce(drafts.away_fields(place, e.collection), '{}'));
$fn$;

-- Who can be given a discussion on this field: people with an account who can read it now, never an agent. Only someone who
-- can read it too is told. With its owner's rights, because the server's login can't read names.
CREATE OR REPLACE FUNCTION drafts.thread_people(place text, label text, what text, who text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) ORDER BY lower(u.name), u.id), '[]')
  FROM (SELECT DISTINCT g.actor FROM drafts.draft_grants g WHERE g.site = place AND g.name = label AND g.action = 'read' AND g.field = what) g
    JOIN identity."user" u ON u.id = g.actor
  WHERE drafts.thread_fields(place, label, who) ? what AND drafts.thread_fields(place, label, u.id) ? what
    AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = u.id);
$fn$;
-- What the writers in one discussion are called, for someone who can read its field. An agent has the name it was let in under.
CREATE OR REPLACE FUNCTION drafts.thread_names(place text, label text, what text, who text, named text[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(jsonb_object_agg(n.id, n.name) FILTER (WHERE n.name IS NOT NULL), '{}')
  FROM (SELECT i.id, coalesce((SELECT d.client FROM drafts.delegations d WHERE d.actor = i.id AND d.site = place), (SELECT u.name FROM identity."user" u WHERE u.id = i.id)) AS name FROM unnest(named) i(id)) n
  WHERE drafts.thread_fields(place, label, who) ? what;
$fn$;

REVOKE ALL ON FUNCTION drafts.thread_fields, drafts.thread_people, drafts.thread_names FROM PUBLIC;
GRANT EXECUTE ON FUNCTION drafts.thread_fields, drafts.thread_people, drafts.thread_names TO wiblet_drafts;
REVOKE ALL ON drafts.field_thread_events FROM PUBLIC;
GRANT SELECT, INSERT ON drafts.field_thread_events TO wiblet_drafts;
