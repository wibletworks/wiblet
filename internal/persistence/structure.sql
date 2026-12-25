-- A site's structure: its collections, their fields and who may change them. Run after draft.sql, members.sql
-- and, in the local server, activity.sql, as one transaction. Safe to repeat. Drafts are in the schema 'drafts'.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- What a collection looks like now.
CREATE OR REPLACE FUNCTION drafts.newest(place text, what text)
RETURNS TABLE (revision bigint, definition jsonb) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT r.revision, r.definition FROM drafts.schema_revisions r WHERE r.site = place AND r.space = 'main' AND r.collection = what ORDER BY r.revision DESC LIMIT 1;
$fn$;
-- Whether an owner put this collection away.
CREATE OR REPLACE FUNCTION drafts.is_away(place text, what text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce((SELECT n.definition ? 'putAway' FROM drafts.newest(place, what) n), false);
$fn$;
-- What the site's details, or its design settings, are called. There is one entry of each, and no field in it is a name. Null
-- for every other collection.
CREATE OR REPLACE FUNCTION drafts.whole_part(place text, what text)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT n.definition ->> 'label' FROM drafts.site_parts p CROSS JOIN LATERAL drafts.newest(place, p.collection) n WHERE p.site = place AND p.collection = what AND p.part IN ('details', 'design');
$fn$;
-- Which entries came from a file, and what they were called there. The same file again then makes none twice. `sum` is
-- of what the file said, to tell when it says something else later. The entry itself is never compared or changed.
CREATE TABLE IF NOT EXISTS drafts.brought_entries (
  site text NOT NULL,
  source text NOT NULL CHECK (source <> ''),
  name text NOT NULL,
  sum text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (site, source),
  UNIQUE (site, name),
  FOREIGN KEY (site, name) REFERENCES drafts.site_drafts(site, name)
);
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON drafts.brought_entries
  FOR EACH STATEMENT EXECUTE FUNCTION drafts.keep_structure();
-- The fields the site's page design can show once the site has them. An owner may add one under exactly that ID.
CREATE OR REPLACE FUNCTION drafts.ready_fields(place text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce((SELECT n.definition -> 'ready' FROM drafts.collections c CROSS JOIN LATERAL drafts.newest(place, c.id) n WHERE c.site = place AND c.owner = 'project'), '[]');
$fn$;

-- Whether something on the site has this ID, or had it once, or the page design keeps it for a field. An ID is used once on a site.
CREATE OR REPLACE FUNCTION drafts.id_used(place text, picked text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT picked = 'asset' OR EXISTS (SELECT FROM drafts.collections c WHERE c.site = place AND c.id = picked)
    OR EXISTS (SELECT FROM drafts.collection_fields f WHERE f.site = place AND f.id = picked)
    OR EXISTS (SELECT FROM drafts.link_targets t WHERE t.site = place AND t.kind = picked)
    OR EXISTS (SELECT FROM drafts.link_fields l WHERE l.site = place AND (l.kind = picked OR l.field = picked))
    OR EXISTS (SELECT FROM drafts.schema_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.definition -> 'ready') f WHERE r.site = place AND f ->> 'id' = picked);
$fn$;

-- An ID from a label, free on this site for collections, fields and kinds of link alike, and not one that the page
-- design is waiting for, or an earlier one was: a release made with that can come back. If it is taken, a few random letters follow. A number would tell how many others there are.
CREATE OR REPLACE FUNCTION drafts.fresh_id(place text, label text, otherwise text, also text[] DEFAULT '{}')
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  base text := left(trim(BOTH '-' FROM regexp_replace(lower(regexp_replace(normalize(label, NFKD), '[\u0300-\u036f]', '', 'g')), '[^a-z0-9]+', '-', 'g')), 50);
  picked text;
BEGIN
  IF base !~ '^[a-z]' THEN base := otherwise; END IF;
  picked := base;
  WHILE picked = ANY (also) OR drafts.id_used(place, picked) LOOP
    picked := base || '-' || left(translate(gen_random_uuid()::text, '-', ''), 5);
  END LOOP;
  RETURN picked;
END;
$fn$;

-- Puts down the fields a site's project brought, as the first revision of its own collection, and puts the drafts
-- there are into it. Once: afterwards it changes nothing. It gives and takes no right. Fields are
-- {id, label, type, and help, display or notBefore}, in order. `ready` lists fields the page design could show. What each links to is in link_fields already.
CREATE OR REPLACE FUNCTION drafts.record_project(place text, given jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  made text;
BEGIN
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));
  IF EXISTS (SELECT FROM drafts.collections c WHERE c.site = place AND c.owner = 'project') THEN RETURN; END IF;
  -- No kind of entry shares an ID with a field. The project's fields and `ready` ones keep theirs.
  made := drafts.fresh_id(place, given ->> 'label', 'entry', ARRAY(SELECT f ->> 'id' FROM jsonb_array_elements((given -> 'fields') || coalesce(given -> 'ready', '[]')
    || coalesce(given #> '{parts,pages,fields}', '[]') || coalesce(given #> '{parts,details,fields}', '[]') || coalesce(given #> '{parts,design,fields}', '[]')) f));
  INSERT INTO drafts.collections (site, id, owner, name_field) VALUES (place, made, 'project', given ->> 'titleField');
  INSERT INTO drafts.collection_fields (site, id, collection, owner, type, target, shared)
    SELECT place, f ->> 'id', made, 'project', f ->> 'type', (SELECT l.kind FROM drafts.link_fields l WHERE l.site = place AND l.field = f ->> 'id'), true
    FROM jsonb_array_elements(given -> 'fields') f;
  INSERT INTO drafts.schema_revisions (site, collection, revision, definition)
    SELECT place, made, 1, jsonb_strip_nulls(jsonb_build_object('ready', given -> 'ready', 'none', given -> 'none')) || jsonb_build_object('types', 'core@1', 'label', given ->> 'label', 'plural', coalesce(given ->> 'plural', (given ->> 'label') || 's'),
      'fields', (SELECT jsonb_agg(f.value - 'options' ORDER BY f.nth) FROM jsonb_array_elements(given -> 'fields') WITH ORDINALITY f(value, nth)));
  INSERT INTO drafts.entry_collections (site, name, collection)
    SELECT m.site, m.name, made FROM drafts.site_drafts m WHERE m.site = place;
END;
$fn$;

-- Puts a newer version of the site's own project in place of the one before, for the operator's command. Takes what
-- record_project takes, and {field: kind} for what each choice or image links to, from a list or pictures that are there already.
--   A field with an ID the site has carries on, with its values, grants and links. Only its label, help and place can differ,
--   and text and long text can take each other's place, because they hold the same thing.
--   A new one is added empty, and starts closed as open_field says.
--   One that the project no longer has is retired: it leaves the form and every value stays. It comes back if a later version has it.
--   What an owner made is left alone, put away or not, and so is every entry.
-- It refuses, by stopping, whatever would change what a stored value means. The command says why before it comes to that.
CREATE OR REPLACE FUNCTION drafts.update_project(place text, given jsonb, links jsonb)
RETURNS bigint LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  about record;
  f record;
  has record;
  fresh jsonb;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'update_project requires READ COMMITTED';
  END IF;
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));
  SELECT c.id, c.name_field, n.revision, n.definition INTO STRICT about FROM drafts.collections c CROSS JOIN LATERAL drafts.newest(place, c.id) n WHERE c.site = place AND c.owner = 'project';
  PERFORM drafts.hold_entries(place, about.id);
  IF given ->> 'titleField' IS DISTINCT FROM about.name_field THEN RAISE EXCEPTION 'the field that names an entry cannot change'; END IF;
  FOR f IN SELECT x.value ->> 'id' AS id, x.value ->> 'type' AS type, links ->> (x.value ->> 'id') AS target FROM jsonb_array_elements(given -> 'fields') WITH ORDINALITY x(value, nth) ORDER BY x.nth LOOP
    SELECT c.collection, c.owner, c.type, c.target INTO has FROM drafts.collection_fields c WHERE c.site = place AND c.id = f.id;
    IF FOUND THEN
      IF has.collection <> about.id OR has.owner <> 'project' OR has.target IS DISTINCT FROM f.target
         OR has.type <> f.type AND NOT (has.type IN ('text', 'long-text') AND f.type IN ('text', 'long-text')) THEN RAISE EXCEPTION 'the field % cannot become another', f.id; END IF;
    ELSE
      INSERT INTO drafts.collection_fields (site, id, collection, owner, type, target, shared) VALUES (place, f.id, about.id, 'project', f.type, f.target, true);
      IF f.target IS NOT NULL THEN INSERT INTO drafts.link_fields (site, field, kind) VALUES (place, f.id, f.target); END IF;
      PERFORM drafts.open_field(place, about.id, f.id, true);
    END IF;
  END LOOP;
  -- The project's fields in its own order, then what owners added in theirs.
  fresh := jsonb_strip_nulls(jsonb_build_object('ready', given -> 'ready', 'none', given -> 'none', 'away', about.definition -> 'away', 'retired', (
      SELECT jsonb_agg(o.value ORDER BY o.part, o.nth) FROM (
        SELECT 1 AS part, x.value, x.nth FROM jsonb_array_elements(about.definition -> 'retired') WITH ORDINALITY x(value, nth)
        UNION ALL SELECT 2, x.value, x.nth FROM jsonb_array_elements(about.definition -> 'fields') WITH ORDINALITY x(value, nth)
          WHERE EXISTS (SELECT FROM drafts.collection_fields c WHERE c.site = place AND c.id = x.value ->> 'id' AND c.owner = 'project')) o
      WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(given -> 'fields') g WHERE g ->> 'id' = o.value ->> 'id'))))
    || jsonb_build_object('types', 'core@1', 'label', given ->> 'label', 'plural', coalesce(given ->> 'plural', (given ->> 'label') || 's'),
      'fields', (SELECT jsonb_agg(o.value ORDER BY o.part, o.nth) FROM (
        SELECT 1 AS part, x.value - 'options' AS value, x.nth FROM jsonb_array_elements(given -> 'fields') WITH ORDINALITY x(value, nth)
        UNION ALL SELECT 2, x.value, x.nth FROM jsonb_array_elements(about.definition -> 'fields') WITH ORDINALITY x(value, nth)
          WHERE EXISTS (SELECT FROM drafts.collection_fields c WHERE c.site = place AND c.id = x.value ->> 'id' AND c.owner = 'site')) o));
  IF fresh = about.definition THEN RETURN about.revision; END IF;
  INSERT INTO drafts.schema_revisions (site, collection, revision, definition) VALUES (place, about.id, about.revision + 1, fresh);
  RETURN about.revision + 1;
END;
$fn$;

-- Whether this is the project's own collection, and it is only there because a site always has one: the project says nothing of entries, and there are none.
-- No page shows it, and an entry can't be taken away again. So nobody makes the first, and an agent isn't told of it.
CREATE OR REPLACE FUNCTION drafts.stands_in(place text, what text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM drafts.collections c CROSS JOIN LATERAL drafts.newest(place, c.id) n WHERE c.site = place AND c.owner = 'project' AND c.id = coalesce(what, c.id) AND n.definition ? 'none'
    AND NOT EXISTS (SELECT FROM drafts.entry_collections e WHERE e.site = place AND e.collection = c.id));
$fn$;

-- Whether someone may make an entry in this collection now. Null is the project's own. Nobody may in one that was put away. The rows behind a yes stay held
-- until the transaction ends. An agent may where it was let in to add, and only while its sponsor may add there too.
CREATE OR REPLACE FUNCTION drafts.may_add(place text, who text, what text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  about record;
  behind text := (SELECT d.sponsor FROM drafts.delegations d WHERE d.actor = who);
BEGIN
  IF behind IS NOT NULL THEN
    PERFORM drafts.hold_delegation(who); -- so ending it waits for what it is making, and the clock is read after any wait for that
    IF NOT EXISTS (SELECT FROM drafts.delegations d JOIN drafts.agent_reaches r ON r.actor = d.actor WHERE d.actor = who AND d.site = place AND d.expires_at > clock_timestamp() AND r.adds
      AND drafts.reaches_collection(place, coalesce(what, (SELECT c.id FROM drafts.collections c WHERE c.site = place AND c.owner = 'project')), who)) THEN RETURN false; END IF;
    who := behind;
  END IF;
  SELECT c.owner, c.kept_by INTO about FROM drafts.collections c WHERE c.site = place AND c.id = what;
  IF NOT FOUND AND what IS NOT NULL THEN RETURN false; END IF;
  -- A site has the menus its design has a place for, and its details and design settings once.
  IF EXISTS (SELECT FROM drafts.site_parts p WHERE p.site = place AND p.collection = what AND p.part <> 'pages') THEN RETURN false; END IF;
  IF drafts.is_away(place, what) OR drafts.stands_in(place, what) THEN RETURN false; END IF;
  IF about.owner = 'site' THEN
    PERFORM 1 FROM drafts.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE;
    IF FOUND THEN RETURN true; ELSIF about.kept_by = 'owners' THEN RETURN false; END IF;
  END IF;
  PERFORM 1 FROM drafts.draft_creators c WHERE c.site = place AND c.actor = who AND (c.expires_at IS NULL OR c.expires_at > clock_timestamp()) FOR SHARE;
  RETURN FOUND;
END;
$fn$;

-- Makes an entry of one of an owner's collections, or of one of the site's parts, under this name. It goes to the people that
-- collection's two choices name, as things stand now, and to everyone an owner gave a job here, as members.sql says. After that
-- it has grants of its own like any draft. It asks nobody's rights, so ask first, holding the site's turn.
CREATE OR REPLACE FUNCTION drafts.make_entry(place text, label text, what text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  about record;
BEGIN
  SELECT c.* INTO STRICT about FROM drafts.collections c WHERE c.site = place AND c.id = what AND c.owner = 'site';
  INSERT INTO drafts.draft_fields (draft, fields)
    SELECT drafts.create_draft_in(place, label, what), array_agg(f.id ORDER BY f.id) FROM drafts.collection_fields f WHERE f.site = place AND f.collection = what;
  INSERT INTO drafts.draft_grants (site, name, actor, action, field, expires_at)
    SELECT place, label, p.actor, p.action, f.id, CASE WHEN bool_and(p.ends IS NOT NULL) THEN max(p.ends) END FROM (
      SELECT o.actor, a AS action, true AS owns, NULL::timestamptz AS ends FROM drafts.site_owners o, unnest('{read,save}'::text[]) a WHERE o.site = place
      UNION ALL SELECT c.actor, a, false, c.expires_at FROM drafts.draft_creators c, unnest('{read,save}'::text[]) a WHERE c.site = place AND about.kept_by = 'creators'
      -- Whoever may make a page may see what the site's details and design are, though they can't change them.
      UNION ALL SELECT c.actor, 'read', false, c.expires_at FROM drafts.draft_creators c WHERE c.site = place AND about.seen_by = 'everyone' AND EXISTS (SELECT FROM drafts.site_parts p WHERE p.site = place AND p.collection = what)
      UNION ALL SELECT g.actor, 'read', false, g.expires_at FROM drafts.draft_grants g JOIN drafts.entry_collections e ON e.site = g.site AND e.name = g.name
        JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection AND c.owner = 'project'
        WHERE g.site = place AND g.action = 'read' AND g.field = c.name_field AND about.seen_by = 'everyone'
    ) p JOIN drafts.collection_fields f ON f.site = place AND f.collection = what AND (p.owns OR f.shared)
    WHERE (p.ends IS NULL OR p.ends > clock_timestamp()) AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = p.actor)
    GROUP BY p.actor, p.action, f.id;
  PERFORM drafts.share_entry(place, label);
END;
$fn$;

-- Makes an entry and gives its name, or null if this person may not. An entry of the project's collection goes to who
-- made it, as create_own_draft says, and to everyone an owner gave a job here. Any other goes to whom make_entry says.
-- What an agent makes goes to its sponsor in its place. The agent has it as it has anything else there: through its reach.
CREATE OR REPLACE FUNCTION drafts.create_entry(place text, who text, what text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  label text := gen_random_uuid();
  behind text := (SELECT d.sponsor FROM drafts.delegations d WHERE d.actor = who);
BEGIN
  IF behind IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock_shared(drafts.structure_turn(place));
    IF NOT drafts.may_add(place, who, what) THEN RETURN NULL; END IF;
  END IF;
  IF what IS NULL OR EXISTS (SELECT FROM drafts.collections c WHERE c.site = place AND c.id = what AND c.owner = 'project') THEN
    PERFORM pg_advisory_xact_lock_shared(drafts.structure_turn(place)); -- so an update of the project ends first, or starts after this
    IF drafts.stands_in(place, what) THEN RETURN NULL; END IF;
    label := drafts.create_own_draft(place, coalesce(behind, who));
    PERFORM drafts.share_entry(place, label) WHERE label IS NOT NULL;
    RETURN label;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(drafts.structure_turn(place));
  IF NOT drafts.may_add(place, who, what) THEN RETURN NULL; END IF;
  PERFORM drafts.make_entry(place, label, what);
  RETURN label;
END;
$fn$;

-- Lets someone make entries of the project's collection, with the fields it has now. An owner gets all of them, anyone
-- else the shared ones. For setup and the local commands. Again gives back what was taken away.
CREATE OR REPLACE FUNCTION drafts.let_create(place text, who text)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT pg_advisory_xact_lock_shared(drafts.structure_turn(place));
  INSERT INTO drafts.draft_creators (site, actor, declared, granted)
    SELECT place, who, array_agg(f.id ORDER BY f.id), array_agg(f.id ORDER BY f.id) FILTER (WHERE f.shared OR EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who))
    FROM drafts.collection_fields f JOIN drafts.collections c ON c.site = f.site AND c.id = f.collection WHERE c.site = place AND c.owner = 'project' HAVING count(*) > 0
    ON CONFLICT (site, actor) DO UPDATE SET declared = excluded.declared, granted = excluded.granted, expires_at = NULL;
$fn$;

-- Takes away someone's access to these entries, or to every one on the site. **Use this and not a DELETE:** a DELETE that
-- waits while a field is being added misses that field's grants, and one beside an entry being made misses that entry's.
-- It may also deadlock with a save. To take away the right to make entries too, delete that row after this, in one transaction.
CREATE OR REPLACE FUNCTION drafts.end_access(place text, who text, names text[] DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
BEGIN
  -- An entry being made works out who gets it from what others have now. So that ends first, or starts after this.
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));
  PERFORM 1 FROM drafts.drafts d JOIN drafts.site_drafts m ON m.draft = d.id WHERE m.site = place AND (names IS NULL OR m.name = ANY (names)) ORDER BY d.id FOR UPDATE OF d;
  -- A second statement, so it sees every grant made before those locks were ours.
  DELETE FROM drafts.draft_grants g WHERE g.site = place AND g.actor = who AND (names IS NULL OR g.name = ANY (names));
END;
$fn$;

-- What is wrong with a label, or null. The server also asks for something visible in it, in any script.
CREATE OR REPLACE FUNCTION drafts.label_issue(label jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN jsonb_typeof(label) IS DISTINCT FROM 'string' OR btrim(label #>> '{}') = '' THEN 'Give this a name.'
    WHEN length(label #>> '{}') > 60 THEN 'Use 60 characters or fewer.'
    WHEN label #>> '{}' ~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]' OR label #>> '{}' <> btrim(label #>> '{}') THEN 'Use one line, with no space around it.' END;
$fn$;

-- Holds a collection's entries, and who may make them, until the transaction ends. Take the site's turn first.
CREATE OR REPLACE FUNCTION drafts.hold_entries(place text, what text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  -- Creators before drafts, as making an entry does. No entry can be added now, because that takes the turn too.
  PERFORM 1 FROM drafts.draft_creators c WHERE c.site = place ORDER BY c.actor FOR UPDATE;
  -- A save holds its draft, so the structure never changes under one.
  PERFORM 1 FROM drafts.drafts d JOIN drafts.site_drafts m ON m.draft = d.id JOIN drafts.entry_collections e ON e.site = m.site AND e.name = m.name
    WHERE e.site = place AND e.collection = what ORDER BY d.id FOR UPDATE OF d;
END;
$fn$;

-- Says who gets a field that was just added. Call hold_entries first.
-- It starts closed. Owners get it wherever they have the entry's name now, and with `everyone` so does everyone who has that.
-- The same right with the same end, so nobody gains an entry they couldn't open. An agent never gains anything.
CREATE OR REPLACE FUNCTION drafts.open_field(place text, what text, fid text, everyone boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  about record;
BEGIN
  SELECT c.owner, c.name_field INTO STRICT about FROM drafts.collections c WHERE c.site = place AND c.id = what;
  INSERT INTO drafts.draft_grants (site, name, actor, action, field, expires_at)
    SELECT g.site, g.name, g.actor, g.action, fid, g.expires_at FROM drafts.draft_grants g JOIN drafts.entry_collections e ON e.site = g.site AND e.name = g.name
    WHERE e.site = place AND e.collection = what AND g.field = about.name_field AND (everyone OR EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = g.actor))
      AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = g.actor);
  IF about.owner = 'project' THEN
    UPDATE drafts.draft_creators c SET declared = c.declared || fid,
      granted = CASE WHEN about.name_field = ANY (c.granted) AND (everyone OR EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = c.actor)) THEN c.granted || fid ELSE c.granted END
      WHERE c.site = place;
  END IF;
END;
$fn$;

-- A definition with one of its fields put away: out of the form, and kept whole in `away`, with who did it and when, and with
-- which fields came before it. One that is away already and came before counts too, so that several go back in the order they had.
CREATE OR REPLACE FUNCTION drafts.without_field(about jsonb, fid text, more jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  WITH f AS (SELECT x.value, x.nth, x.value ->> 'id' AS id FROM jsonb_array_elements(about -> 'fields') WITH ORDINALITY x(value, nth)), its AS (SELECT * FROM f WHERE id = fid)
  SELECT about || jsonb_build_object('fields', (SELECT jsonb_agg(f.value ORDER BY f.nth) FROM f WHERE f.id <> fid),
    'away', coalesce(about -> 'away', '[]') || jsonb_build_array(its.value || more || jsonb_build_object('at', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'before',
      coalesce((SELECT jsonb_agg(f.id ORDER BY f.nth) FROM f WHERE f.nth < its.nth), '[]') || coalesce((SELECT jsonb_agg(a -> 'id') FROM jsonb_array_elements(about -> 'away') a WHERE NOT a -> 'before' ? fid), '[]')))) FROM its;
$fn$;
-- The same definition with it back under this name, after the last of the fields it came after. What names an entry and what the project brought stay first.
CREATE OR REPLACE FUNCTION drafts.with_field(place text, about jsonb, fid text, called jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT (about - 'away') || jsonb_strip_nulls(jsonb_build_object('away', (SELECT jsonb_agg(a.value ORDER BY a.nth) FROM jsonb_array_elements(about -> 'away') WITH ORDINALITY a(value, nth) WHERE a.value ->> 'id' <> fid)))
    || jsonb_build_object('fields', jsonb_insert(about -> 'fields', ARRAY[(
      SELECT count(*) FROM jsonb_array_elements(about -> 'fields') WITH ORDINALITY f(value, nth) WHERE f.nth <= (
        SELECT coalesce(max(p.nth), 0) FROM jsonb_array_elements(about -> 'fields') WITH ORDINALITY p(value, nth) JOIN drafts.collection_fields c ON c.site = place AND c.id = p.value ->> 'id' JOIN drafts.collections k ON k.site = c.site AND k.id = c.collection
          WHERE c.owner = 'project' OR c.id = k.name_field OR slot.value -> 'before' ? c.id))::text], (slot.value - '{by,at,before,with}'::text[]) || jsonb_build_object('label', called)))
  FROM jsonb_array_elements(about -> 'away') slot(value) WHERE slot.value ->> 'id' = fid;
$fn$;
-- The fields of other collections that link to this one, in the form now, with the collection each is in. Those of a collection that is away count too.
CREATE OR REPLACE FUNCTION drafts.links_to(place text, what text)
RETURNS TABLE (collection text, field text, owner text) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT f.collection, f.id, f.owner FROM drafts.collection_fields f CROSS JOIN LATERAL drafts.newest(place, f.collection) n
  WHERE f.site = place AND f.target = what AND f.collection <> what AND EXISTS (SELECT FROM jsonb_array_elements(n.definition -> 'fields') d WHERE d ->> 'id' = f.id) ORDER BY f.collection, f.id;
$fn$;

-- Takes a field or a whole collection that an owner added out of sight, for decide_change, which has asked everything else. No value, no entry, no
-- grant and no release changes. Fields elsewhere that link to the collection go with it, and `links` has to name them all, so that nobody
-- does that without being told. What came with the project stays: the page design counts on it.
CREATE OR REPLACE FUNCTION drafts.put_away(place text, who text, attempt text, asked jsonb, made_by text, called text, base bigint, about jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  what text := asked ->> 'collection';
  fid text := asked ->> 'field';
  link record;
BEGIN
  IF fid IS NOT NULL THEN
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(about -> 'fields') f WHERE f ->> 'id' = fid) THEN
      RETURN '{"status": "invalid", "issues": {"field": "There is no such field here."}}'; END IF;
    IF EXISTS (SELECT FROM drafts.collection_fields c WHERE c.site = place AND c.id = fid AND c.owner = 'project') THEN
      RETURN '{"status": "invalid", "issues": {"field": "This came with the site’s project, so it can only be taken out there."}}'; END IF;
    IF fid = called THEN RETURN '{"status": "invalid", "issues": {"field": "This is what each entry is called, so it has to stay."}}'; END IF;
    about := drafts.without_field(about, fid, jsonb_build_object('by', who));
  ELSE
    IF made_by = 'project' THEN RETURN '{"status": "invalid", "issues": {"collection": "This came with the site’s project, so it can only be taken out there."}}'; END IF;
    IF EXISTS (SELECT FROM drafts.links_to(place, what) l WHERE l.owner = 'project') THEN
      RETURN '{"status": "invalid", "issues": {"links": "A field that came with the site’s project links to these, so they have to stay."}}'; END IF;
    IF (SELECT coalesce(jsonb_agg(l ORDER BY l), '[]') FROM jsonb_array_elements(asked -> 'links') l) <> (SELECT coalesce(jsonb_agg(to_jsonb(l.field) ORDER BY to_jsonb(l.field)), '[]') FROM drafts.links_to(place, what) l) THEN RETURN '{"status": "stale"}'; END IF;
    FOR link IN SELECT * FROM drafts.links_to(place, what) LOOP
      -- Asked anew for each, because one collection can have several.
      INSERT INTO drafts.schema_revisions (site, collection, revision, definition)
        SELECT place, link.collection, n.revision + 1, drafts.without_field(n.definition, link.field, jsonb_build_object('by', who, 'with', what)) FROM drafts.newest(place, link.collection) n;
    END LOOP;
    about := about || jsonb_build_object('putAway', jsonb_build_object('by', who, 'at', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')));
  END IF;
  INSERT INTO drafts.schema_revisions (site, collection, revision, definition, actor, operation, request) VALUES (place, what, base + 1, about, who, attempt, asked);
  RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', base + 1);
END;
$fn$;
-- Brings one back as it was, with everything in it. `named` has the name it goes by now, and `request` is what was asked. A field elsewhere that went
-- with a collection comes back with it, unless something there has its name by now: that one stays away, on its own from then on.
CREATE OR REPLACE FUNCTION drafts.bring_back(place text, who text, attempt text, request jsonb, named jsonb, base bigint, about jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  what text := named ->> 'collection';
  link record;
BEGIN
  IF named ? 'field' THEN about := drafts.with_field(place, about, named ->> 'field', named -> 'label');
  ELSE
    about := (about - 'putAway') || jsonb_build_object('label', named -> 'label', 'plural', named -> 'plural');
    FOR link IN SELECT c.id AS collection, a ->> 'id' AS field, a -> 'label' AS label FROM drafts.collections c CROSS JOIN LATERAL drafts.newest(place, c.id) n CROSS JOIN LATERAL jsonb_array_elements(n.definition -> 'away') a WHERE c.site = place AND a ->> 'with' = what ORDER BY c.id, a ->> 'id' LOOP
      INSERT INTO drafts.schema_revisions (site, collection, revision, definition)
        SELECT place, link.collection, n.revision + 1, CASE WHEN EXISTS (SELECT FROM jsonb_array_elements(n.definition -> 'fields') f WHERE lower(f ->> 'label') = lower(link.label #>> '{}'))
          THEN jsonb_set(n.definition, '{away}', (SELECT jsonb_agg(CASE WHEN a.value ->> 'id' = link.field THEN a.value - 'with' ELSE a.value END ORDER BY a.nth) FROM jsonb_array_elements(n.definition -> 'away') WITH ORDINALITY a(value, nth)))
          ELSE drafts.with_field(place, n.definition, link.field, link.label) END FROM drafts.newest(place, link.collection) n;
    END LOOP;
  END IF;
  INSERT INTO drafts.schema_revisions (site, collection, revision, definition, actor, operation, request) VALUES (place, what, base + 1, about, who, attempt, request);
  RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', base + 1);
END;
$fn$;

-- The IDs that the site's code asks for, for a name that is about to get one of its own: not one that the code means for something else. The
-- server says what the code asks for in `wiblet.asks`, as the project has it. `what` and the rest say what the ID is for, or null for a collection.
CREATE OR REPLACE FUNCTION drafts.meant_ids(what text DEFAULT NULL, type text DEFAULT NULL, target text DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  WITH c AS (SELECT x.value AS c FROM jsonb_array_elements(coalesce(nullif(current_setting('wiblet.asks', true), '')::jsonb, '[]')) x)
  SELECT coalesce(array_agg(o.id), '{}') FROM (
    SELECT c ->> 'id' AS id FROM c WHERE what IS NOT NULL
    UNION ALL SELECT f ->> 'id' FROM c CROSS JOIN LATERAL jsonb_array_elements(c -> 'fields') f WHERE NOT coalesce(c ->> 'id' = what AND replace(f ->> 'type', 'long-', '') = replace(meant_ids.type, 'long-', '') AND coalesce(f ->> 'target' = meant_ids.target, true), false)) o;
$fn$;
-- What is wrong with fields that are to be added with IDs of their own, or null. `what` is the collection they go into, which may not be
-- there yet, and `called` are the names in it. Each is {id, label, type, and target for a choice}.
CREATE OR REPLACE FUNCTION drafts.fields_issue(place text, what text, fields jsonb, called text[])
RETURNS text LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  f jsonb;
  ids text[] := ARRAY[what];
BEGIN
  FOR f IN SELECT x.value FROM jsonb_array_elements(fields) WITH ORDINALITY x(value, nth) ORDER BY x.nth LOOP
    IF jsonb_typeof(f) <> 'object' OR f - '{id,label,type,target}'::text[] <> '{}' OR jsonb_typeof(f -> 'id') IS DISTINCT FROM 'string' OR f ->> 'id' !~ '^[a-z][a-z0-9-]{0,62}$' THEN RETURN 'One of these fields has no ID that can be used here.'; END IF;
    IF f ->> 'id' = ANY (ids) OR drafts.id_used(place, f ->> 'id') THEN RETURN format('Something on this site has the ID %s already, so the site’s code has to use another one.', f ->> 'id'); END IF;
    IF drafts.label_issue(f -> 'label') IS NOT NULL THEN RETURN format('%s: %s', f ->> 'id', drafts.label_issue(f -> 'label')); END IF;
    IF lower(f ->> 'label') = ANY (called) THEN RETURN format('Something here is called %s already.', f ->> 'label'); END IF;
    IF jsonb_typeof(f -> 'type') IS DISTINCT FROM 'string' OR f ->> 'type' NOT IN ('text', 'long-text', 'date', 'choice', 'image', 'document', 'video') THEN RETURN format('%s: Choose what this holds.', f ->> 'id'); END IF;
    IF (f ->> 'type' = 'choice') <> (f ? 'target') OR f ? 'target' AND f ->> 'target' IS DISTINCT FROM what AND NOT drafts.can_target(place, f ->> 'target') THEN RETURN format('%s: Choose what this links to.', f ->> 'id'); END IF;
    ids := ids || (f ->> 'id'); called := called || lower(f ->> 'label');
  END LOOP;
  RETURN NULL;
END;
$fn$;
-- Whether a new field can link to this collection.
CREATE OR REPLACE FUNCTION drafts.can_target(place text, what text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM drafts.collections c WHERE c.site = place AND c.id = what AND NOT EXISTS (SELECT FROM drafts.site_parts p WHERE p.site = place AND p.collection = c.id) AND NOT drafts.is_away(place, c.id));
$fn$;
-- Makes the row of a field that an owner adds, and says what it links to. A picture links to one, as a project's does.
CREATE OR REPLACE FUNCTION drafts.new_field(place text, what text, fid text, type text, target text, everyone boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  leads text := CASE WHEN type = 'image' THEN 'asset' WHEN type = 'document' THEN '_file' ELSE target END;
BEGIN
  INSERT INTO drafts.collection_fields (site, id, collection, owner, type, target, shared) VALUES (place, fid, what, 'site', type, leads, everyone);
  IF leads IS NOT NULL THEN INSERT INTO drafts.link_fields (site, field, kind) VALUES (place, fid, leads); END IF;
END;
$fn$;

-- One change to a site's structure, for an owner. See change_structure, and call that.
CREATE OR REPLACE FUNCTION drafts.decide_change(place text, who text, attempt text, asked jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  make text := asked ->> 'make';
  what text := asked ->> 'collection';
  fid text := asked ->> 'field';
  everyone boolean := (asked -> 'shared') = 'true'; -- who has the entry's name
  about record;
  prior record;
  fresh jsonb;
  slot jsonb;
  issues jsonb := '{}';
  taken text;
  request jsonb := asked;
  given jsonb;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'change_structure requires READ COMMITTED';
  END IF;
  -- Holding the row makes taking ownership away wait for us, and us for it. An agent never owns a site.
  PERFORM 1 FROM drafts.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE;
  IF NOT FOUND OR EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who) THEN RETURN '{"status": "denied"}'; END IF;
  -- The parts each request has, and no others.
  IF coalesce(attempt, '') = '' OR jsonb_typeof(asked) IS DISTINCT FROM 'object' OR NOT (CASE make
    WHEN 'collection' THEN asked - '{make,label,plural,nameLabel,seenBy,keptBy,id,fields}'::text[] = '{}' AND asked ?& '{label,plural,nameLabel,seenBy,keptBy}' AND (asked ? 'id') = (asked ? 'fields')
      AND coalesce(jsonb_typeof(asked -> 'id'), 'string') = 'string' AND coalesce(jsonb_typeof(asked -> 'fields'), 'array') = 'array'
    WHEN 'fields' THEN asked - '{make,collection,base,fields}'::text[] = '{}' AND asked ?& '{collection,base,fields}' AND CASE WHEN jsonb_typeof(asked -> 'fields') = 'array' THEN jsonb_array_length(asked -> 'fields') > 0 ELSE false END
    WHEN 'field' THEN asked - '{make,collection,base,label,help,type,target,ready,shared}'::text[] = '{}' AND asked ?& '{collection,base,label,type,shared}'
      AND jsonb_typeof(asked -> 'shared') = 'boolean' AND coalesce(jsonb_typeof(asked -> 'help'), 'string') = 'string'
    WHEN 'label' THEN asked - '{make,collection,base,field,label,plural,help}'::text[] = '{}' AND asked ?& '{collection,base,label}' AND CASE WHEN asked ? 'field' THEN jsonb_typeof(asked -> 'field') = 'string' AND NOT asked ? 'plural' ELSE asked ? 'plural' AND NOT asked ? 'help' END
      AND coalesce(jsonb_typeof(asked -> 'help'), 'string') = 'string'
    WHEN 'order' THEN asked - '{make,collection,base,fields}'::text[] = '{}' AND asked ?& '{collection,base,fields}' AND jsonb_typeof(asked -> 'fields') = 'array'
    WHEN 'away' THEN CASE WHEN asked ? 'field' THEN asked - '{make,collection,base,field}'::text[] = '{}' AND asked ?& '{collection,base}' AND jsonb_typeof(asked -> 'field') = 'string'
      ELSE asked - '{make,collection,base,links}'::text[] = '{}' AND asked ?& '{collection,base,links}' AND jsonb_typeof(asked -> 'links') = 'array' END
    WHEN 'back' THEN asked - '{make,collection,base,field,label,plural}'::text[] = '{}' AND asked ?& '{collection,base}' AND CASE WHEN asked ? 'field' THEN jsonb_typeof(asked -> 'field') = 'string' AND NOT asked ? 'plural' ELSE (asked ? 'label') = (asked ? 'plural') END
    ELSE false END) THEN RETURN '{"status": "invalid"}'; END IF;
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));

  SELECT r.collection, r.revision, r.definition, r.request INTO prior FROM drafts.schema_revisions r WHERE r.site = place AND r.actor = who AND r.operation = attempt;
  IF FOUND THEN
    IF prior.request <> asked THEN RETURN '{"status": "mismatch"}'; END IF;
    -- A new field goes last, so the revision still says which one it was.
    RETURN jsonb_build_object('status', 'saved', 'collection', prior.collection, 'revision', prior.revision)
      || CASE WHEN make = 'field' THEN jsonb_build_object('field', prior.definition #>> '{fields,-1,id}') ELSE '{}' END;
  END IF;

  IF make <> 'collection' THEN
    SELECT c.owner, c.name_field, n.revision, n.definition INTO about FROM drafts.collections c CROSS JOIN LATERAL drafts.newest(place, c.id) n WHERE c.site = place AND c.id = what;
    IF NOT FOUND THEN RETURN '{"status": "invalid", "issues": {"collection": "There is no such collection here."}}'; END IF;
    IF asked -> 'base' <> to_jsonb(about.revision) THEN RETURN '{"status": "stale"}'; END IF;
    IF EXISTS (SELECT FROM drafts.site_parts p WHERE p.site = place AND p.collection = what) THEN
      RETURN '{"status": "invalid", "issues": {"label": "The site’s project says what this holds, so it can only be changed there."}}'; END IF;
    IF about.definition ? 'putAway' AND (make <> 'back' OR fid IS NOT NULL) THEN
      RETURN '{"status": "invalid", "issues": {"collection": "This collection is put away. Bring it back first."}}'; END IF;
  END IF;

  -- What the site's code asks for, with the IDs it has there. Everyone who can see the entries gets them, because visitors do.
  IF make = 'fields' THEN
    IF about.owner <> 'site' THEN RETURN '{"status": "invalid", "issues": {"collection": "This came with the site’s project, which says what fields its code can ask for."}}'; END IF;
    taken := drafts.fields_issue(place, what, asked -> 'fields', ARRAY(SELECT lower(d ->> 'label') FROM jsonb_array_elements(about.definition -> 'fields') d));
    IF taken IS NOT NULL THEN RETURN jsonb_build_object('status', 'invalid', 'issues', jsonb_build_object('fields', taken)); END IF;
    PERFORM drafts.hold_entries(place, what);
    FOR given IN SELECT x.value FROM jsonb_array_elements(asked -> 'fields') WITH ORDINALITY x(value, nth) ORDER BY x.nth LOOP
      PERFORM drafts.new_field(place, what, given ->> 'id', given ->> 'type', given ->> 'target', true);
      PERFORM drafts.open_field(place, what, given ->> 'id', true);
    END LOOP;
    INSERT INTO drafts.schema_revisions (site, collection, revision, definition, actor, operation, request) VALUES (place, what, about.revision + 1,
      jsonb_set(about.definition, '{fields}', (about.definition -> 'fields') || (SELECT jsonb_agg(x.value - 'target' ORDER BY x.nth) FROM jsonb_array_elements(asked -> 'fields') WITH ORDINALITY x(value, nth))), who, attempt, asked);
    RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', about.revision + 1);
  END IF;

  IF make = 'away' THEN RETURN drafts.put_away(place, who, attempt, asked, about.owner, about.name_field, about.revision, about.definition); END IF;
  IF make = 'back' THEN
    -- It goes by what it was called, or by the name given now if something else took that.
    IF fid IS NULL THEN
      IF NOT about.definition ? 'putAway' THEN RETURN '{"status": "invalid", "issues": {"collection": "This collection isn’t put away."}}'; END IF;
      asked := jsonb_build_object('label', about.definition -> 'label', 'plural', about.definition -> 'plural') || asked;
    ELSE
      SELECT f INTO slot FROM jsonb_array_elements(about.definition -> 'away') f WHERE f ->> 'id' = fid;
      IF NOT FOUND THEN RETURN '{"status": "invalid", "issues": {"field": "This field isn’t put away."}}'; END IF;
      IF EXISTS (SELECT FROM drafts.collection_fields c WHERE c.site = place AND c.id = fid AND drafts.is_away(place, c.target)) THEN
        RETURN '{"status": "invalid", "issues": {"field": "It links to a collection that is put away. Bring that back first."}}'; END IF;
      asked := jsonb_build_object('label', slot -> 'label') || asked;
    END IF;
  END IF;

  -- What an owner added, but for the field that names an entry. That one stays first, and the project's fields stay before the rest, in the project's order.
  IF make = 'order' THEN
    IF (SELECT jsonb_agg(f ORDER BY f) FROM jsonb_array_elements(asked -> 'fields') f) IS DISTINCT FROM (SELECT jsonb_agg(d -> 'id' ORDER BY d -> 'id') FROM jsonb_array_elements(about.definition -> 'fields') d
         JOIN drafts.collection_fields c ON c.site = place AND c.id = d ->> 'id' WHERE c.owner = 'site' AND c.id <> about.name_field) THEN
      RETURN '{"status": "invalid", "issues": {"fields": "Name each field that was added here once, but for the one that names an entry."}}'; END IF;
    fresh := (SELECT jsonb_agg(d.value ORDER BY o.nth NULLS FIRST, d.nth) FROM jsonb_array_elements(about.definition -> 'fields') WITH ORDINALITY d(value, nth)
      LEFT JOIN jsonb_array_elements_text(asked -> 'fields') WITH ORDINALITY o(id, nth) ON o.id = d.value ->> 'id');
    -- The order there is already needs no revision, which would make what a colleague is doing stale for nothing.
    IF fresh = about.definition -> 'fields' THEN RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', about.revision); END IF;
    INSERT INTO drafts.schema_revisions (site, collection, revision, definition, actor, operation, request) VALUES (place, what, about.revision + 1,
      jsonb_set(about.definition, '{fields}', fresh), who, attempt, asked);
    RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', about.revision + 1);
  END IF;

  issues := jsonb_strip_nulls(jsonb_build_object('label', drafts.label_issue(asked -> 'label'))
    || CASE WHEN asked ? 'plural' THEN jsonb_build_object('plural', drafts.label_issue(asked -> 'plural')) ELSE '{}' END
    || CASE WHEN make = 'collection' THEN jsonb_build_object('nameLabel', drafts.label_issue(asked -> 'nameLabel'),
      'seenBy', CASE WHEN coalesce(asked ->> 'seenBy', '') NOT IN ('everyone', 'owners') THEN 'Choose who can see these.' END,
      'keptBy', CASE WHEN coalesce(asked ->> 'keptBy', '') NOT IN ('creators', 'owners') THEN 'Choose who can add these.'
        WHEN asked ->> 'keptBy' = 'creators' AND asked ->> 'seenBy' = 'owners' THEN 'Someone who can add these can see them too.' END) ELSE '{}' END
    || CASE WHEN asked ? 'help' AND (length(asked ->> 'help') > 300 OR asked ->> 'help' ~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]') THEN '{"help": "Use one line of 300 characters or fewer."}'::jsonb ELSE '{}' END);
  IF issues <> '{}' THEN RETURN jsonb_build_object('status', 'invalid', 'issues', issues); END IF;

  -- Two things with one name can't be told apart, whichever ID each has. What is put away doesn't hold on to its name.
  IF make = 'collection' OR asked ? 'plural' THEN
    SELECT k INTO taken FROM unnest('{label,plural}'::text[]) k WHERE EXISTS (SELECT FROM drafts.collections c CROSS JOIN LATERAL drafts.newest(place, c.id) n
      WHERE c.site = place AND c.id IS DISTINCT FROM what AND NOT n.definition ? 'putAway' AND lower(asked ->> k) IN (lower(n.definition ->> 'label'), lower(n.definition ->> 'plural'))) LIMIT 1;
  ELSIF EXISTS (SELECT FROM jsonb_array_elements(about.definition -> 'fields') f WHERE f ->> 'id' IS DISTINCT FROM fid AND lower(f ->> 'label') = lower(asked ->> 'label')) THEN
    taken := 'label';
  END IF;
  IF taken IS NOT NULL THEN RETURN jsonb_build_object('status', 'invalid', 'issues', jsonb_build_object(taken, 'Something here has that name already.')); END IF;

  IF make = 'back' THEN RETURN drafts.bring_back(place, who, attempt, request, asked, about.revision, about.definition); END IF;

  IF make = 'collection' THEN
    IF asked ? 'id' THEN
      -- The site's code asks for it by this ID. The field that names an entry gets none that the code could mean by another.
      what := asked ->> 'id';
      IF what !~ '^[a-z][a-z0-9-]{0,62}$' OR drafts.id_used(place, what) THEN RETURN jsonb_build_object('status', 'invalid', 'issues', jsonb_build_object('id', format('The ID %s can’t be used here, so the site’s code has to use another one.', what))); END IF;
      taken := drafts.fields_issue(place, what, asked -> 'fields', ARRAY[lower(asked ->> 'nameLabel')]);
      IF taken IS NOT NULL THEN RETURN jsonb_build_object('status', 'invalid', 'issues', jsonb_build_object('fields', taken)); END IF;
      fid := drafts.fresh_id(place, left(what, 45) || '-name', 'name', ARRAY(SELECT x ->> 'id' FROM jsonb_array_elements(asked -> 'fields') x) || drafts.meant_ids(what) || what);
    ELSE
      what := drafts.fresh_id(place, asked ->> 'label', 'collection', drafts.meant_ids());
      fid := drafts.fresh_id(place, asked ->> 'nameLabel', 'name', drafts.meant_ids(what) || what);
    END IF;
    INSERT INTO drafts.collections (site, id, owner, name_field, seen_by, kept_by) VALUES (place, what, 'site', fid, asked ->> 'seenBy', asked ->> 'keptBy');
    INSERT INTO drafts.collection_fields (site, id, collection, owner, type, shared) VALUES (place, fid, what, 'site', 'text', true);
    FOR given IN SELECT x.value FROM jsonb_array_elements(coalesce(asked -> 'fields', '[]')) WITH ORDINALITY x(value, nth) ORDER BY x.nth LOOP PERFORM drafts.new_field(place, what, given ->> 'id', given ->> 'type', given ->> 'target', true); END LOOP;
    INSERT INTO drafts.schema_revisions (site, collection, revision, definition, actor, operation, request) VALUES (place, what, 1, jsonb_build_object('types', 'core@1',
      'label', asked -> 'label', 'plural', asked -> 'plural', 'fields', jsonb_build_array(jsonb_build_object('id', fid, 'label', asked -> 'nameLabel', 'type', 'text', 'display', 'title')) || (SELECT coalesce(jsonb_agg(x.value - 'target' ORDER BY x.nth), '[]') FROM jsonb_array_elements(coalesce(asked -> 'fields', '[]')) WITH ORDINALITY x(value, nth))), who, attempt, asked);
    RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', 1);
  END IF;

  IF make = 'label' THEN
    IF fid IS NOT NULL AND NOT EXISTS (SELECT FROM jsonb_array_elements(about.definition -> 'fields') f WHERE f ->> 'id' = fid) THEN
      RETURN '{"status": "invalid", "issues": {"field": "There is no such field here."}}'; END IF;
    IF fid IS NULL AND about.owner = 'project' OR EXISTS (SELECT FROM drafts.collection_fields f WHERE f.site = place AND f.id = fid AND f.owner = 'project') THEN
      RETURN '{"status": "invalid", "issues": {"label": "This came with the site’s project, so it can only be renamed there."}}'; END IF;
    INSERT INTO drafts.schema_revisions (site, collection, revision, definition, actor, operation, request) VALUES (place, what, about.revision + 1,
      CASE WHEN fid IS NULL THEN about.definition || jsonb_build_object('label', asked -> 'label', 'plural', asked -> 'plural')
        ELSE jsonb_set(about.definition, '{fields}', (SELECT jsonb_agg(CASE WHEN f.value ->> 'id' = fid THEN CASE WHEN asked ? 'help' THEN f.value - 'help' ELSE f.value END
            || jsonb_strip_nulls(jsonb_build_object('label', asked -> 'label', 'help', nullif(btrim(asked ->> 'help'), ''))) ELSE f.value END ORDER BY f.nth)
          FROM jsonb_array_elements(about.definition -> 'fields') WITH ORDINALITY f(value, nth))) END, who, attempt, asked);
    RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', about.revision + 1);
  END IF;

  IF asked ->> 'type' NOT IN ('text', 'long-text', 'date', 'choice', 'image', 'document', 'video') OR jsonb_typeof(asked -> 'type') <> 'string' THEN
    RETURN '{"status": "invalid", "issues": {"type": "Choose what this holds."}}'; END IF;
  IF (asked ->> 'type' = 'choice') <> drafts.can_target(place, asked ->> 'target') OR asked ->> 'type' <> 'choice' AND asked ? 'target' THEN
    RETURN '{"status": "invalid", "issues": {"target": "Choose what this links to."}}'; END IF;
  -- The project's own page design has no way to say that it is ready for one.
  IF asked ->> 'type' = 'image' AND about.owner = 'project' THEN RETURN '{"status": "invalid", "issues": {"type": "A picture field here comes only with the site’s project."}}'; END IF;
  IF asked ? 'ready' THEN
    SELECT f INTO slot FROM jsonb_array_elements(drafts.ready_fields(place)) f WHERE f ->> 'id' = asked ->> 'ready' AND f ->> 'type' = asked ->> 'type';
    IF NOT FOUND OR about.owner <> 'project' OR EXISTS (SELECT FROM drafts.collection_fields f WHERE f.site = place AND f.id = asked ->> 'ready') THEN
      RETURN '{"status": "invalid", "issues": {"ready": "The page design has no place for this, or has one already."}}'; END IF;
  END IF;
  fid := coalesce(slot ->> 'id', drafts.fresh_id(place, asked ->> 'label', 'field', drafts.meant_ids(what, asked ->> 'type', asked ->> 'target')));

  PERFORM drafts.hold_entries(place, what);
  PERFORM drafts.new_field(place, what, fid, asked ->> 'type', asked ->> 'target', everyone);
  INSERT INTO drafts.schema_revisions (site, collection, revision, definition, actor, operation, request) VALUES (place, what, about.revision + 1,
    jsonb_insert(about.definition, '{fields,-1}', jsonb_strip_nulls(jsonb_build_object('id', fid, 'label', asked -> 'label', 'type', asked -> 'type', 'help', nullif(btrim(asked ->> 'help'), ''))), true), who, attempt, asked);
  PERFORM drafts.open_field(place, what, fid, everyone);
  RETURN jsonb_build_object('status', 'saved', 'collection', what, 'revision', about.revision + 1, 'field', fid);
END;
$fn$;

-- Makes a collection, adds a field, changes a label, puts fields in order, or puts something away and brings it back. Answers {status, and collection, revision and field, or issues}. The
-- same request again gets the same answer and does nothing. Nothing else writes a site's structure.
--   {make: 'collection', label, plural, nameLabel, seenBy: 'everyone' | 'owners', keptBy: 'creators' | 'owners'}
--     With {id, fields: [{id, label, type, target?}]} it is one that the site's code asks for: it gets that ID, and fields with theirs
--   {make: 'field', collection, base, label, help?, type, target?, ready?, shared}
--   {make: 'fields', collection, base, fields: [{id, label, type, target?}]}: what the site's code asks for of one an owner made, with the IDs it has there
--   {make: 'label', collection, base, label, and plural, or field and help?}: without help it stays, and an empty one takes it away
--   {make: 'order', collection, base, fields}: every field an owner added there, but for the one that names an entry.
--     The order there is already is answered and not kept, so that request sent again later is asked anew
--   {make: 'away', collection, base, field}: one that an owner added, but not the one that names an entry
--   {make: 'away', collection, base, links}: a whole collection that an owner made, naming every field elsewhere that links to it. They go with it
--   {make: 'back', collection, base, and field or nothing, and label (and plural) if it needs another name}
CREATE OR REPLACE FUNCTION drafts.change_structure(place text, who text, attempt text, asked jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  said jsonb := drafts.decide_change(place, who, attempt, asked);
BEGIN
  IF said ->> 'status' <> 'saved' THEN
    INSERT INTO drafts.refused_saves (actor, site, operation, outcome) VALUES (who, place, attempt, said ->> 'status');
  END IF;
  RETURN said;
END;
$fn$;

-- The collections and fields someone has a use for: everything for an owner, and otherwise what they can read in an
-- entry now or would get in one that is made. What was put away is only told to an owner, apart from the rest: `away` has the collections, and in
-- each collection its fields. Nothing marks what was left out. `mark` changes when the answer does. Only an
-- owner gets revision numbers, because a number that jumps tells of a hidden field.
CREATE OR REPLACE FUNCTION drafts.read_schema(place text, who text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  WITH me AS (SELECT EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who) AS owns,
      EXISTS (SELECT FROM drafts.draft_creators c WHERE c.site = place AND c.actor = who AND (c.expires_at IS NULL OR c.expires_at > clock_timestamp())) AS creates,
      EXISTS (SELECT FROM drafts.members m WHERE m.site = place AND m.actor = who AND cardinality(m.jobs) > 0) AS works
  ), kinds AS (
    SELECT c.*, n.revision, n.definition, CASE WHEN c.owner = 'project' THEN me.creates ELSE me.owns OR me.creates AND c.kept_by = 'creators' END AND coalesce(p.part = 'pages', true) AS adds, p.part
    FROM me, drafts.collections c CROSS JOIN LATERAL drafts.newest(place, c.id) n LEFT JOIN drafts.site_parts p ON p.site = c.site AND p.collection = c.id WHERE c.site = place AND (me.owns OR NOT n.definition ? 'putAway')
  ), fields AS (
    SELECT f.* FROM me, drafts.collection_fields f JOIN kinds k ON k.id = f.collection WHERE f.site = place
      AND EXISTS (SELECT FROM jsonb_array_elements(k.definition -> 'fields') d WHERE d ->> 'id' = f.id) AND (me.owns
      OR me.works AND f.shared AND k.seen_by IS DISTINCT FROM 'owners' -- also before there is an entry
      OR k.adds AND f.shared AND k.owner = 'site'
      OR k.adds AND k.owner = 'project' AND f.id IN (SELECT unnest(c.granted) FROM drafts.draft_creators c WHERE c.site = place AND c.actor = who)
      OR f.id IN (SELECT g.field FROM drafts.draft_grants g WHERE g.site = place AND g.actor = who AND g.action = 'read' AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())))
  ), seen AS (
    SELECT k.owner, k.id, k.definition ? 'putAway' AS gone, jsonb_strip_nulls(jsonb_build_object('id', k.id, 'label', k.definition -> 'label', 'plural', k.definition -> 'plural', 'main', CASE WHEN k.owner = 'project' THEN true END, 'unused', CASE WHEN k.owner = 'project' AND drafts.stands_in(place, k.id) THEN true END, 'mayAdd', k.adds,
      'part', k.part, 'menus', k.definition -> 'menus', 'templates', (SELECT jsonb_agg(t.value || jsonb_build_object('fields', (SELECT coalesce(jsonb_agg(u.value ORDER BY u.nth), '[]') FROM jsonb_array_elements(t.value -> 'fields') WITH ORDINALITY u(value, nth) WHERE u.value #>> '{}' IN (SELECT f.id FROM fields f))) ORDER BY t.nth)
        FROM jsonb_array_elements(k.definition -> 'templates') WITH ORDINALITY t(value, nth)),
      'nameField', (SELECT f.id FROM fields f WHERE f.id = k.name_field),
      'owner', CASE WHEN me.owns THEN k.owner END, 'revision', CASE WHEN me.owns THEN k.revision END, 'seenBy', CASE WHEN me.owns THEN k.seen_by END, 'keptBy', CASE WHEN me.owns THEN k.kept_by END,
      'ready', CASE WHEN me.owns THEN (SELECT jsonb_agg(r.value ORDER BY r.nth) FROM jsonb_array_elements(k.definition -> 'ready') WITH ORDINALITY r(value, nth)
        WHERE NOT EXISTS (SELECT FROM drafts.collection_fields f WHERE f.site = place AND f.id = r.value ->> 'id')) END,
      'at', k.definition #> '{putAway,at}', 'entries', CASE WHEN k.definition ? 'putAway' THEN (SELECT count(*) FROM drafts.entry_collections e WHERE e.site = place AND e.collection = k.id) END,
      'away', CASE WHEN me.owns THEN (SELECT jsonb_agg((a.value - '{by,before}'::text[]) || jsonb_strip_nulls(jsonb_build_object('target', nullif(f.target, '_file'), 'owner', f.owner, 'shared', f.shared)) ORDER BY a.nth)
        FROM jsonb_array_elements(k.definition -> 'away') WITH ORDINALITY a(value, nth) JOIN drafts.collection_fields f ON f.site = place AND f.id = a.value ->> 'id') END,
      'fields', (SELECT jsonb_agg(CASE WHEN EXISTS (SELECT FROM fields o WHERE o.id = d.value ->> 'notBefore') THEN d.value ELSE d.value - 'notBefore' END || jsonb_strip_nulls(jsonb_build_object('target', CASE WHEN EXISTS (SELECT FROM fields t WHERE t.collection = f.target) THEN f.target END,
          'owner', CASE WHEN me.owns THEN f.owner END, 'shared', CASE WHEN me.owns THEN f.shared END)) ORDER BY d.nth)
        FROM jsonb_array_elements(k.definition -> 'fields') WITH ORDINALITY d(value, nth) JOIN fields f ON f.id = d.value ->> 'id'))) AS one
    FROM me, kinds k WHERE EXISTS (SELECT FROM fields f WHERE f.collection = k.id)
  ), said AS (SELECT jsonb_build_object('mayChange', me.owns, 'collections', coalesce((SELECT jsonb_agg(s.one ORDER BY s.owner, lower(s.one ->> 'label'), s.id) FROM seen s WHERE NOT s.gone), '[]'))
    || jsonb_strip_nulls(jsonb_build_object('away', (SELECT jsonb_agg(s.one ORDER BY lower(s.one ->> 'label'), s.id) FROM seen s WHERE s.gone))) AS all_ FROM me)
  SELECT all_ || jsonb_build_object('mark', md5(all_::text)) FROM said;
$fn$;

-- For one draft someone can open: its collection, the fields they can read there and what each link may hold. Null for
-- anything else. It is what an agent gets of a site's structure, and the same fields as read_schema has.
CREATE OR REPLACE FUNCTION drafts.read_entry_schema(place text, label text, who text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('collection', jsonb_build_object('id', e.collection, 'label', n.definition -> 'label'), 'fields', (
      SELECT jsonb_agg(CASE WHEN d.value ->> 'notBefore' = ANY (may.fields) THEN d.value ELSE d.value - 'notBefore' END || jsonb_strip_nulls(jsonb_build_object('choices', c.choices -> (d.value ->> 'id'))) ORDER BY d.nth)
      FROM jsonb_array_elements(n.definition -> 'fields') WITH ORDINALITY d(value, nth) WHERE d.value ->> 'id' = ANY (may.fields)))
  FROM drafts.entry_collections e CROSS JOIN LATERAL drafts.newest(place, e.collection) n
    CROSS JOIN LATERAL (SELECT drafts.granted_fields(place, label, who, 'read') AS fields OFFSET 0) may CROSS JOIN LATERAL drafts.link_choices(place, label, who) c
  WHERE e.site = place AND e.name = label AND cardinality(may.fields) > 0;
$fn$;

-- What an agent with a reach finds here: how far it goes, until when, and the collections in it with their fields, as its sponsor
-- has them in read_schema. `entries` says whether it was let in to all of a collection's entries or to some. Null for anyone else.
CREATE OR REPLACE FUNCTION drafts.agent_site(place text, who text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('agent', d.client, 'until', to_char(d.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'whole', r.whole, 'mayChange', r.saves, 'collections', coalesce((
      SELECT jsonb_agg((c.one - '{owner,revision,seenBy,keptBy,ready,menus,mayAdd,fields,away}'::text[]) || jsonb_build_object('mayAdd', k.every AND r.adds AND (c.one -> 'mayAdd')::boolean, 'entries', CASE WHEN k.every THEN 'all' ELSE 'some' END,
          'fields', (SELECT coalesce(jsonb_agg(CASE WHEN f.value ? 'target' AND (drafts.stands_in(place, f.value ->> 'target') OR NOT drafts.reaches_link(place, f.value ->> 'target', who)) THEN f.value - '{owner,shared,target}'::text[] ELSE f.value - '{owner,shared}'::text[] END ORDER BY f.nth), '[]')
            FROM jsonb_array_elements(c.one -> 'fields') WITH ORDINALITY f(value, nth) JOIN drafts.collection_fields x ON x.site = place AND x.id = f.value ->> 'id' WHERE x.shared OR r.private)) ORDER BY c.nth)
      FROM jsonb_array_elements(drafts.read_schema(place, d.sponsor) -> 'collections') WITH ORDINALITY c(one, nth)
        CROSS JOIN LATERAL (SELECT drafts.reaches_collection(place, c.one ->> 'id', who) AS every OFFSET 0) k
      WHERE NOT c.one ? 'unused' AND (k.every OR EXISTS (SELECT FROM drafts.agent_places p JOIN drafts.entry_collections e ON e.site = p.site AND e.name = p.name WHERE p.actor = who AND e.collection = c.one ->> 'id' AND drafts.reaches_entry(place, p.name, who)))), '[]'))
  FROM drafts.delegations d JOIN drafts.agent_reaches r ON r.actor = d.actor WHERE d.actor = who AND d.site = place AND d.expires_at > clock_timestamp();
$fn$;
-- What one draft it can read may hold, as read_entry_schema has it, with the pages that a menu there may go to.
CREATE OR REPLACE FUNCTION drafts.agent_schema(place text, label text, who text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT s || jsonb_build_object('fields', (SELECT jsonb_agg(CASE WHEN f.value ->> 'type' = 'menu' THEN f.value || jsonb_build_object('choices', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('value', e.name, 'label', drafts.entry_name(place, e.name)) ORDER BY drafts.entry_name(place, e.name), e.name), '[]')
      FROM drafts.entry_collections e JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection LEFT JOIN drafts.site_parts p ON p.site = c.site AND p.collection = c.id
      WHERE e.site = place AND (c.owner = 'project' OR p.part = 'pages') AND drafts.may_link(place, e.collection, e.name, who))) ELSE f.value END ORDER BY f.nth) FROM jsonb_array_elements(s -> 'fields') WITH ORDINALITY f(value, nth)))
  FROM drafts.read_entry_schema(place, label, who) s WHERE s IS NOT NULL;
$fn$;
-- The entries it can read, by title, 50 at a time: {entries: [{draftId, collection, title, revision}], more, mark}. With `words`, those
-- that have each of them in the title or in any text it can read there. `mark` is where the last one stands, and `after` is a mark it was
-- given: a place in the order and not an entry, so a change to that entry meanwhile loses nothing. Nothing tells of any other entry.
CREATE OR REPLACE FUNCTION drafts.agent_entries(place text, who text, what text, words text, after jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  RETURN (
    WITH held AS MATERIALIZED (
      SELECT e.name, e.collection, d.revision, d.body, coalesce(drafts.whole_part(place, e.collection), CASE jsonb_typeof(d.body -> c.name_field) WHEN 'string' THEN d.body ->> c.name_field ELSE '' END) AS title
      FROM drafts.entry_collections e JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection CROSS JOIN LATERAL drafts.load_draft(place, e.name, who) d
      WHERE e.site = place AND (what = '' OR e.collection = what)
    ), found AS (
      SELECT h.*, left(lower(h.title), 100) AS at_ FROM held h WHERE words = '' OR NOT EXISTS (
        SELECT FROM regexp_split_to_table(lower(words), '\s+') w WHERE w <> '' AND strpos(lower(h.title), w) = 0
          AND NOT EXISTS (SELECT FROM jsonb_path_query(h.body, 'strict $.**') t WHERE jsonb_typeof(t) = 'string' AND strpos(lower(t #>> '{}'), w) > 0))
    ), page AS (SELECT f.*, row_number() OVER (ORDER BY f.at_, f.name) AS n FROM found f WHERE after IS NULL OR (f.at_, f.name) > (after ->> 0, after ->> 1) ORDER BY f.at_, f.name LIMIT 51)
    SELECT jsonb_build_object('entries', coalesce(jsonb_agg(jsonb_build_object('draftId', p.name, 'collection', p.collection, 'title', p.title, 'revision', p.revision) ORDER BY p.n) FILTER (WHERE p.n <= 50), '[]'), 'more', count(*) > 50, 'mark', jsonb_agg(jsonb_build_array(p.at_, p.name)) FILTER (WHERE p.n = 50) -> 0)
    FROM page p);
END;
$fn$;
-- One draft as it can read it now: with its collection, its title, which fields it may save, and what each thing it links to is called. Null for any other.
CREATE OR REPLACE FUNCTION drafts.agent_entry(place text, label text, who text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('draftId', label, 'collection', e.collection, 'title', coalesce(drafts.whole_part(place, e.collection), CASE jsonb_typeof(d.body -> c.name_field) WHEN 'string' THEN d.body ->> c.name_field ELSE '' END),
    'revision', d.revision, 'fields', d.body, 'mayChange', to_jsonb(ARRAY(SELECT f FROM unnest(drafts.granted_fields(place, label, who, 'save')) f WHERE d.body ? f ORDER BY f COLLATE "C")),
    'names', (SELECT coalesce(jsonb_object_agg(x.id, x.called), '{}') FROM (
      SELECT t.id, coalesce(drafts.target_label(place, l.kind, t.id), drafts.entry_name(place, t.id)) AS called FROM drafts.link_fields l CROSS JOIN LATERAL drafts.linked(l.kind, d.body -> l.field) t(id) WHERE l.site = place AND d.body ? l.field AND t.id IS NOT NULL
      UNION SELECT t.id, drafts.entry_name(place, t.id) FROM drafts.collection_fields f CROSS JOIN LATERAL drafts.menu_entries(d.body -> f.id) t WHERE f.site = place AND f.type = 'menu' AND d.body ? f.id) x WHERE x.called IS NOT NULL))
  FROM drafts.load_draft(place, label, who) d JOIN drafts.entry_collections e ON e.site = place AND e.name = label JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection;
$fn$;
-- How many entries an agent has made in the last day. A program that goes wrong could fill the site, and nothing here can be removed.
-- Whoever asks waits until any other it is making is done, so it can't go past the limit by asking twice at once. A request that
-- made one already counts nothing, because repeating it makes no other.
CREATE OR REPLACE FUNCTION drafts.agent_made(place text, who text, attempt text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('agent makes', who)::text, 0));
  IF EXISTS (SELECT FROM drafts.create_requests r WHERE r.site = place AND r.actor = who AND r.operation = attempt) THEN RETURN 0; END IF;
  RETURN (SELECT count(DISTINCT s.name) FROM drafts.delegated_saves s WHERE s.actor = who AND s.site = place AND s.operation = 'create' AND s.outcome = '1' AND s.at > clock_timestamp() - interval '1 day');
END;
$fn$;

-- The entries whose draft links to this one now, in a field this person can read. Null if they can't read its name. It
-- never says that there are others.
CREATE OR REPLACE FUNCTION drafts.entry_uses(place text, label text, who text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.name, 'collection', u.collection, 'field', u.field, 'title', u.title) ORDER BY lower(u.title), u.name, u.field), '[]') FROM (
      SELECT m.name, x.collection, l.field, coalesce(drafts.whole_part(place, x.collection), CASE WHEN c.name_field = ANY (may.fields) THEN drafts.entry_name(place, m.name) END, '') AS title
      FROM (SELECT draft, revision, field, site, target FROM drafts.entry_links WHERE target = label UNION ALL SELECT draft, revision, field, site, target FROM drafts.menu_links WHERE target = label) l JOIN drafts.site_drafts m ON m.draft = l.draft AND m.site = place
        JOIN drafts.entry_collections x ON x.site = m.site AND x.name = m.name JOIN drafts.collections c ON c.site = x.site AND c.id = x.collection
        CROSS JOIN LATERAL (SELECT drafts.granted_fields(place, m.name, who, 'read') AS fields OFFSET 0) may
      -- What was put away isn't in any form, so there is nothing to look at.
      WHERE l.site = place AND l.target = label AND l.field <> ALL (drafts.away_fields(place, x.collection)) AND l.revision = (SELECT max(e.revision) FROM drafts.edits e WHERE e.draft = l.draft) AND l.field = ANY (may.fields)) u)
  FROM drafts.entry_collections e WHERE e.site = place AND e.name = label AND drafts.may_link(place, e.collection, label, who);
$fn$;

REVOKE ALL ON FUNCTION drafts.fresh_id, drafts.id_used, drafts.meant_ids, drafts.fields_issue, drafts.can_target, drafts.new_field, drafts.record_project, drafts.update_project, drafts.hold_entries, drafts.open_field, drafts.may_add, drafts.make_entry, drafts.create_entry, drafts.let_create, drafts.end_access, drafts.put_away, drafts.bring_back, drafts.decide_change, drafts.change_structure, drafts.read_schema, drafts.agent_made FROM PUBLIC;
GRANT EXECUTE ON FUNCTION drafts.change_structure, drafts.read_schema, drafts.agent_made TO wiblet_drafts;
