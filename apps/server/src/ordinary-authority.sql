-- For ordinary plugins on a private Test stage, kept outside that stage: how far its signed record goes, which plugins an owner lets
-- run now, and who may use them. An administrator installs this once in the management database, after ordinary setup:
-- docs/plugins/ordinary-workflow.md. An owner's change holds PEOPLE_TURN and their session. A use holds
-- the session or the agent's key, and never PEOPLE_TURN. No record of a plugin is ever here.
BEGIN;
-- One Test database. `turn` counts the changes to the two tables below, so that a management database that went back in time shows.
CREATE TABLE installation.plugin_stages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  installation text NOT NULL, site text NOT NULL, database_id uuid NOT NULL,
  number bigint NOT NULL DEFAULT 0, head text NOT NULL DEFAULT repeat('0', 64) CHECK (head ~ '^[0-9a-f]{64}$'), binding bigint NOT NULL DEFAULT 0,
  doubt text[] NOT NULL DEFAULT '{}', withdrawn text[] NOT NULL DEFAULT '{}',
  -- The withdrawals that came with a step. These never leave the list. One that was only sent may, if Test refused it.
  settled text[] NOT NULL DEFAULT '{}', turn bigint NOT NULL DEFAULT 0,
  UNIQUE (installation, site, database_id)
);
-- The stage's own yes, for one exact package and its operations. It counts only while the owner who gave it still is one.
CREATE TABLE installation.plugin_allowances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stage bigint NOT NULL REFERENCES installation.plugin_stages,
  publisher text NOT NULL, plugin text NOT NULL, version text NOT NULL, digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'), instance uuid NOT NULL,
  operations text[] NOT NULL CHECK (cardinality(operations) > 0), sponsor text NOT NULL, epoch text NOT NULL,
  created timestamptz NOT NULL DEFAULT clock_timestamp(), ended timestamptz, ended_by text, CHECK ((ended IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX one_plugin_allowance ON installation.plugin_allowances (stage, plugin) WHERE ended IS NULL;
-- One person or agent, for one exact package. Another version needs another grant.
CREATE TABLE installation.plugin_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stage bigint NOT NULL REFERENCES installation.plugin_stages,
  plugin text NOT NULL, instance uuid NOT NULL, digest text NOT NULL, actor text NOT NULL, kind text NOT NULL CHECK (kind IN ('person', 'agent')),
  rights text[] NOT NULL CHECK (cardinality(rights) > 0 AND rights <@ ARRAY['read', 'handle', 'export', 'delete']), personal boolean NOT NULL,
  sponsor text NOT NULL, epoch text NOT NULL, created timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
  ended timestamptz, ended_by text, CHECK ((ended IS NULL) = (ended_by IS NULL)),
  CHECK (expires > created AND expires <= created + interval '30 days 1 minute')
);
CREATE UNIQUE INDEX one_plugin_grant ON installation.plugin_grants (stage, plugin, actor) WHERE ended IS NULL;
-- Each answer that was given, without what was in it.
CREATE TABLE installation.plugin_uses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, grant_id uuid NOT NULL REFERENCES installation.plugin_grants,
  operation text NOT NULL CHECK (length(operation) <= 125),
  -- A held read has one, and no other read can have the same.
  once text UNIQUE CHECK (once ~ '^[A-Za-z0-9_-]{24}$'), at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION installation.keep_plugin_line() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME <> 'plugin_uses' THEN
    IF to_jsonb(OLD)->>'ended' IS NULL AND to_jsonb(NEW)->>'ended' IS NOT NULL
      AND to_jsonb(NEW) - 'ended' - 'ended_by' = to_jsonb(OLD) - 'ended' - 'ended_by' THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'this can only be ended';
END;
$fn$;
CREATE TRIGGER keep_allowance BEFORE UPDATE OR DELETE ON installation.plugin_allowances FOR EACH ROW EXECUTE FUNCTION installation.keep_plugin_line();
CREATE TRIGGER keep_grant BEFORE UPDATE OR DELETE ON installation.plugin_grants FOR EACH ROW EXECUTE FUNCTION installation.keep_plugin_line();
CREATE TRIGGER keep_use BEFORE UPDATE OR DELETE ON installation.plugin_uses FOR EACH ROW EXECUTE FUNCTION installation.keep_plugin_line();

-- This installation's own site, or nothing.
CREATE FUNCTION installation.plugin_stage(scope jsonb) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT s.id FROM installation.plugin_stages s JOIN installation.installation i ON i.id::text = s.installation
    WHERE scope->>'stage' = 'test' AND scope->>'site' = installation.site() AND s.site = scope->>'site'
      AND s.installation = scope->>'installation' AND s.database_id::text = scope->>'database'
$fn$;

-- The witness. Test, its Bridge's folder and the admin's folder can all be put back together, and this still knows better.
CREATE FUNCTION installation.read_plugin_witness(scope jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('format', 1, 'database', s.database_id, 'number', s.number, 'head', s.head, 'binding', s.binding,
    'doubt', s.doubt, 'withdrawn', s.withdrawn, 'turn', s.turn) FROM installation.plugin_stages s WHERE s.id = installation.plugin_stage(scope)
$fn$;
-- It only goes forward. The caller has checked every signed step in between.
CREATE FUNCTION installation.keep_plugin_witness(scope jsonb, seen jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE s installation.plugin_stages; far bigint := (seen->>'number')::bigint; gone text[] := ARRAY(SELECT jsonb_array_elements_text(seen->'withdrawn'));
BEGIN
  IF scope->>'stage' IS DISTINCT FROM 'test' OR scope->>'site' IS DISTINCT FROM installation.site() OR seen->>'database' IS DISTINCT FROM scope->>'database'
    OR NOT EXISTS (SELECT FROM installation.installation i WHERE i.id::text = scope->>'installation') THEN RETURN false; END IF;
  -- Only a stage without any decision starts one.
  IF far = 0 AND seen->>'head' = repeat('0', 64) THEN
    INSERT INTO installation.plugin_stages (installation, site, database_id) VALUES (scope->>'installation', scope->>'site', (scope->>'database')::uuid) ON CONFLICT DO NOTHING;
  END IF;
  SELECT * INTO s FROM installation.plugin_stages WHERE id = installation.plugin_stage(scope) FOR UPDATE;
  IF (s.id IS NOT NULL AND far >= s.number AND (far > s.number OR seen->>'head' = s.head) AND (seen->>'binding')::bigint >= s.binding AND s.settled <@ gone) IS NOT TRUE THEN RETURN false; END IF;
  UPDATE installation.plugin_stages SET number = far, head = seen->>'head', binding = (seen->>'binding')::bigint,
    doubt = ARRAY(SELECT jsonb_array_elements_text(seen->'doubt')), withdrawn = gone, settled = CASE WHEN far > s.number THEN gone ELSE s.settled END WHERE id = s.id;
  RETURN true;
END;
$fn$;

-- A current owner, in a session that passed the authenticator. Agents have no such session.
CREATE FUNCTION installation.plugin_owner(place text, who text, held text) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN identity.hold_agent_session(held, who) THEN drafts.hold_credential_owner(place, who) END
$fn$;
-- For an owner's change: the stage, locked, one turn further. Null for anyone else. It first waits in line with the uses. A row lock alone
-- wouldn't do: PostgreSQL lets each new reader of a row pass someone who waits to change it, so a busy plugin could never be stopped.
CREATE FUNCTION installation.turn_plugins(scope jsonb, who text, held text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE found_ bigint;
BEGIN
  IF installation.plugin_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet plugin uses ' || (scope->>'database'), 0));
  UPDATE installation.plugin_stages SET turn = turn + 1 WHERE id = installation.plugin_stage(scope) RETURNING id INTO found_;
  RETURN found_;
END;
$fn$;
CREATE FUNCTION installation.allow_plugin(scope jsonb, who text, held text, pin jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE here bigint := installation.turn_plugins(scope, who, held); a installation.plugin_allowances;
BEGIN
  IF here IS NULL THEN RETURN false; END IF;
  -- The same yes sent again, because its answer was lost, stays the one it was. So an ended one was always ended by something else.
  a := installation.live_plugin_allowance(here, pin->>'id');
  IF a.sponsor = who AND installation.plugin_allowed(scope, pin) THEN RETURN true; END IF;
  UPDATE installation.plugin_allowances SET ended = clock_timestamp(), ended_by = who WHERE stage = here AND plugin = pin->>'id' AND ended IS NULL;
  INSERT INTO installation.plugin_allowances (stage, publisher, plugin, version, digest, instance, operations, sponsor, epoch)
    VALUES (here, pin->>'publisher', pin->>'id', pin->>'version', pin->>'digest', (pin->>'instance')::uuid,
      ARRAY(SELECT jsonb_array_elements_text(pin->'allows') ORDER BY 1), who, installation.plugin_owner(scope->>'site', who, held));
  RETURN true;
END;
$fn$;
-- Stops a plugin at once, without the signing key. Turning it off on Test is a signed step of its own.
CREATE FUNCTION installation.stop_plugin(scope jsonb, who text, held text, name text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE here bigint := installation.turn_plugins(scope, who, held);
BEGIN
  IF here IS NULL THEN RETURN false; END IF;
  UPDATE installation.plugin_allowances SET ended = clock_timestamp(), ended_by = who WHERE stage = here AND plugin = name AND ended IS NULL;
  RETURN true;
END;
$fn$;
-- The allowance that counts now, held until the transaction ends.
CREATE FUNCTION installation.live_plugin_allowance(here bigint, name text) RETURNS installation.plugin_allowances
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE a installation.plugin_allowances; place text;
BEGIN
  SELECT * INTO a FROM installation.plugin_allowances x WHERE x.stage = here AND x.plugin = name AND x.ended IS NULL FOR SHARE;
  SELECT site INTO place FROM installation.plugin_stages WHERE id = here;
  IF a.id IS NULL OR drafts.hold_credential_owner(place, a.sponsor) IS DISTINCT FROM a.epoch THEN RETURN NULL; END IF;
  RETURN a;
END;
$fn$;
-- What the Bridge asks before it turns a plugin on and around each use: exactly this package, instance and list of operations.
CREATE FUNCTION installation.plugin_allowed(scope jsonb, pin jsonb) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce((SELECT (a.publisher, a.version, a.digest, a.instance::text, to_jsonb(a.operations)) = (pin->>'publisher', pin->>'version', pin->>'digest', pin->>'instance', pin->'allows')
    FROM installation.live_plugin_allowance(installation.plugin_stage(scope), pin->>'id') a), false)
$fn$;

-- What this one is now: a person with access to the site, an agent that is live, or null.
CREATE FUNCTION installation.plugin_user(place text, who text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who)
    THEN (SELECT 'agent' FROM drafts.delegations d WHERE d.actor = who AND d.site = place AND d.expires_at > clock_timestamp())
    WHEN installation.has_access(place, who) THEN 'person' END
$fn$;
CREATE FUNCTION installation.grant_plugin(scope jsonb, who text, held text, asked jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE here bigint := installation.turn_plugins(scope, who, held); a installation.plugin_allowances; sort text; made uuid;
BEGIN
  IF here IS NULL THEN RETURN NULL; END IF;
  a := installation.live_plugin_allowance(here, asked->>'plugin'); sort := installation.plugin_user(scope->>'site', asked->>'actor');
  IF a.id IS NULL OR sort IS NULL OR (asked->>'hours')::int NOT BETWEEN 1 AND 720 THEN RETURN NULL; END IF;
  -- A new grant replaces the old one. It never adds to it.
  UPDATE installation.plugin_grants SET ended = clock_timestamp(), ended_by = who WHERE stage = here AND plugin = a.plugin AND actor = asked->>'actor' AND ended IS NULL;
  INSERT INTO installation.plugin_grants (stage, plugin, instance, digest, actor, kind, rights, personal, sponsor, epoch, expires)
    VALUES (here, a.plugin, a.instance, a.digest, asked->>'actor', sort, ARRAY(SELECT DISTINCT jsonb_array_elements_text(asked->'rights') ORDER BY 1), (asked->>'personal')::boolean,
      who, installation.plugin_owner(scope->>'site', who, held), clock_timestamp() + make_interval(hours => (asked->>'hours')::int)) RETURNING id INTO made;
  RETURN made;
END;
$fn$;
CREATE FUNCTION installation.end_plugin_grant(scope jsonb, who text, held text, target uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE here bigint := installation.turn_plugins(scope, who, held);
BEGIN
  UPDATE installation.plugin_grants SET ended = clock_timestamp(), ended_by = who WHERE id = target AND stage = here AND ended IS NULL;
  -- Ending one that has ended is the same answer, so a lost one can be asked again.
  RETURN EXISTS (SELECT FROM installation.plugin_grants WHERE id = target AND stage = here);
END;
$fn$;
-- The grant with everything it depends on. The transaction holds it, so ending it waits for the answer that is on its way.
CREATE FUNCTION installation.live_plugin_grant(here bigint, name text, who text) RETURNS installation.plugin_grants
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE g installation.plugin_grants; a installation.plugin_allowances; place text;
BEGIN
  SELECT * INTO g FROM installation.plugin_grants x WHERE x.stage = here AND x.plugin = name AND x.actor = who AND x.ended IS NULL AND x.expires > clock_timestamp() FOR SHARE;
  a := installation.live_plugin_allowance(here, name);
  SELECT site INTO place FROM installation.plugin_stages WHERE id = here;
  IF (g.instance = a.instance AND g.digest = a.digest AND g.kind = installation.plugin_user(place, who)
    AND drafts.hold_credential_owner(place, g.sponsor) = g.epoch) IS NOT TRUE THEN RETURN NULL; END IF;
  RETURN g;
END;
$fn$;
CREATE FUNCTION installation.read_plugin_grants(scope jsonb, who text, held text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE here bigint := installation.plugin_stage(scope);
BEGIN
  IF installation.plugin_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'plugin', g.plugin, 'actor', g.actor, 'kind', g.kind, 'rights', g.rights, 'personal', g.personal, 'sponsor', g.sponsor,
      'expires', installation.told(g.expires), 'works', (installation.live_plugin_grant(here, g.plugin, g.actor)).id IS NOT NULL) ORDER BY g.created, g.id), '[]')
    FROM installation.plugin_grants g WHERE g.stage = here AND g.ended IS NULL);
END;
$fn$;
-- Who asks, from their own session or key, and what they may do. `session` is null for an agent and `proof` for a person.
CREATE FUNCTION installation.hold_plugin_grant(scope jsonb, name text, who text, session text, proof text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE g installation.plugin_grants; a installation.plugin_allowances; known text; by_ jsonb; until timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('wiblet plugin uses ' || (scope->>'database'), 0));
  IF session IS NOT NULL AND proof IS NULL AND identity.hold_agent_session(session, who) THEN known := 'person';
  ELSIF session IS NULL AND proof IS NOT NULL AND drafts.prove_agent(scope->>'site', proof) = who || ' live' THEN known := 'agent';
    PERFORM 1 FROM drafts.delegations d WHERE d.actor = who FOR SHARE; -- ending the agent waits too
  ELSE RETURN NULL; END IF;
  g := installation.live_plugin_grant(installation.plugin_stage(scope), name, who);
  IF g.id IS NULL OR g.kind <> known THEN RETURN NULL; END IF;
  a := installation.live_plugin_allowance(g.stage, g.plugin);
  IF a.id IS NULL THEN RETURN NULL; END IF;
  IF known = 'person' THEN SELECT jsonb_build_object('session', s.id), s."expiresAt" INTO by_, until FROM identity.session s WHERE s.id = session;
  ELSE SELECT jsonb_build_object('sponsor', d.sponsor, 'client', d.client, 'issuer', d.issuer), d.expires_at INTO by_, until FROM drafts.delegations d WHERE d.actor = who; END IF;
  RETURN jsonb_build_object('grant', g.id, 'expires', installation.told(g.expires), 'until', installation.told(least(g.expires, until)), 'by', by_,
    'owners', jsonb_build_object('grant', jsonb_build_object('actor', g.sponsor, 'epoch', g.epoch), 'plugin', jsonb_build_object('actor', a.sponsor, 'epoch', a.epoch)), 'who', jsonb_build_object('actor', g.actor, 'kind', g.kind, 'rights', g.rights, 'personal', g.personal));
END;
$fn$;
CREATE FUNCTION installation.record_plugin_use(target uuid, did text, single text DEFAULT NULL) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  INSERT INTO installation.plugin_uses (grant_id, operation, once) SELECT id, did, single FROM installation.plugin_grants WHERE id = target AND ended IS NULL AND expires > clock_timestamp()
    ON CONFLICT (once) DO NOTHING RETURNING true
$fn$;
-- After the management database was put back: an ended permission could count again, so all of them end. `seen` is the turn that the admin's folder remembers.
CREATE FUNCTION installation.renew_plugins(scope jsonb, who text, held text, seen bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE here bigint := installation.turn_plugins(scope, who, held);
BEGIN
  IF here IS NULL OR seen NOT BETWEEN 0 AND 1000000000000 THEN RETURN false; END IF;
  UPDATE installation.plugin_allowances SET ended = clock_timestamp(), ended_by = who WHERE stage = here AND ended IS NULL;
  UPDATE installation.plugin_grants SET ended = clock_timestamp(), ended_by = who WHERE stage = here AND ended IS NULL;
  UPDATE installation.plugin_stages SET turn = greatest(turn, seen) + 1 WHERE id = here;
  RETURN true;
END;
$fn$;

REVOKE ALL ON installation.plugin_stages, installation.plugin_allowances, installation.plugin_grants, installation.plugin_uses FROM PUBLIC, wiblet_identity, wiblet_drafts;
REVOKE ALL ON FUNCTION installation.keep_plugin_line, installation.plugin_stage, installation.read_plugin_witness, installation.keep_plugin_witness, installation.plugin_owner,
  installation.turn_plugins, installation.allow_plugin, installation.stop_plugin, installation.live_plugin_allowance, installation.plugin_allowed, installation.plugin_user,
  installation.grant_plugin, installation.end_plugin_grant, installation.live_plugin_grant, installation.read_plugin_grants, installation.hold_plugin_grant,
  installation.record_plugin_use, installation.renew_plugins FROM PUBLIC, wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.read_plugin_witness, installation.keep_plugin_witness, installation.allow_plugin, installation.stop_plugin, installation.plugin_allowed,
  installation.grant_plugin, installation.end_plugin_grant, installation.read_plugin_grants, installation.hold_plugin_grant, installation.record_plugin_use, installation.renew_plugins TO wiblet_drafts;
COMMIT;
