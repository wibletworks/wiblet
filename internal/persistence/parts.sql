-- A site's own pages, menus, details and design settings, as its project declares them. Run after structure.sql, as one
-- transaction. Safe to repeat. Each is an entry like any other: drafts, access, history and releases are the same.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- What each part is called, who keeps its entries and which field names one, and the fields that are Wiblet's own. An ID with
-- an underscore is never made from a label, so an owner's collection or field can't have one of these.
CREATE OR REPLACE FUNCTION drafts.part_kinds(given jsonb)
RETURNS TABLE (part text, collection text, label text, plural text, kept_by text, fields jsonb, templates jsonb) LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT k.part, 'site_' || k.part, k.label, k.plural, k.kept_by, k.own || coalesce((SELECT jsonb_agg(f.value - 'options' ORDER BY f.nth) FROM jsonb_array_elements(given #> ARRAY[k.part, 'fields']) WITH ORDINALITY f(value, nth)), '[]'),
    CASE k.part WHEN 'pages' THEN given #> '{pages,templates}' END
  FROM (VALUES
    (1, 'pages', 'Page', 'Pages', 'creators', jsonb_build_array(
      jsonb_build_object('id', 'page_template', 'label', 'Template', 'type', 'option', 'of', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('value', t.value -> 'id', 'label', t.value -> 'label', 'help', t.value -> 'help')) ORDER BY t.nth), '[]')
        FROM jsonb_array_elements(given #> '{pages,templates}') WITH ORDINALITY t(value, nth))),
      '{"id": "page_title", "label": "Title", "type": "text", "display": "title"}'::jsonb,
      '{"id": "page_path", "label": "Address", "type": "address", "help": "Where the page is on the site. Without one it is off the site."}'::jsonb)),
    (2, 'menus', 'Menu', 'Menus', 'creators', '[{"id": "menu_name", "label": "Name", "type": "text", "display": "title"}, {"id": "menu_items", "label": "Items", "type": "menu"}]'::jsonb),
    (3, 'details', 'Site details', 'Site details', 'owners', '[]'::jsonb),
    (4, 'design', 'Design', 'Design', 'owners', '[]'::jsonb)) k(nth, part, label, plural, kept_by, own)
  WHERE given ? k.part AND (k.part <> 'menus' OR jsonb_array_length(given -> 'menus') > 0) ORDER BY k.nth;
$fn$;

-- The entries the project starts with, by name, each with its collection and what its first edit holds.
CREATE OR REPLACE FUNCTION drafts.part_starts(given jsonb)
RETURNS TABLE (label text, collection text, body jsonb) LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT s.value ->> 'id', 'site_pages', (s.value -> 'values') || jsonb_build_object('page_title', s.value -> 'title', 'page_path', s.value -> 'path', 'page_template', s.value -> 'template') FROM jsonb_array_elements(given #> '{pages,start}') WITH ORDINALITY s(value, nth)
  UNION ALL SELECT 'menu_' || (s.value ->> 'id'), 'site_menus', jsonb_build_object('menu_name', s.value -> 'label', 'menu_items', s.value -> 'start') FROM jsonb_array_elements(given -> 'menus') WITH ORDINALITY s(value, nth)
  UNION ALL SELECT 'site_details', 'site_details', given #> '{details,start}' WHERE given ? 'details'
  UNION ALL SELECT 'site_design', 'site_design', given #> '{design,start}' WHERE given ? 'design';
$fn$;

-- Puts a project's parts on a site, or a newer version of them in place of the one before. `given` is `parts` in the project's
-- schema and `links` is {field: kind} for its pictures and choices. For an import or an update: `who` is the owner whose
-- edits the start values are, so call it after they own the site and may use its pictures. Repeating it changes nothing.
--   What is missing is made: a collection, a field, or an entry with what the project starts it with.
--   A field that is new gets its start value, as one more edit, in the details, the design and each page that the project starts and
--   that is here already. So does one that such a page shows from now on and never held anything in: the page may have had those words
--   in its code until now. Nothing else that is there changes. The command says it before, so begins() in update-parts.ts is the same.
--   A field that the project no longer has is retired, as update_project says. No collection and no entry is ever taken away.
-- It refuses, by stopping, whatever would change what a stored value means. The command says why before it comes to that.
CREATE OR REPLACE FUNCTION drafts.put_parts(place text, who text, given jsonb, links jsonb DEFAULT '{}')
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  kind record;
  f record;
  has record;
  about record;
  entry record;
  now_ record;
  fresh jsonb;
  added text[];
  said text;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'put_parts requires READ COMMITTED';
  END IF;
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));
  FOR kind IN SELECT * FROM drafts.part_kinds(given) LOOP
    SELECT NULL::bigint AS revision, NULL::jsonb AS definition INTO about; added := '{}';
    IF NOT EXISTS (SELECT FROM drafts.site_parts p WHERE p.site = place AND p.part = kind.part) THEN
      INSERT INTO drafts.collections (site, id, owner, name_field, seen_by, kept_by)
        VALUES (place, kind.collection, 'site', coalesce((SELECT o.value ->> 'id' FROM jsonb_array_elements(kind.fields) o WHERE o.value ->> 'display' = 'title' LIMIT 1), kind.fields #>> '{0,id}'), 'everyone', kind.kept_by);
      INSERT INTO drafts.site_parts (site, part, collection) VALUES (place, kind.part, kind.collection);
    ELSE
      PERFORM drafts.hold_entries(place, kind.collection);
      SELECT n.revision, n.definition INTO STRICT about FROM drafts.newest(place, kind.collection) n;
    END IF;
    FOR f IN SELECT x.value ->> 'id' AS id, x.value ->> 'type' AS type, links ->> (x.value ->> 'id') AS target FROM jsonb_array_elements(kind.fields) WITH ORDINALITY x(value, nth) ORDER BY x.nth LOOP
      SELECT c.collection, c.type, c.target INTO has FROM drafts.collection_fields c WHERE c.site = place AND c.id = f.id;
      IF FOUND THEN
        IF has.collection <> kind.collection OR has.target IS DISTINCT FROM f.target
           OR has.type <> f.type AND NOT (has.type IN ('text', 'long-text') AND f.type IN ('text', 'long-text')) THEN RAISE EXCEPTION 'the field % cannot become another', f.id; END IF;
        CONTINUE;
      END IF;
      INSERT INTO drafts.collection_fields (site, id, collection, owner, type, target, shared) VALUES (place, f.id, kind.collection, 'project', f.type, f.target, true);
      IF f.target IS NOT NULL AND NOT EXISTS (SELECT FROM drafts.link_fields l WHERE l.site = place AND l.field = f.id AND l.kind = f.target) THEN INSERT INTO drafts.link_fields (site, field, kind) VALUES (place, f.id, f.target); END IF;
      IF about.revision IS NOT NULL THEN PERFORM drafts.open_field(place, kind.collection, f.id, true); added := added || f.id; END IF;
    END LOOP;
    fresh := jsonb_strip_nulls(jsonb_build_object('templates', kind.templates, 'retired', (
        SELECT jsonb_agg(o.value ORDER BY o.part, o.nth) FROM (
          SELECT 1 AS part, x.value, x.nth FROM jsonb_array_elements(about.definition -> 'retired') WITH ORDINALITY x(value, nth)
          UNION ALL SELECT 2, x.value, x.nth FROM jsonb_array_elements(about.definition -> 'fields') WITH ORDINALITY x(value, nth)) o
        WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(kind.fields) g WHERE g ->> 'id' = o.value ->> 'id'))))
      || jsonb_build_object('types', 'core@1', 'label', kind.label, 'plural', kind.plural, 'fields', kind.fields);
    -- A menu that a newer version of the project no longer has stays here, and this says that no page has a place for it.
    IF kind.part = 'menus' THEN fresh := fresh || jsonb_build_object('menus', (SELECT jsonb_agg('menu_' || (m.value ->> 'id') ORDER BY m.nth) FROM jsonb_array_elements(given -> 'menus') WITH ORDINALITY m(value, nth))); END IF;
    IF fresh IS DISTINCT FROM about.definition THEN
      INSERT INTO drafts.schema_revisions (site, collection, revision, definition) VALUES (place, kind.collection, coalesce(about.revision, 0) + 1, fresh);
    END IF;
    IF kind.part IN ('details', 'design') AND cardinality(added) > 0 THEN
      SELECT m.draft, d.revision, d.body INTO STRICT now_ FROM drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d WHERE m.site = place AND m.name = kind.collection;
      said := drafts.save_draft(place, kind.collection, who, 'start ' || (now_.revision + 1), now_.revision, now_.body || (SELECT jsonb_object_agg(a, coalesce(given #> ARRAY[kind.part, 'start', a], 'null')) FROM unnest(added) a));
      IF said !~ '^\d+$' THEN RAISE EXCEPTION 'what % starts with was refused: %', kind.collection, said; END IF;
    END IF;
    IF kind.part = 'pages' AND about.revision IS NOT NULL THEN
      FOR now_ IN SELECT m.name, d.revision, d.body, w.more
        FROM jsonb_array_elements(given #> '{pages,start}') s JOIN drafts.entry_collections e ON e.site = place AND e.name = s ->> 'id' AND e.collection = kind.collection
          JOIN drafts.site_drafts m ON m.site = place AND m.name = e.name CROSS JOIN LATERAL drafts.read_draft(m.draft) d
          CROSS JOIN LATERAL (SELECT jsonb_object_agg(v.key, v.value) AS more FROM jsonb_each(s -> 'values') v
            WHERE v.value NOT IN ('null', '""') AND NOT EXISTS (SELECT FROM drafts.edits x WHERE x.draft = m.draft AND jsonb_typeof(x.body -> v.key) <> 'null')
              AND (v.key = ANY (added) OR EXISTS (SELECT FROM jsonb_array_elements(kind.templates) t WHERE t -> 'id' = d.body -> 'page_template' AND t -> 'fields' ? v.key)
                AND NOT EXISTS (SELECT FROM jsonb_array_elements(about.definition -> 'templates') t WHERE t -> 'id' = d.body -> 'page_template' AND t -> 'fields' ? v.key))) w
        WHERE w.more IS NOT NULL ORDER BY m.name LOOP
        said := drafts.save_draft(place, now_.name, who, 'start ' || (now_.revision + 1), now_.revision, now_.body || now_.more);
        IF said !~ '^\d+$' THEN RAISE EXCEPTION 'what % starts with was refused: %', now_.name, said; END IF;
      END LOOP;
    END IF;
  END LOOP;
  -- Nor has any page a place for one once the project has no menus at all.
  INSERT INTO drafts.schema_revisions (site, collection, revision, definition)
    SELECT place, p.collection, n.revision + 1, n.definition || '{"menus": []}' FROM drafts.site_parts p CROSS JOIN LATERAL drafts.newest(place, p.collection) n
    WHERE p.site = place AND p.part = 'menus' AND NOT EXISTS (SELECT FROM drafts.part_kinds(given) k WHERE k.part = 'menus') AND n.definition -> 'menus' IS DISTINCT FROM '[]';
  FOR entry IN SELECT s.* FROM drafts.part_starts(given) s LOOP
    IF EXISTS (SELECT FROM drafts.entry_collections e WHERE e.site = place AND e.name = entry.label AND e.collection = entry.collection) THEN CONTINUE; END IF;
    PERFORM drafts.make_entry(place, entry.label, entry.collection);
    -- Someone may have made a page at that address before the project brought its own. Theirs stays.
    IF entry.collection = 'site_pages' AND drafts.holds_address(place, 'page_path', entry.body -> 'page_path', entry.label) THEN entry.body := entry.body || '{"page_path": null}'; END IF;
    said := drafts.save_draft(place, entry.label, who, 'start', 0, (SELECT jsonb_object_agg(x.id, coalesce(entry.body -> x.id, 'null')) FROM drafts.collection_fields x WHERE x.site = place AND x.collection = entry.collection));
    IF said !~ '^\d+$' THEN RAISE EXCEPTION 'what % starts with was refused: %', entry.label, said; END IF;
  END LOOP;
END;
$fn$;

REVOKE ALL ON FUNCTION drafts.part_kinds, drafts.part_starts, drafts.put_parts FROM PUBLIC;
