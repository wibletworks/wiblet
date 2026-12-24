-- Adding pictures to a site, finding them again and correcting what is said about them. Run after members.sql,
-- structure.sql and the identity tables, as one transaction. Safe to repeat. The tables are in draft.sql, beside link_targets.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- Whether someone may add pictures and correct their words now: an owner, or whoever may make entries. Never an agent.
CREATE OR REPLACE FUNCTION drafts.may_add_pictures(place text, who text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who) AND (EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who)
    OR EXISTS (SELECT FROM drafts.draft_creators c WHERE c.site = place AND c.actor = who AND (c.expires_at IS NULL OR c.expires_at > clock_timestamp())));
$fn$;
-- The same, and holds the rows behind the answer, so taking that right away waits for us and we for it.
CREATE OR REPLACE FUNCTION drafts.hold_picture_right(place text, who text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  PERFORM 1 FROM drafts.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE;
  PERFORM 1 FROM drafts.draft_creators c WHERE c.site = place AND c.actor = who FOR SHARE;
  RETURN drafts.may_add_pictures(place, who); -- asked after any wait
END;
$fn$;

-- What is wrong with one line about a picture, or null.
CREATE OR REPLACE FUNCTION drafts.line_issue(line jsonb, most int, needed boolean)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN jsonb_typeof(line) IS DISTINCT FROM 'string' THEN 'This has to be text.' WHEN needed AND btrim(line #>> '{}') = '' THEN 'Give this a name.'
    WHEN length(line #>> '{}') > most THEN format('Use %s characters or fewer.', most)
    WHEN line #>> '{}' ~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]' OR line #>> '{}' <> btrim(line #>> '{}') THEN 'Use one line, with no space around it.' END;
$fn$;

-- Keeps a new picture under an ID made here, and shares it. The caller has read its type and size from the bytes. Gives
-- 'new ' or 'again ' and the ID, 'mismatch' if this person used the operation ID for another, 'invalid' or 'denied'. A
-- repeat needs today's rights too, as a repeated save does. Locks, in this order: the request's own turn, the site's turn, the
-- right to add, the new row and its grants. Whoever gives or takes a job holds the site's turn, so nobody gets half of one.
CREATE OR REPLACE FUNCTION drafts.add_picture(place text, who text, attempt text, named text, picture text, wide int, high int)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  file bytea;
  prior record;
  fresh text := gen_random_uuid();
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'add_picture requires READ COMMITTED';
  END IF;
  IF coalesce(attempt, '') = '' OR drafts.line_issue(to_jsonb(named), 200, true) IS NOT NULL OR wide IS NULL OR high IS NULL OR wide::bigint * high NOT BETWEEN 1 AND 50000000
     OR coalesce(left(picture, 30), '') !~ '^data:image/(png|jpeg|webp);base64,' THEN RETURN 'invalid'; END IF;
  file := decode(substr(picture, strpos(picture, ',') + 1), 'base64');
  IF octet_length(file) NOT BETWEEN 1 AND 1000000 THEN RETURN 'invalid'; END IF;

  -- The same request twice at once takes turns here until the first one's transaction ends.
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('picture', place, who, attempt)::text, 0));
  PERFORM pg_advisory_xact_lock_shared(drafts.structure_turn(place)); -- as making an entry does, because both copy who has access
  IF NOT drafts.hold_picture_right(place, who) THEN RETURN 'denied'; END IF;
  SELECT p.id, p.sha256, t.label INTO prior FROM drafts.pictures p JOIN drafts.link_targets t ON t.site = p.site AND t.kind = p.kind AND t.id = p.id
    WHERE p.site = place AND p.actor = who AND p.operation = attempt;
  IF FOUND THEN
    IF NOT drafts.may_link(place, 'asset', prior.id, who) THEN RETURN 'denied'; END IF;
    RETURN CASE WHEN prior.sha256 = encode(sha256(file), 'hex') AND prior.label = named THEN 'again ' || prior.id ELSE 'mismatch' END;
  END IF;
  INSERT INTO drafts.link_targets (site, kind, id, label, src) VALUES (place, 'asset', fresh, named, picture);
  INSERT INTO drafts.pictures (site, id, actor, operation, width, height, bytes, sha256) VALUES (place, fresh, who, attempt, wide, high, octet_length(file), encode(sha256(file), 'hex'));
  PERFORM drafts.share_target(place, 'asset', fresh);
  RETURN 'new ' || fresh;
END;
$fn$;

-- One picture, its bytes included, for someone who may use it. Null for any other, hidden or absent.
CREATE OR REPLACE FUNCTION drafts.read_picture(place text, who text, target text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('id', t.id, 'label', drafts.target_label(place, 'asset', t.id), 'src', t.src) FROM drafts.link_targets t
    WHERE t.site = place AND t.kind = 'asset' AND t.id = target AND drafts.may_link(place, 'asset', target, who);
$fn$;

-- Every picture this person may use, without its bytes, and where the drafts they can read use it now, in fields they can
-- read. It never says that there are others. A picture that came with the project has no size here, nor who added it.
CREATE OR REPLACE FUNCTION drafts.list_pictures(place text, who text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  WITH held AS MATERIALIZED (
    SELECT m.name, e.collection, l.field, drafts.linked('asset', d.body -> l.field) AS picture, coalesce(c.name_field, 'title') AS called,
      CASE jsonb_typeof(d.body -> coalesce(c.name_field, 'title')) WHEN 'string' THEN btrim(d.body ->> coalesce(c.name_field, 'title')) ELSE '' END AS title
    FROM (SELECT DISTINCT g.name FROM drafts.draft_grants g WHERE g.site = place AND g.actor = who AND g.action = 'read' AND g.name ~ '^[A-Za-z0-9_-]{1,100}$') n
      JOIN drafts.site_drafts m ON m.site = place AND m.name = n.name LEFT JOIN drafts.entry_collections e ON e.site = place AND e.name = n.name
      LEFT JOIN drafts.collections c ON c.site = place AND c.id = e.collection CROSS JOIN LATERAL drafts.read_draft(m.draft) d
      JOIN drafts.link_fields l ON l.site = place AND l.kind = 'asset' AND drafts.linked('asset', d.body -> l.field) IS NOT NULL
  ), used AS MATERIALIZED (
    SELECT h.picture, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', h.name, 'collection', h.collection, 'field', h.field,
        'title', CASE WHEN h.called = ANY (may.fields) THEN h.title ELSE '' END)) ORDER BY lower(CASE WHEN h.called = ANY (may.fields) THEN h.title ELSE '' END), h.name, h.field) AS places
    FROM (SELECT DISTINCT name FROM held) n CROSS JOIN LATERAL (SELECT drafts.granted_fields(place, n.name, who, 'read') AS fields OFFSET 0) may
      JOIN held h ON h.name = n.name AND h.field = ANY (may.fields) GROUP BY h.picture
  )
  SELECT jsonb_build_object('mayAdd', drafts.may_add_pictures(place, who), 'pictures', coalesce((
    SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', t.id, 'label', coalesce(w.label, t.label), 'revision', coalesce(w.revision, 0), 'credit', coalesce(w.credit, ''), 'alt', coalesce(w.alt, ''),
        'type', substring(left(t.src, 40) FROM '^data:(image/[a-z0-9.+-]+)'), 'width', p.width, 'height', p.height, 'bytes', p.bytes,
        'at', to_char(p.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'by', (SELECT u.name FROM identity."user" u WHERE u.id = p.actor),
        'uses', coalesce(u.places, '[]'))) ORDER BY lower(coalesce(w.label, t.label)), t.id)
    FROM drafts.link_targets t LEFT JOIN drafts.pictures p ON p.site = t.site AND p.id = t.id LEFT JOIN used u ON u.picture = t.id
      LEFT JOIN LATERAL (SELECT x.* FROM drafts.picture_words x WHERE x.site = place AND x.id = t.id ORDER BY x.revision DESC LIMIT 1) w ON true
    WHERE t.site = place AND t.kind = 'asset' AND drafts.may_link(place, 'asset', t.id, who)), '[]'));
