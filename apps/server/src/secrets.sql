-- What the admin keeps about secrets: which key each connection uses, sealed values on their way to a stage, and who did what. Never a value it
-- could open. Run after bridge.sql, as the administrator. Safe to repeat. Adds the reuse audit flag and retires unscoped deliveries from the earlier group design.
DO $setup$ BEGIN
  PERFORM set_config('lock_timeout', '8s', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet publishing setup', 0));

  -- What to seal with, from when a stage was last reached. So one that is away can still be typed for.
  CREATE TABLE IF NOT EXISTS bridges.sealing_keys (
    stage text PRIMARY KEY CHECK (stage IN ('dev', 'test', 'production')),
    key text NOT NULL, epoch integer NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
  );

  -- What a person chose for one plugin's connection on one stage. Without a row it is as src/secrets.ts says.
  CREATE TABLE IF NOT EXISTS bridges.connections (
    stage text NOT NULL CHECK (stage IN ('dev', 'test', 'production')), plugin text NOT NULL,
    uses text NOT NULL CHECK (uses IN ('separate', 'same', 'off')),
    PRIMARY KEY (stage, plugin), CHECK (stage <> 'production' OR uses <> 'same')
  );

  -- What a stage hasn't answered yet. A value is in `given` as it came from the browser, sealed for that stage alone. `undone` is one that the
  -- stage refused for good, and then nothing of the value is left. `turn` counts the changes of one stage, so that it can refuse an earlier one.
  CREATE TABLE IF NOT EXISTS bridges.waiting (
    stage text NOT NULL CHECK (stage IN ('dev', 'test', 'production')), plugin text NOT NULL, name text NOT NULL,
    what text NOT NULL CHECK (what IN ('put', 'remove', 'undone')),
    turn bigint NOT NULL, typing uuid NOT NULL, given jsonb NOT NULL,
    by text NOT NULL, by_name text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (stage, plugin, name)
  );

  -- How far that count is. After this database was put back from an earlier copy it goes on from what the stage says.
  CREATE TABLE IF NOT EXISTS bridges.turns (stage text PRIMARY KEY CHECK (stage IN ('dev', 'test', 'production')), turn bigint NOT NULL CHECK (turn >= 0));

  -- What a stage may have a value for, and what people call it. So it can still be removed when nothing needs it any more.
  CREATE TABLE IF NOT EXISTS bridges.kept (
    stage text NOT NULL CHECK (stage IN ('dev', 'test', 'production')), plugin text NOT NULL, name text NOT NULL,
    called text NOT NULL, title text NOT NULL, PRIMARY KEY (stage, plugin, name)
  );

  -- Who asked for what. It is also the receipt, so one that is sent twice is done once. `sum` is of the request, where a value is sealed.
  CREATE TABLE IF NOT EXISTS bridges.secret_acts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor text NOT NULL, what text NOT NULL, plugin text NOT NULL, name text, stages text[] NOT NULL, uses text,
    operation text NOT NULL, typing uuid NOT NULL DEFAULT gen_random_uuid(), sum text NOT NULL,
    UNIQUE (actor, operation)
  );
  ALTER TABLE bridges.secret_acts ADD COLUMN IF NOT EXISTS reuse boolean NOT NULL DEFAULT false;
  -- The former group operation cannot prove consent for one destination. Forget its sealed payload.
  UPDATE bridges.waiting SET what = 'undone', given = '{"why":"legacy"}'
    WHERE what <> 'undone' AND (given ->> 'scope' IS DISTINCT FROM 'stage' OR (what = 'put' AND given -> 'shared' IS DISTINCT FROM 'false'::jsonb));
  UPDATE bridges.connections SET uses = 'off' WHERE uses = 'same';
  CREATE OR REPLACE FUNCTION bridges.keep_acts() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN RAISE EXCEPTION 'this record only grows'; END; $fn$;
  CREATE OR REPLACE TRIGGER keep_acts BEFORE UPDATE OR DELETE OR TRUNCATE ON bridges.secret_acts FOR EACH STATEMENT EXECUTE FUNCTION bridges.keep_acts();
