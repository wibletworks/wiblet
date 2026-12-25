-- What people and agents did to one exhibition, and who signed in, for an owner of the site. Setup runs this after
-- internal/persistence/draft.sql and the identity tables, as one transaction. Safe to repeat.
SELECT set_config('lock_timeout', '8s', true); -- The trigger waits for saves under way, as draft setup does.
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- When each edit was stored. An edit made before this table existed has no row, and its time is unknown.
CREATE TABLE IF NOT EXISTS drafts.edit_times (
  draft text NOT NULL,
  revision bigint NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (draft, revision),
  FOREIGN KEY (draft, revision) REFERENCES drafts.edits(draft, revision)
);
-- In the edit's own transaction, and with its owner's rights, so the server's login can't choose a time.
CREATE OR REPLACE FUNCTION drafts.time_edit() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  INSERT INTO drafts.edit_times (draft, revision) VALUES (NEW.draft, NEW.revision);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION drafts.time_edit FROM PUBLIC;
CREATE OR REPLACE TRIGGER time_edit AFTER INSERT ON drafts.edits
  FOR EACH ROW EXECUTE FUNCTION drafts.time_edit();

-- Every save by a person that was answered with a refusal. Never what it held. An agent's are in delegated_saves.
-- The name is what was asked for, whether or not there is such a draft, so refusing takes the same work for both.
CREATE TABLE IF NOT EXISTS drafts.refused_saves (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL CHECK (actor <> ''),
  site text NOT NULL,
  name text,
  operation text,
  outcome text NOT NULL CHECK (outcome IN ('denied', 'stale', 'mismatch', 'invalid', 'missing'))
);
CREATE OR REPLACE FUNCTION drafts.keep_activity() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'the record of what people did cannot change';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_activity BEFORE UPDATE OR DELETE OR TRUNCATE ON drafts.edit_times
  FOR EACH STATEMENT EXECUTE FUNCTION drafts.keep_activity();
CREATE OR REPLACE TRIGGER keep_activity BEFORE UPDATE OR DELETE OR TRUNCATE ON drafts.refused_saves
  FOR EACH STATEMENT EXECUTE FUNCTION drafts.keep_activity();

