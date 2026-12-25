-- Adding documents to a site, finding them again and taking out what nothing uses. Run after pictures.sql, as one transaction.
-- Safe to repeat. The tables are in draft.sql, beside link_targets. Whoever may add pictures may add documents.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- Whether this person has a document in their library: they may use it, and nobody deleted it.
CREATE OR REPLACE FUNCTION drafts.may_document(place text, target text, who text)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT drafts.may_link(place, '_file', target, who) AND NOT drafts.link_ended(place, '_file', target);
$fn$;

-- How many bytes all documents of this installation take, each file once. One that was taken out counts for as long as a release has it.
CREATE OR REPLACE FUNCTION drafts.document_bytes()
RETURNS bigint LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  RETURN (SELECT coalesce(sum(f.bytes), 0) FROM (SELECT d.sha256, max(d.bytes) AS bytes FROM drafts.documents d GROUP BY d.sha256) f WHERE f.sha256 = ANY (drafts.kept_files(ARRAY(SELECT DISTINCT d.sha256 FROM drafts.documents d))));
END;
$fn$;
-- Which of these files have to stay: a document that is in a library, or was until a day ago, or a release. A copy that waits for approval,
-- and one that can come back, are among the releases. The day is for a copy that was being made while the document was taken out.
CREATE OR REPLACE FUNCTION drafts.kept_files(hashes text[])
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  kept text[] := ARRAY(SELECT DISTINCT d.sha256 FROM drafts.documents d WHERE d.sha256 = ANY (hashes)
    AND NOT EXISTS (SELECT FROM drafts.document_ends x WHERE x.site = d.site AND x.id = d.id AND x.at < clock_timestamp() - interval '1 day'));
BEGIN
  -- Publishing is set up later than this, and not everywhere.
  IF to_regclass('releases.large_files') IS NOT NULL THEN kept := kept || ARRAY(SELECT f.hash FROM releases.large_files f WHERE f.hash = ANY (hashes) AND f.hash <> ALL (kept)); END IF;
  RETURN kept;
END;
$fn$;

-- Whether this person may add one at all, asked before anything is sent.
CREATE OR REPLACE FUNCTION drafts.may_add_document(place text, who text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$ SELECT drafts.may_add_pictures(place, who); $fn$;

-- Keeps what is known of a document whose file is in its place already, and shares it, as add_picture does and with the same locks.
-- Gives 'new ' or 'again ' and the ID, 'mismatch', 'full' if all documents would take more than `most`, 'invalid' or 'denied'.
CREATE OR REPLACE FUNCTION drafts.add_document(place text, who text, attempt text, named text, ending text, size bigint, hash text, most bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  prior record;
  fresh text := gen_random_uuid();
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'add_document requires READ COMMITTED';
  END IF;
  IF coalesce(attempt, '') = '' OR drafts.line_issue(to_jsonb(named), 200, true) IS NOT NULL OR coalesce(size, 0) < 1 OR coalesce(ending, '') !~ '^[a-z]{3,4}$' OR coalesce(hash, '') !~ '^[0-9a-f]{64}$' THEN RETURN 'invalid'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('document', place, who, attempt)::text, 0));
  PERFORM pg_advisory_xact_lock_shared(drafts.structure_turn(place));
  IF NOT drafts.hold_picture_right(place, who) THEN RETURN 'denied'; END IF;
  SELECT d.id, d.sha256, t.label INTO prior FROM drafts.documents d JOIN drafts.link_targets t ON t.site = d.site AND t.kind = d.kind AND t.id = d.id
    WHERE d.site = place AND d.actor = who AND d.operation = attempt;
  IF FOUND THEN
    IF NOT drafts.may_document(place, prior.id, who) THEN RETURN 'denied'; END IF;
    RETURN CASE WHEN prior.sha256 = hash AND prior.label = named THEN 'again ' || prior.id ELSE 'mismatch' END;
  END IF;
  -- One at a time from here, or two could each find room for one.
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet documents', 0));
  IF NOT EXISTS (SELECT FROM unnest(drafts.kept_files(ARRAY[hash]))) AND drafts.document_bytes() + size > most THEN RETURN 'full'; END IF;
  INSERT INTO drafts.link_targets (site, kind, id, label) VALUES (place, '_file', fresh, named);
  INSERT INTO drafts.documents (site, id, actor, operation, type, bytes, sha256) VALUES (place, fresh, who, attempt, ending, size, hash);
  PERFORM drafts.share_target(place, '_file', fresh);
  RETURN 'new ' || fresh;