END $setup$;

-- An owner, and never an agent, whatever else a row says.
CREATE OR REPLACE FUNCTION bridges.may_secrets(place text, who text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who) AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who);
$fn$;

-- Everything but what a Bridge knows. Null for anyone who may not. All stages are here, also a private one that this owner has no part in,
-- so an owner can manage each destination separately.
CREATE OR REPLACE FUNCTION bridges.read_secrets(place text, who text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object(
    'stages', (SELECT coalesce(json_agg(d.id), '[]') FROM releases.destinations d WHERE d.site = place),
    'turns', (SELECT coalesce(json_object_agg(t.stage, t.turn), '{}') FROM bridges.turns t),
    'keys', (SELECT coalesce(json_object_agg(k.stage, json_build_object('key', k.key, 'epoch', k.epoch)), '{}') FROM bridges.sealing_keys k),
    'uses', (SELECT coalesce(json_agg(json_build_object('stage', c.stage, 'plugin', c.plugin, 'uses', c.uses)), '[]') FROM bridges.connections c),
    'waiting', (SELECT coalesce(json_agg(json_build_object('stage', w.stage, 'plugin', w.plugin, 'name', w.name, 'what', w.what, 'why', w.given ->> 'why', 'by', w.by_name, 'at', w.at)), '[]') FROM bridges.waiting w),
    'kept', (SELECT coalesce(json_agg(json_build_object('stage', k.stage, 'plugin', k.plugin, 'name', k.name, 'of', k.called, 'title', k.title) ORDER BY k.plugin, k.name, k.stage), '[]') FROM bridges.kept k),
    'last', (SELECT coalesce(max(a.id), 0) FROM bridges.secret_acts a),
    'acts', (SELECT coalesce(json_agg(CASE WHEN a.what = 'put' AND a.reuse AND cardinality(a.stages) = 1
        THEN json_build_object('id', a.id, 'at', a.at, 'what', 'reuse', 'stages', a.stages)
        ELSE json_build_object('id', a.id, 'at', a.at, 'by', identity.person_name(a.actor), 'what', a.what, 'plugin', a.plugin, 'name', a.name, 'stages', a.stages, 'uses', a.uses)
      END ORDER BY a.id DESC), '[]')
      FROM (SELECT * FROM bridges.secret_acts ORDER BY id DESC LIMIT 50) a))
  WHERE bridges.may_secrets(place, who);
$fn$;

-- One thing that an owner asked for, once. src/secrets.ts has looked at what is in it. What a stage has to do for it is left in `waiting`.
-- Without anything asked it only says whether this attempt was made already. `last` is the last thing that whoever looked at it knew of.
CREATE OR REPLACE FUNCTION bridges.change_secrets(place text, who text, attempt text, digest text, asked jsonb)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
DECLARE prior record; act record; one jsonb; next bigint; called text := coalesce(identity.person_name(who), '');
BEGIN
  PERFORM 1 FROM drafts.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE; -- whoever takes the job away waits for this
  IF NOT FOUND OR NOT bridges.may_secrets(place, who) THEN RETURN '{"status": "denied"}'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet secrets', 0));
  SELECT a.sum INTO prior FROM bridges.secret_acts a WHERE a.actor = who AND a.operation = attempt;
  IF FOUND THEN RETURN json_build_object('status', CASE WHEN prior.sum = digest THEN 'saved' ELSE 'mismatch' END, 'by', called); END IF;
  IF asked IS NULL THEN RETURN json_build_object('status', 'new', 'by', called); END IF;
  -- A different stage cannot change this approval. Old grouped requests cannot be queued.
  IF jsonb_array_length(asked -> 'stages') IS DISTINCT FROM 1 OR asked ->> 'uses' = 'same'
    OR EXISTS (SELECT FROM jsonb_array_elements(asked -> 'does') item WHERE item ->> 'stage' IS DISTINCT FROM asked #>> '{stages,0}'
      OR item #>> '{given,scope}' IS DISTINCT FROM 'stage' OR item #>> '{given,shared}' = 'true')
    THEN RETURN '{"status":"stale"}'; END IF;
  IF EXISTS (SELECT FROM bridges.secret_acts a WHERE a.id > (asked ->> 'last')::bigint AND a.plugin = asked ->> 'plugin'
    AND (asked #>> '{stages,0}') = ANY(a.stages) AND (a.what = 'use' OR asked ->> 'do' = 'use' AND a.what IN ('put', 'remove'))) THEN RETURN '{"status": "stale"}'; END IF;
  INSERT INTO bridges.secret_acts (actor, what, plugin, name, stages, uses, operation, sum, reuse)
    VALUES (who, asked ->> 'do', asked ->> 'plugin', asked ->> 'name', ARRAY(SELECT jsonb_array_elements_text(asked -> 'stages')), asked ->> 'uses', attempt, digest, coalesce((asked ->> 'reuse')::boolean, false)) RETURNING * INTO act;
  IF act.what = 'use' THEN
    INSERT INTO bridges.connections AS c (stage, plugin, uses) SELECT s, act.plugin, act.uses FROM unnest(act.stages) s ON CONFLICT (stage, plugin) DO UPDATE SET uses = excluded.uses;
  END IF;
  FOR one IN SELECT jsonb_array_elements(coalesce(asked -> 'does', '[]')) LOOP
    INSERT INTO bridges.turns AS t (stage, turn) VALUES (one ->> 'stage', 1) ON CONFLICT (stage) DO UPDATE SET turn = t.turn + 1 RETURNING t.turn INTO next;
    INSERT INTO bridges.waiting AS w (stage, plugin, name, what, turn, typing, given, by, by_name)
      VALUES (one ->> 'stage', act.plugin, one ->> 'name', one ->> 'what', next, act.typing, one -> 'given', who, called)
      ON CONFLICT (stage, plugin, name) DO UPDATE SET what = excluded.what, turn = excluded.turn, typing = excluded.typing, given = excluded.given, by = excluded.by, by_name = excluded.by_name, at = clock_timestamp();
    IF one ->> 'what' = 'put' THEN
      INSERT INTO bridges.kept AS k (stage, plugin, name, called, title) VALUES (one ->> 'stage', act.plugin, one ->> 'name', one ->> 'of', one ->> 'title') ON CONFLICT (stage, plugin, name) DO UPDATE SET called = excluded.called, title = excluded.title;
    END IF;
  END LOOP;
  RETURN json_build_object('status', 'saved', 'by', called);
END;
$fn$;

-- What waits for one stage, and whether whoever asked for it still may.
CREATE OR REPLACE FUNCTION bridges.waits(place text)
RETURNS TABLE (plugin text, name text, what text, turn bigint, typing uuid, given jsonb, by text, by_name text, may boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT w.plugin, w.name, w.what, w.turn, w.typing, w.given, w.by, w.by_name, EXISTS (SELECT FROM drafts.site_owners o WHERE o.actor = w.by AND bridges.may_secrets(o.site, o.actor))
  FROM bridges.waiting w WHERE w.stage = place AND w.what <> 'undone';
$fn$;
REVOKE ALL ON FUNCTION bridges.may_secrets, bridges.read_secrets, bridges.change_secrets, bridges.waits FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bridges.read_secrets, bridges.change_secrets, bridges.waits TO wiblet_drafts;
-- For handing over what waits, which nobody has to be there for.
GRANT SELECT ON bridges.connections, bridges.waiting TO wiblet_drafts;
GRANT DELETE, UPDATE (what, given) ON bridges.waiting TO wiblet_drafts;
GRANT SELECT, INSERT, UPDATE ON bridges.sealing_keys, bridges.turns TO wiblet_drafts;
GRANT SELECT, INSERT, DELETE ON bridges.kept TO wiblet_drafts;