-- The newest 100, or the 100 before the one named. Null unless this person owns the site and may see
-- something of that exhibition: one answer for hidden and absent. It holds no value and no field name.
-- A refused link or value is only 'invalid' here, because save_draft's own word for it names the field.
CREATE OR REPLACE FUNCTION drafts.read_activity(place text, label text, who text, before text)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF NOT EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who)
     OR cardinality(drafts.granted_fields(place, label, who, 'read')) = 0 THEN RETURN NULL; END IF;
  RETURN (
    WITH did (source, id, at, person, agent, what, revision, reason, operation) AS (
      SELECT 'edit', e.revision, t.at, e.actor, NULL, 'saved', e.revision, NULL, e.operation
        FROM drafts.site_drafts m JOIN drafts.edits e ON e.draft = m.draft
        LEFT JOIN drafts.edit_times t ON t.draft = e.draft AND t.revision = e.revision
        WHERE m.site = place AND m.name = label AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = e.actor)
      UNION ALL
      SELECT 'refusal', r.id, r.at, r.actor, NULL, 'refused', NULL, r.outcome, r.operation
        FROM drafts.refused_saves r WHERE r.site = place AND r.name = label
      UNION ALL
      -- An agent's repeat gets its first answer again and stores nothing.
      SELECT 'agent', s.id, s.at, d.sponsor, s.actor,
          CASE WHEN s.outcome !~ '^\d+$' THEN 'refused' WHEN row_number() OVER (PARTITION BY s.actor, s.operation, s.outcome ORDER BY s.id) = 1 THEN 'saved' ELSE 'repeated' END,
          CASE WHEN s.outcome ~ '^\d+$' THEN s.outcome::bigint END,
          CASE WHEN s.outcome ~ '^(link|type|taken) ' THEN 'invalid' WHEN s.outcome !~ '^\d+$' THEN s.outcome END, s.operation
        FROM drafts.delegated_saves s JOIN drafts.delegations d ON d.actor = s.actor WHERE s.site = place AND s.name = label
      UNION ALL
      SELECT 'event', v.id, v.at, v.who, v.actor, v.what, NULL, NULL, NULL
        FROM drafts.delegation_events v JOIN drafts.delegations d ON d.actor = v.actor
        WHERE d.site = place AND EXISTS (SELECT FROM drafts.draft_grants g WHERE g.site = place AND g.name = label AND g.actor = v.actor AND g.action = 'save') -- not one that may only choose it
    ), page AS (
      -- The mark orders the list. It ends in a hash, since a count would tell of work on other exhibitions.
      SELECT coalesce(to_char(d.at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS'), '0' || lpad(d.id::text, 19, '0')) || '-' || left(md5(d.source || d.id), 8) COLLATE "C" AS mark, d.* FROM did d
    ), newest AS (
      SELECT p.*, row_number() OVER (ORDER BY p.mark DESC) AS n FROM page p WHERE before IS NULL OR p.mark < before ORDER BY p.mark DESC LIMIT 101
    )
    SELECT json_build_object('more', count(*) > 100, 'activity', coalesce(json_agg(json_strip_nulls(json_build_object(
        'id', n.mark, 'at', to_char(n.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'what', n.what, 'revision', n.revision, 'reason', n.reason,
        -- The sender chose it, so pass on only what looks like an ID.
        'operation', CASE WHEN n.operation ~ '^[A-Za-z0-9._:-]{1,100}$' THEN n.operation END,
        'person', json_build_object('id', n.person, 'name', (SELECT u.name FROM identity."user" u WHERE u.id = n.person)),
        'agent', CASE WHEN n.agent IS NOT NULL THEN json_build_object('id', n.agent, 'client', (SELECT d.client FROM drafts.delegations d WHERE d.actor = n.agent)) END
      )) ORDER BY n.mark DESC) FILTER (WHERE n.n <= 100), '[]')) FROM newest n);
END;
$fn$;

-- When each entry of a collection last changed in something this person may read, for a list of them. A change to anything
-- else leaves no trace, not even its time. Who did it is told to an owner of the site, who can read all that was done to one,
-- and to whoever did it. An edit from before times were kept has none, and an entry that nobody filled in yet has no row.
CREATE OR REPLACE FUNCTION drafts.last_changes(place text, kind text, who text)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  owns boolean := EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who);
BEGIN
  RETURN (
    WITH may AS MATERIALIZED (
      SELECT m.name, m.draft, drafts.granted_fields(place, m.name, who, 'read') AS fields
        FROM drafts.entry_collections e JOIN drafts.site_drafts m ON m.site = e.site AND m.name = e.name
        WHERE e.site = place AND e.collection = kind AND NOT drafts.is_away(place, kind) AND e.name IN (SELECT g.name FROM drafts.draft_grants g WHERE g.site = place AND g.actor = who AND g.action = 'read')
    )
    SELECT coalesce(json_object_agg(m.name, json_strip_nulls(json_build_object('at', to_char(last.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'by', CASE WHEN owns OR p.person = who THEN (SELECT u.name FROM identity."user" u WHERE u.id = p.person) END, 'mine', CASE WHEN p.person = who THEN true END,
        'agent', CASE WHEN owns OR p.person = who THEN last.client END)) ORDER BY m.name), '{}')
    FROM may m CROSS JOIN LATERAL (
      SELECT e.actor, t.at, d.sponsor, d.client FROM drafts.edits e
        LEFT JOIN drafts.edits was ON was.draft = e.draft AND was.revision = e.revision - 1
        LEFT JOIN drafts.edit_times t ON t.draft = e.draft AND t.revision = e.revision
        LEFT JOIN drafts.delegations d ON d.actor = e.actor
        WHERE e.draft = m.draft
          -- A field that came later is in the next edit with nothing in it, which is no change.
          AND (SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(e.body) f WHERE f.key = ANY (m.fields) AND f.value <> 'null')
            IS DISTINCT FROM (SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(was.body) f WHERE f.key = ANY (m.fields) AND f.value <> 'null')
        ORDER BY e.revision DESC LIMIT 1
    ) last CROSS JOIN LATERAL (SELECT coalesce(last.sponsor, last.actor) AS person) p);
END;
$fn$;

-- The same for the whole site, for an owner: what people and agents did in every entry this owner may open, and what became of each
-- agent. `only_` is '' for everyone, 'agents', or one agent's ID. An act says which entry it was in. What an agent was refused is
-- there without one if this owner can't open it or there is none, and the two look alike. Making an entry is 'added'.
CREATE OR REPLACE FUNCTION drafts.read_site_activity(place text, who text, only_ text, before text)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF NOT EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who) THEN RETURN NULL; END IF;
  RETURN (
    WITH open AS MATERIALIZED ( -- the entry's name is never out of sight because of a link, so seeing that is enough
      SELECT m.name, m.draft, x.collection, x.titled FROM drafts.site_drafts m
        LEFT JOIN LATERAL (SELECT e.collection, EXISTS (SELECT FROM drafts.draft_grants g JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection AND c.name_field = g.field
          WHERE g.site = place AND g.name = m.name AND g.actor = who AND g.action = 'read' AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())) AS titled FROM drafts.entry_collections e WHERE e.site = place AND e.name = m.name) x ON true
      WHERE m.site = place AND CASE WHEN x.titled THEN true ELSE cardinality(drafts.granted_fields(place, m.name, who, 'read')) > 0 END
    ), did (source, id, name, at, person, agent, what, revision, reason, operation, until) AS (
      SELECT 'edit', e.revision, m.name, t.at, e.actor, NULL, CASE WHEN e.revision = 1 AND e.operation = 'create' THEN 'added' ELSE 'saved' END, e.revision, NULL, nullif(e.operation, 'create'), NULL::timestamptz
        FROM open m JOIN drafts.edits e ON e.draft = m.draft LEFT JOIN drafts.edit_times t ON t.draft = e.draft AND t.revision = e.revision
        WHERE only_ = '' AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = e.actor)
      UNION ALL
      SELECT 'refusal', r.id, r.name, r.at, r.actor, NULL, 'refused', NULL, r.outcome, r.operation, NULL
        FROM drafts.refused_saves r WHERE only_ = '' AND r.site = place AND r.name IN (SELECT o.name FROM open o)
      UNION ALL
      SELECT * FROM (SELECT 'agent', s.id, s.name, s.at, d.sponsor, s.actor AS agent,
          CASE WHEN s.outcome !~ '^\d+$' THEN 'refused' WHEN row_number() OVER (PARTITION BY s.actor, s.name, s.operation, s.outcome ORDER BY s.id) > 1 THEN 'repeated' WHEN s.outcome = '1' AND s.operation = 'create' THEN 'added' ELSE 'saved' END AS what,
          CASE WHEN s.outcome ~ '^\d+$' THEN s.outcome::bigint END,
          CASE WHEN s.outcome ~ '^(link|type|taken) ' THEN 'invalid' WHEN s.outcome !~ '^\d+$' THEN s.outcome END, nullif(s.operation, 'create'), NULL::timestamptz
        FROM drafts.delegated_saves s JOIN drafts.delegations d ON d.actor = s.actor WHERE d.site = place AND s.site = place AND (only_ IN ('', 'agents') OR s.actor = only_)) a
        WHERE a.what = 'refused' OR a.name IN (SELECT o.name FROM open o)
      UNION ALL
      SELECT 'event', v.id, NULL, v.at, v.who, v.actor, v.what, NULL, NULL, NULL, NULL
        FROM drafts.delegation_events v JOIN drafts.delegations d ON d.actor = v.actor WHERE d.site = place AND (only_ IN ('', 'agents') OR v.actor = only_)
      UNION ALL
      SELECT 'renewal', r.id, NULL, r.at, r.who, r.actor, 'renewed', NULL, NULL, NULL, r.expires_at
        FROM drafts.agent_renewals r JOIN drafts.delegations d ON d.actor = r.actor WHERE d.site = place AND (only_ IN ('', 'agents') OR r.actor = only_)
    ), page AS (
      SELECT coalesce(to_char(d.at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS'), '0' || lpad(d.id::text, 19, '0')) || '-' || left(md5(d.source || d.id || coalesce(d.name, '')), 8) COLLATE "C" AS mark, d.* FROM did d
    ), newest AS (
      SELECT p.*, row_number() OVER (ORDER BY p.mark DESC) AS n FROM page p WHERE before IS NULL OR p.mark < before ORDER BY p.mark DESC LIMIT 101
    )
    SELECT json_build_object('more', count(*) > 100, 'activity', coalesce(json_agg(json_strip_nulls(json_build_object(
        'id', n.mark, 'at', to_char(n.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'what', n.what, 'revision', n.revision, 'reason', n.reason,
        'operation', CASE WHEN n.operation ~ '^[A-Za-z0-9._:-]{1,100}$' THEN n.operation END, 'until', to_char(n.until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'entry', CASE WHEN o.name IS NOT NULL THEN json_build_object('id', o.name, 'collection', o.collection, 'title', coalesce(drafts.whole_part(place, o.collection), CASE WHEN o.titled THEN drafts.entry_name(place, o.name) END, '')) END,
        'person', json_build_object('id', n.person, 'name', (SELECT u.name FROM identity."user" u WHERE u.id = n.person)),
        'agent', CASE WHEN n.agent IS NOT NULL THEN json_build_object('id', n.agent, 'client', (SELECT d.client FROM drafts.delegations d WHERE d.actor = n.agent)) END
      )) ORDER BY n.mark DESC) FILTER (WHERE n.n <= 100), '[]')) FROM newest n LEFT JOIN open o ON o.name = n.name);
END;
$fn$;

-- list_agents, which decides who sees which, with who issued each one and what it was lent. An
-- exhibition, field or choice this person may not see is left out, and nothing marks that it was. One with a reach has that in
-- its place, by the ID of each collection and the ID and title of each entry. `lastUsed` is there once it has come with its token.
-- One from before that was kept has the time of its last stored save there, until it comes again. A refused one doesn't count: a token that has ended can cause those.
CREATE OR REPLACE FUNCTION drafts.lent_agents(place text, who text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('owner', EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who), 'agents', coalesce(json_agg(a.one || jsonb_build_object(
      'by', coalesce((SELECT u.name FROM drafts.delegations d JOIN identity."user" u ON u.id = d.sponsor WHERE d.actor = a.one ->> 'id'), ''),
      'lent', coalesce((SELECT jsonb_agg(jsonb_build_object('draftId', l.name, 'fields', l.fields) ORDER BY l.name) FROM (
        SELECT g.name, jsonb_agg(g.field ORDER BY g.field) AS fields FROM drafts.draft_grants g
        WHERE g.site = place AND g.actor = a.one ->> 'id' AND g.action = 'save' AND g.field = ANY (drafts.granted_fields(place, g.name, who, 'read')) GROUP BY g.name) l), '[]'),
      'choices', coalesce((SELECT jsonb_agg(t.label ORDER BY t.label, t.id) FROM (
        SELECT i.kind, i.id, drafts.target_label(place, i.kind, i.id) AS label FROM drafts.link_grants g JOIN drafts.link_targets i ON i.site = g.site AND i.kind = g.kind AND i.id = g.id WHERE g.site = place AND g.actor = a.one ->> 'id'
        UNION ALL SELECT e.collection, e.name, drafts.entry_name(place, e.name) FROM drafts.draft_grants g JOIN drafts.entry_collections e ON e.site = g.site AND e.name = g.name
          WHERE g.site = place AND g.actor = a.one ->> 'id' AND g.action = 'read' AND NOT EXISTS (SELECT FROM drafts.draft_grants s WHERE s.site = g.site AND s.name = g.name AND s.actor = g.actor AND s.action = 'save')) t
        WHERE drafts.may_link(place, t.kind, t.id, who)), '[]'))
      || coalesce((SELECT jsonb_build_object('reach', jsonb_build_object('whole', r.whole, 'saves', r.saves, 'adds', r.adds, 'private', r.private,
          'collections', (SELECT coalesce(jsonb_agg(p.collection ORDER BY p.collection), '[]') FROM drafts.agent_places p JOIN drafts.collections c ON c.site = p.site AND c.id = p.collection
            WHERE p.actor = r.actor AND (c.seen_by IS DISTINCT FROM 'owners' OR EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who))),
          'entries', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.name, 'title', coalesce(drafts.entry_name(place, p.name), '')) ORDER BY p.name), '[]') FROM drafts.agent_places p JOIN drafts.entry_collections e ON e.site = p.site AND e.name = p.name
            WHERE p.actor = r.actor AND drafts.may_link(place, e.collection, p.name, who)))) FROM drafts.agent_reaches r WHERE r.actor = a.one ->> 'id'), '{}')
      || (SELECT CASE WHEN u.at IS NULL THEN '{}' ELSE jsonb_build_object('lastUsed', to_char(u.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) END
        FROM (SELECT coalesce((SELECT l.last_at FROM drafts.agent_uses l WHERE l.actor = a.one ->> 'id'), (SELECT max(s.at) FROM drafts.delegated_saves s WHERE s.actor = a.one ->> 'id' AND s.outcome ~ '^\d+$')) AS at) u) ORDER BY a.nth), '[]'))
  FROM jsonb_array_elements(drafts.list_agents(place, who)::jsonb) WITH ORDINALITY a(one, nth);