END;
$fn$;

-- Where the drafts of a site use a document now, also in a field or a collection that was put away: it can come back.
CREATE OR REPLACE FUNCTION drafts.document_uses(place text, target text)
RETURNS TABLE (name text, collection text, field text, away boolean) LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT m.name, e.collection, l.field, coalesce(l.field = ANY (drafts.away_fields(place, e.collection)), false)
  FROM drafts.link_fields l CROSS JOIN drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d LEFT JOIN drafts.entry_collections e ON e.site = place AND e.name = m.name
  WHERE l.site = place AND l.kind = '_file' AND m.site = place AND drafts.linked('_file', d.body -> l.field) = target ORDER BY 1, 3;
$fn$;
-- Those of them that this person may know of, with a title where they may read one, and whether there are more.
CREATE OR REPLACE FUNCTION drafts.document_places(place text, target text, who text)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('uses', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', u.name, 'collection', u.collection, 'field', u.field, 'away', CASE WHEN u.away THEN true END, 'title', CASE WHEN u.named THEN coalesce(drafts.whole_part(place, u.collection), drafts.entry_name(place, u.name), '') ELSE '' END))) FILTER (WHERE u.seen), '[]'),
      'more', coalesce(bool_or(NOT u.seen), false))
  FROM (SELECT x.*, x.field = ANY (may.fields) AS seen, coalesce(c.name_field, 'title') = ANY (may.fields) AS named FROM drafts.document_uses(place, target) x LEFT JOIN drafts.collections c ON c.site = place AND c.id = x.collection
    CROSS JOIN LATERAL (SELECT drafts.granted_fields(place, x.name, who, 'read') AS fields OFFSET 0) may) u;
$fn$;

-- Whether this person may take it out: an owner, or whoever added it and may still add some.
CREATE OR REPLACE FUNCTION drafts.may_remove_document(place text, target text, who text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT drafts.may_add_pictures(place, who) AND drafts.may_document(place, target, who) AND (EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who) OR EXISTS (SELECT FROM drafts.documents d WHERE d.site = place AND d.id = target AND d.actor = who));
$fn$;

-- Every document this person may use, and where the drafts they can read use it. Whoever may take one out
-- is told that it is `used` also when that is somewhere they can't see. Nobody else hears of that.
CREATE OR REPLACE FUNCTION drafts.list_documents(place text, who text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  RETURN (WITH mine AS MATERIALIZED (SELECT d.* FROM drafts.documents d WHERE d.site = place AND drafts.may_document(place, d.id, who)),
    held AS MATERIALIZED (SELECT m.name, e.collection, l.field, drafts.linked('_file', d.body -> l.field) AS file, coalesce(c.name_field, 'title') AS called, coalesce(l.field = ANY (drafts.away_fields(place, e.collection)), false) AS away
      FROM drafts.link_fields l CROSS JOIN drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d LEFT JOIN drafts.entry_collections e ON e.site = place AND e.name = m.name LEFT JOIN drafts.collections c ON c.site = place AND c.id = e.collection
      WHERE l.site = place AND l.kind = '_file' AND m.site = place AND EXISTS (SELECT FROM mine) AND drafts.linked('_file', d.body -> l.field) IS NOT NULL),
    seen AS MATERIALIZED (SELECT h.*, h.field = ANY (may.fields) AS may, CASE WHEN h.called = ANY (may.fields) THEN coalesce(drafts.whole_part(place, h.collection), drafts.entry_name(place, h.name), '') ELSE '' END AS title
      FROM (SELECT DISTINCT name FROM held) n CROSS JOIN LATERAL (SELECT drafts.granted_fields(place, n.name, who, 'read') AS fields OFFSET 0) may JOIN held h ON h.name = n.name),
    used AS (SELECT s.file, coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', s.name, 'collection', s.collection, 'field', s.field, 'title', s.title, 'away', CASE WHEN s.away THEN true END)) ORDER BY lower(s.title), s.name, s.field) FILTER (WHERE s.may), '[]') AS places FROM seen s GROUP BY s.file)
    SELECT jsonb_build_object('mayAdd', drafts.may_add_pictures(place, who), 'documents', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'label', drafts.target_label(place, '_file', m.id),
        'revision', (SELECT coalesce(max(n.revision), 0) FROM drafts.document_names n WHERE n.site = place AND n.id = m.id), 'type', m.type, 'bytes', m.bytes,
        'at', to_char(m.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'by', (SELECT u.name FROM identity."user" u WHERE u.id = m.actor),
        'mayRemove', may.remove, 'used', CASE WHEN may.remove THEN u.file IS NOT NULL END, 'uses', coalesce(u.places, '[]'))) ORDER BY lower(drafts.target_label(place, '_file', m.id)), m.id), '[]'))
    FROM mine m LEFT JOIN used u ON u.file = m.id CROSS JOIN LATERAL (SELECT drafts.may_remove_document(place, m.id, who) AS remove OFFSET 0) may);
