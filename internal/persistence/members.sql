-- Who was given access to a site by its owners, and what follows from it: which fields of which entries they get, now and
-- as entries are made. Run after draft.sql and before structure.sql, whose functions use it, as one transaction. Safe to
-- repeat. It creates what is absent, never alters a table, and by itself gives and takes no right.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- One row for each person an owner gave access here. It stays with no jobs when their access ends, and for an owner, whose
-- row in site_owners says so. Someone with access from before this, or from a local command, has no row and stays as they are.
CREATE TABLE IF NOT EXISTS drafts.members (
  site text NOT NULL CHECK (site <> ''),
  actor text NOT NULL CHECK (actor <> ''),
  jobs text[] NOT NULL CHECK (jobs IN ('{}', '{editor}', '{reviewer}', '{editor,reviewer}')),
  PRIMARY KEY (site, actor)
);

-- What someone was given here: 'editor', 'reviewer', or 'owner', which covers the others. Empty for nobody.
CREATE OR REPLACE FUNCTION drafts.jobs_of(place text, person text)
RETURNS text[] LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = person) THEN '{owner}'
    ELSE coalesce((SELECT m.jobs FROM drafts.members m WHERE m.site = place AND m.actor = person), '{}') END;
$fn$;
-- Everyone who gets what is made here from now on. Nobody until an owner first gives someone access. From then on the owners too.
CREATE OR REPLACE FUNCTION drafts.team(place text)
RETURNS TABLE (actor text, jobs text[]) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT p.actor, drafts.jobs_of(place, p.actor) FROM (
    SELECT m.actor FROM drafts.members m WHERE m.site = place
    UNION SELECT o.actor FROM drafts.site_owners o WHERE o.site = place AND EXISTS (SELECT FROM drafts.members m WHERE m.site = place)) p
  WHERE cardinality(drafts.jobs_of(place, p.actor)) > 0 AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = p.actor);
$fn$;
-- The one rule for what a job opens, in one entry or in all of them. An owner gets everything. What an owner keeps to the
-- owners, a field or a collection, is in nobody else's. A reviewer only reads.
CREATE OR REPLACE FUNCTION drafts.due(place text, held text[], label text DEFAULT NULL)
RETURNS TABLE (name text, action text, field text) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT e.name, a, f.id FROM drafts.entry_collections e JOIN drafts.collections c ON c.site = e.site AND c.id = e.collection
    JOIN drafts.collection_fields f ON f.site = c.site AND f.collection = c.id, unnest('{read,save}'::text[]) a
  WHERE e.site = place AND (label IS NULL OR e.name = label) AND ('owner' = ANY (held)
    OR cardinality(held) > 0 AND f.shared AND c.seen_by IS DISTINCT FROM 'owners' AND (a = 'read' OR 'editor' = ANY (held) AND c.kept_by IS DISTINCT FROM 'owners'));
$fn$;

-- Gives a new entry to the team, in the transaction that made it. That one shares the site's turn, so nobody joins or leaves meanwhile.
CREATE OR REPLACE FUNCTION drafts.share_entry(place text, label text)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$
  INSERT INTO drafts.draft_grants (site, name, actor, action, field)
    SELECT place, d.name, t.actor, d.action, d.field FROM drafts.team(place) t CROSS JOIN LATERAL drafts.due(place, t.jobs, label) d ON CONFLICT DO NOTHING;
$fn$;
-- The same for something that fields can link to, such as a picture added after the import. Call it in the transaction that
-- adds the row in link_targets. The team and every owner get it, on any site. Someone with access from before there were jobs
-- has no row in members. They go on as they were: whoever makes entries, or opens one and uses another of this kind, gets this one too, with
-- the same end. Otherwise they would lose sight of a field once a colleague puts it there. Someone whose access was taken away
-- has a row, so nothing reaches them, and neither does it reach an agent, which has only what it was lent.
CREATE OR REPLACE FUNCTION drafts.share_target(place text, what text, target text)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT pg_advisory_xact_lock_shared(drafts.structure_turn(place));
  INSERT INTO drafts.link_grants (site, kind, id, actor, expires_at)
    SELECT place, what, target, p.actor, CASE WHEN bool_and(p.ends IS NOT NULL) THEN max(p.ends) END FROM (
      SELECT t.actor, NULL::timestamptz AS ends FROM drafts.team(place) t
      UNION ALL SELECT o.actor, NULL FROM drafts.site_owners o WHERE o.site = place
      UNION ALL SELECT b.actor, b.expires_at FROM (SELECT c.actor, c.expires_at FROM drafts.draft_creators c WHERE c.site = place
        UNION ALL SELECT g.actor, g.expires_at FROM (SELECT DISTINCT l.actor, l.expires_at FROM drafts.link_grants l WHERE l.site = place AND l.kind = what) g -- each person once, however many there are
          WHERE EXISTS (SELECT FROM drafts.draft_grants d WHERE d.site = place AND d.actor = g.actor AND (d.expires_at IS NULL OR d.expires_at > clock_timestamp()))) b
        WHERE NOT EXISTS (SELECT FROM drafts.members m WHERE m.site = place AND m.actor = b.actor)
    ) p WHERE (p.ends IS NULL OR p.ends > clock_timestamp()) AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = p.actor)
    GROUP BY p.actor ON CONFLICT DO NOTHING;