$fn$;

-- Which requests let an agent in. A browser may send one twice by itself, and each would make an agent.
CREATE TABLE IF NOT EXISTS drafts.issue_requests (
  site text NOT NULL,
  actor text NOT NULL,
  operation text NOT NULL,
  agent text NOT NULL REFERENCES drafts.delegations(actor),
  PRIMARY KEY (site, actor, operation)
);
-- False if this person's request already let one in. Then the caller must undo what it just did. It waits
-- for the same request already under way.
CREATE OR REPLACE FUNCTION drafts.claim_issue(place text, who text, attempt text, agent text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
BEGIN
  INSERT INTO drafts.issue_requests VALUES (place, who, attempt, agent) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$fn$;

-- Which requests made an exhibition. A browser may send one twice by itself, and a person may ask again after
-- a lost answer. The title each asked for is the exhibition's first edit, so it isn't here.
CREATE TABLE IF NOT EXISTS drafts.create_requests (
  site text NOT NULL,
  actor text NOT NULL,
  operation text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (site, actor, operation),
  FOREIGN KEY (site, name) REFERENCES drafts.site_drafts(site, name)
);
CREATE OR REPLACE TRIGGER keep_activity BEFORE UPDATE OR DELETE OR TRUNCATE ON drafts.create_requests
  FOR EACH STATEMENT EXECUTE FUNCTION drafts.keep_activity();
-- create_entry, once for each request: 'new ' or 'again ' and the name, 'mismatch' if it was for another collection,
-- or null if this person may not create one now. A repeat needs that right too, as the repeat of a save does.
DROP FUNCTION IF EXISTS drafts.create_once(text, text, text); -- it made exhibitions only
CREATE OR REPLACE FUNCTION drafts.create_once(place text, who text, attempt text, what text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  made text;
BEGIN
  -- The same request twice at once takes turns here until the first one's transaction ends.
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('create', place, who, attempt)::text, 0));
  SELECT r.name INTO made FROM drafts.create_requests r WHERE r.site = place AND r.actor = who AND r.operation = attempt;
  IF FOUND THEN
    PERFORM pg_advisory_xact_lock_shared(drafts.structure_turn(place)); -- before the row that lets them, as when it is new
    IF NOT drafts.may_add(place, who, what) THEN RETURN NULL; END IF;
    RETURN CASE WHEN EXISTS (SELECT FROM drafts.entry_collections e JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection
      WHERE e.site = place AND e.name = made AND CASE WHEN what IS NULL THEN c.owner <> 'project' ELSE c.id <> what END) THEN 'mismatch' ELSE 'again ' || made END;
  END IF;
  made := drafts.create_entry(place, who, what);
  IF made IS NOT NULL THEN INSERT INTO drafts.create_requests VALUES (place, who, attempt, made); END IF;
  RETURN 'new ' || made;
