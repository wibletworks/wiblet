-- A site's structure: its collections, their fields and who may change them. Run after draft.sql and, in the local
-- server, activity.sql, as one transaction. Safe to repeat. Drafts are in the schema 'drafts'.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- Changes to one site's structure take turns here until their transactions end. Making an entry shares the turn.
CREATE OR REPLACE FUNCTION drafts.structure_turn(place text)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT hashtextextended(jsonb_build_array('structure', place)::text, 0);
$fn$;

-- An ID from a label, free on this site for collections, fields and kinds of link alike. If it is taken, a few
-- random letters follow. A number would tell someone how many others there are.
CREATE OR REPLACE FUNCTION drafts.fresh_id(place text, label text, otherwise text)
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  base text := left(trim(BOTH '-' FROM regexp_replace(lower(regexp_replace(normalize(label, NFKD), '[\u0300-\u036f]', '', 'g')), '[^a-z0-9]+', '-', 'g')), 50);
  picked text;
BEGIN
  IF base !~ '^[a-z]' THEN base := otherwise; END IF;
  picked := base;
  WHILE picked = 'asset' OR EXISTS (SELECT FROM drafts.collections c WHERE c.site = place AND c.id = picked)
    OR EXISTS (SELECT FROM drafts.collection_fields f WHERE f.site = place AND f.id = picked)
    OR EXISTS (SELECT FROM drafts.link_targets t WHERE t.site = place AND t.kind = picked)
    OR EXISTS (SELECT FROM drafts.link_fields l WHERE l.site = place AND (l.kind = picked OR l.field = picked)) LOOP
    picked := base || '-' || left(translate(gen_random_uuid()::text, '-', ''), 5);
  END LOOP;
  RETURN picked;
END;
$fn$;

-- Puts down the fields a site's project brought, as the first revision of its own collection, and puts the drafts
-- there are into it. Once: afterwards it changes nothing. It gives and takes no right. Fields are
-- {id, label, type, and help, display or notBefore}, in order. What each links to is in link_fields already.
CREATE OR REPLACE FUNCTION drafts.record_project(place text, given jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  made text;
BEGIN
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));
  IF EXISTS (SELECT FROM drafts.collections c WHERE c.site = place AND c.owner = 'project') THEN RETURN; END IF;
  made := drafts.fresh_id(place, given ->> 'label', 'entry');
  INSERT INTO drafts.collections (site, id, owner, name_field) VALUES (place, made, 'project', given ->> 'titleField');
  INSERT INTO drafts.collection_fields (site, id, collection, owner, type, target, shared)
    SELECT place, f ->> 'id', made, 'project', f ->> 'type', (SELECT l.kind FROM drafts.link_fields l WHERE l.site = place AND l.field = f ->> 'id'), true
    FROM jsonb_array_elements(given -> 'fields') f;
  INSERT INTO drafts.schema_revisions (site, collection, revision, definition)
    SELECT place, made, 1, jsonb_build_object('types', 'core@1', 'label', given ->> 'label', 'plural', coalesce(given ->> 'plural', (given ->> 'label') || 's'),
      'fields', (SELECT jsonb_agg(f.value - 'options' ORDER BY f.nth) FROM jsonb_array_elements(given -> 'fields') WITH ORDINALITY f(value, nth)));
  INSERT INTO drafts.entry_collections (site, name, collection)
    SELECT m.site, m.name, made FROM drafts.site_drafts m WHERE m.site = place;
END;
$fn$;
REVOKE ALL ON FUNCTION drafts.fresh_id, drafts.record_project FROM PUBLIC;