$fn$;

-- Trusted membership/recovery transactions only, under the people turn.
-- Rooted descendants may be scoped. Independent scoped credentials keep
-- their original role ceilings. No browser session is involved in this check.
CREATE OR REPLACE FUNCTION drafts.end_owner_keys(place text, person text, boss text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  -- Demotion already removed the tenure. Recovery changes the credential revision.
  UPDATE drafts.site_owners o SET credentials_epoch=DEFAULT WHERE o.site=place AND o.actor=person;
  WITH over AS (UPDATE drafts.delegations d SET expires_at=clock_timestamp()
    WHERE d.site=place AND d.sponsor=person AND d.expires_at>clock_timestamp()
      AND (d.issuer IS NOT NULL OR EXISTS (SELECT FROM drafts.agent_reaches r WHERE r.actor=d.actor AND r.owner_v1))
    RETURNING d.actor)
    INSERT INTO drafts.delegation_events (actor, who, what) SELECT over.actor, boss, 'ended' FROM over;
END;
$fn$;
REVOKE ALL ON FUNCTION drafts.end_owner_keys FROM PUBLIC;


-- Makes these someone's jobs, and gives and takes exactly what follows, in every entry there is. '{}' ends their access:
-- the agents they let in end too, with `boss` on record. It decides nothing about who may ask. Before calling it, make what
-- that person has under way end first, by locking their sessions, and lock the site's destinations if it has any.
CREATE OR REPLACE FUNCTION drafts.give_jobs(place text, person text, wanted text[], boss text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
DECLARE
  first boolean;
  other record;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN RAISE EXCEPTION 'give_jobs requires READ COMMITTED'; END IF;
  IF EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = person) THEN RAISE EXCEPTION 'an agent has no job'; END IF;
  -- An entry or a field being made works out who gets it from what others have now. So that ends first, or starts after this.
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));
  first := NOT EXISTS (SELECT FROM drafts.members m WHERE m.site = place);
  IF 'owner' = ANY (wanted) THEN INSERT INTO drafts.site_owners (site, actor) VALUES (place, person) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM drafts.site_owners o WHERE o.site = place AND o.actor = person;
    -- A demotion permanently ends Full Owner even when the sponsor remains an editor.
    -- Removal below ends every key, and records each end once.
    IF cardinality(wanted) > 0 THEN
      PERFORM drafts.end_owner_keys(place, person, boss);
    END IF;
  END IF;
  INSERT INTO drafts.members (site, actor, jobs) VALUES (place, person, CASE WHEN 'owner' = ANY (wanted) THEN '{}' ELSE wanted END)
    ON CONFLICT (site, actor) DO UPDATE SET jobs = excluded.jobs;

  IF cardinality(wanted) = 0 THEN
    PERFORM drafts.end_access(place, person);
    WITH over AS (UPDATE drafts.delegations d SET expires_at = clock_timestamp() WHERE d.site = place AND d.sponsor = person AND d.expires_at > clock_timestamp() RETURNING d.actor)
      INSERT INTO drafts.delegation_events (actor, who, what) SELECT over.actor, boss, 'ended' FROM over;
    DELETE FROM drafts.link_grants g WHERE g.site = place AND g.actor = person;
    DELETE FROM drafts.draft_creators c WHERE c.site = place AND c.actor = person;
    RETURN;
  END IF;
  IF 'reviewer' = ALL (wanted) THEN DELETE FROM drafts.draft_creators c WHERE c.site = place AND c.actor = person; ELSE PERFORM drafts.let_create(place, person); END IF;
  PERFORM 1 FROM drafts.drafts d JOIN drafts.site_drafts m ON m.draft = d.id WHERE m.site = place ORDER BY d.id FOR UPDATE OF d; -- as end_access does
  DELETE FROM drafts.draft_grants g WHERE g.site = place AND g.actor = person
    AND NOT EXISTS (SELECT FROM drafts.due(place, wanted) d WHERE d.name = g.name AND d.action = g.action AND d.field = g.field);
  -- The first time an owner gives someone access, the owners get what others had made until then as well.
  FOR other IN SELECT person AS actor, wanted AS jobs UNION ALL SELECT t.actor, t.jobs FROM drafts.team(place) t WHERE first AND t.actor <> person LOOP
    INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT place, d.name, other.actor, d.action, d.field FROM drafts.due(place, other.jobs) d
      ON CONFLICT (site, name, actor, action, field) DO UPDATE SET expires_at = NULL WHERE draft_grants.expires_at IS NOT NULL;
    INSERT INTO drafts.link_grants (site, kind, id, actor) SELECT t.site, t.kind, t.id, other.actor FROM drafts.link_targets t WHERE t.site = place ORDER BY t.kind, t.id
      ON CONFLICT (site, kind, id, actor) DO UPDATE SET expires_at = NULL WHERE link_grants.expires_at IS NOT NULL;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION drafts.jobs_of, drafts.team, drafts.due, drafts.share_entry, drafts.share_target, drafts.give_jobs FROM PUBLIC;