$fn$;

-- Corrects the name, the credit and the suggested description together: {label, credit, alt}. `base` is the revision they
-- were read at. Gives {status, and revision or issues}. The same words again are 'saved' and add nothing.
CREATE OR REPLACE FUNCTION drafts.correct_picture(place text, who text, target text, base bigint, words jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  latest record;
  issues jsonb;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'correct_picture requires READ COMMITTED';
  END IF;
  IF NOT drafts.hold_picture_right(place, who) OR NOT drafts.may_link(place, 'asset', target, who) THEN RETURN '{"status": "denied"}'; END IF;
  IF base IS NULL OR jsonb_typeof(words) IS DISTINCT FROM 'object' OR words - '{label,credit,alt}'::text[] <> '{}' OR NOT words ?& '{label,credit,alt}' THEN RETURN '{"status": "invalid"}'; END IF;
  issues := jsonb_strip_nulls(jsonb_build_object('label', drafts.line_issue(words -> 'label', 200, true), 'credit', drafts.line_issue(words -> 'credit', 200, false), 'alt', drafts.line_issue(words -> 'alt', 500, false)));
  IF issues <> '{}' THEN RETURN jsonb_build_object('status', 'invalid', 'issues', issues); END IF;
  PERFORM 1 FROM drafts.link_targets t WHERE t.site = place AND t.kind = 'asset' AND t.id = target FOR NO KEY UPDATE; -- two corrections take turns
  IF NOT drafts.may_link(place, 'asset', target, who) THEN RETURN '{"status": "denied"}'; END IF;
  SELECT coalesce(w.revision, 0) AS revision, jsonb_build_object('label', coalesce(w.label, t.label), 'credit', coalesce(w.credit, ''), 'alt', coalesce(w.alt, '')) AS words INTO latest
    FROM drafts.link_targets t LEFT JOIN drafts.picture_words w ON w.site = t.site AND w.id = t.id WHERE t.site = place AND t.kind = 'asset' AND t.id = target ORDER BY w.revision DESC NULLS LAST LIMIT 1;
  IF latest.words <> words THEN
    IF latest.revision <> base THEN RETURN '{"status": "stale"}'; END IF;
    INSERT INTO drafts.picture_words (site, id, revision, label, credit, alt, actor) VALUES (place, target, base + 1, words ->> 'label', words ->> 'credit', words ->> 'alt', who);
    latest.revision := base + 1;
  END IF;
  RETURN jsonb_build_object('status', 'saved', 'revision', latest.revision);
END;
$fn$;

REVOKE ALL ON FUNCTION drafts.may_add_pictures, drafts.hold_picture_right, drafts.add_picture, drafts.read_picture, drafts.list_pictures, drafts.correct_picture FROM PUBLIC;
GRANT EXECUTE ON FUNCTION drafts.add_picture, drafts.read_picture, drafts.list_pictures, drafts.correct_picture TO wiblet_drafts;