END;
$fn$;

-- When a person's session began, and when one ended before its time. Never which session, or anything that proves it.
CREATE TABLE IF NOT EXISTS drafts.sign_ins (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL CHECK (actor <> ''),
  what text NOT NULL CHECK (what IN ('signed-in', 'signed-out', 'ended', 'removed'))
);
CREATE OR REPLACE TRIGGER keep_activity BEFORE UPDATE OR DELETE OR TRUNCATE ON drafts.sign_ins
  FOR EACH STATEMENT EXECUTE FUNCTION drafts.keep_activity();
-- In the session's own transaction, so neither happens without the other. The operator and an owner say so when they end one,
-- in src/sessions.ts and src/people.sql. Otherwise the accounts login ends a live session only when its person signs out, here
-- or everywhere else. Anything else was done to the table by hand.
CREATE OR REPLACE FUNCTION drafts.record_session() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO drafts.sign_ins (actor, what) VALUES (NEW."userId", 'signed-in');
  ELSIF OLD."expiresAt" > clock_timestamp() AND (TG_OP = 'DELETE' OR NEW."expiresAt" <= clock_timestamp()) THEN
    INSERT INTO drafts.sign_ins (actor, what) VALUES (OLD."userId", CASE WHEN current_setting('wiblet.ending', true) IN ('operator', 'owner') THEN 'ended'
      WHEN session_user = 'wiblet_identity' THEN 'signed-out' ELSE 'removed' END);
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION drafts.record_session FROM PUBLIC;
CREATE OR REPLACE TRIGGER record_session AFTER INSERT OR UPDATE OF "expiresAt" OR DELETE ON identity.session
  FOR EACH ROW EXECUTE FUNCTION drafts.record_session();