END;
$fn$;

-- Where its bytes are and what to call a download, or null if there is none that this person may see.
CREATE OR REPLACE FUNCTION drafts.find_document(place text, target text, who text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('label', drafts.target_label(place, '_file', d.id), 'type', d.type, 'bytes', d.bytes, 'sha256', d.sha256) FROM drafts.documents d WHERE d.site = place AND d.id = target AND drafts.may_document(place, target, who);
$fn$;

-- Corrects its name. `base` is the revision it was read at. Gives {status, and revision or issues}, as correct_picture does.
CREATE OR REPLACE FUNCTION drafts.name_document(place text, who text, target text, base bigint, named text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  latest bigint;
  issue text := drafts.line_issue(to_jsonb(named), 200, true);
BEGIN
  IF NOT drafts.hold_picture_right(place, who) OR NOT drafts.may_document(place, target, who) THEN RETURN '{"status": "denied"}'; END IF;
  IF base IS NULL THEN RETURN '{"status": "invalid"}'; END IF;
  IF issue IS NOT NULL THEN RETURN jsonb_build_object('status', 'invalid', 'issues', jsonb_build_object('label', issue)); END IF;
  PERFORM 1 FROM drafts.link_targets t WHERE t.site = place AND t.kind = '_file' AND t.id = target FOR NO KEY UPDATE;
  IF NOT drafts.may_document(place, target, who) THEN RETURN '{"status": "denied"}'; END IF;
  latest := (SELECT coalesce(max(n.revision), 0) FROM drafts.document_names n WHERE n.site = place AND n.id = target);
  IF drafts.target_label(place, '_file', target) <> named THEN
    IF latest <> base THEN RETURN '{"status": "stale"}'; END IF;
    INSERT INTO drafts.document_names (site, id, revision, label, actor) VALUES (place, target, base + 1, named, who);
    latest := base + 1;
  END IF;
  RETURN jsonb_build_object('status', 'saved', 'revision', latest);
END;
$fn$;

-- Takes one out of the library for good. Gives {status}: 'removed', 'denied', or 'used' with where. Pages that visitors see keep it, and so does
-- every release that can come back. Whoever puts it in a draft at the same moment holds a grant for it, so one waits for the other: either it is
-- used and stays, or it is gone and that save is refused.
CREATE OR REPLACE FUNCTION drafts.remove_document(place text, who text, target text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'remove_document requires READ COMMITTED';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(drafts.structure_turn(place)); -- nobody gets a grant for it meanwhile
  IF NOT drafts.hold_picture_right(place, who) THEN RETURN '{"status": "denied"}'; END IF;
  PERFORM 1 FROM drafts.link_grants g WHERE g.site = place AND g.kind = '_file' AND g.id = target ORDER BY g.actor FOR UPDATE;
  IF EXISTS (SELECT FROM drafts.document_ends x WHERE x.site = place AND x.id = target AND x.actor = who) THEN RETURN '{"status": "removed"}'; END IF; -- asked again
  IF NOT drafts.may_remove_document(place, target, who) THEN RETURN '{"status": "denied"}'; END IF;
  IF EXISTS (SELECT FROM drafts.document_uses(place, target)) THEN RETURN jsonb_build_object('status', 'used') || drafts.document_places(place, target, who); END IF;
  INSERT INTO drafts.document_ends (site, id, actor) VALUES (place, target, who);
  RETURN '{"status": "removed"}';
END;
$fn$;

REVOKE ALL ON FUNCTION drafts.document_bytes, drafts.kept_files, drafts.may_add_document, drafts.add_document, drafts.document_uses, drafts.document_places, drafts.may_remove_document, drafts.list_documents, drafts.find_document, drafts.name_document, drafts.remove_document FROM PUBLIC;
GRANT EXECUTE ON FUNCTION drafts.kept_files, drafts.may_add_document, drafts.add_document, drafts.list_documents, drafts.find_document, drafts.name_document, drafts.remove_document TO wiblet_drafts;