-- Everyone's, the newest 100 or the 100 before one. It asks nothing about who is reading, so no login may call it.
CREATE OR REPLACE FUNCTION drafts.sign_in_page(before bigint)
RETURNS json LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('more', count(*) > 100, 'signIns', coalesce(json_agg(json_build_object(
      'id', n.id, 'at', to_char(n.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'what', n.what,
      'person', json_strip_nulls(json_build_object('id', n.actor, 'name', (SELECT u.name FROM identity."user" u WHERE u.id = n.actor)))
    ) ORDER BY n.id DESC) FILTER (WHERE n.n <= 100), '[]'))
  FROM (SELECT s.*, row_number() OVER (ORDER BY s.id DESC) AS n FROM drafts.sign_ins s WHERE before IS NULL OR s.id < before ORDER BY s.id DESC LIMIT 101) n;
$fn$;
-- Null unless this person owns the site. An installation, which can be without one, asks its own function instead.
CREATE OR REPLACE FUNCTION drafts.read_sign_ins(place text, who text, before bigint)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who) THEN drafts.sign_in_page(before) END;
$fn$;

REVOKE ALL ON FUNCTION drafts.read_activity, drafts.read_site_activity, drafts.last_changes, drafts.lent_agents, drafts.claim_issue, drafts.create_once, drafts.sign_in_page, drafts.read_sign_ins FROM PUBLIC;
GRANT EXECUTE ON FUNCTION drafts.read_activity, drafts.read_site_activity, drafts.last_changes, drafts.lent_agents, drafts.claim_issue, drafts.create_once, drafts.read_sign_ins TO wiblet_drafts;
GRANT INSERT ON drafts.refused_saves TO wiblet_drafts;
