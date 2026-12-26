-- Run once by Keeper after roles.sql, in the same private Test database and in a transaction. It keeps the latest change of who may review
-- that the management database confirmed here (review-authority.sql). A decision holds that row until it is saved, and a change waits for it.
DO $$ BEGIN
  IF current_database()<>'wiblet_test' OR to_regprocedure('attention.attention_entry()') IS NULL THEN RAISE EXCEPTION 'Expected Test'; END IF;
END $$;
CREATE TABLE attention.authority (
  single boolean PRIMARY KEY DEFAULT true CHECK (single), queue uuid NOT NULL, name uuid NOT NULL, bridge bigint NOT NULL,
  epoch bigint NOT NULL CHECK (epoch>0), digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$')
);
CREATE FUNCTION attention.keep_authority() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.queue=OLD.queue AND NEW.epoch>OLD.epoch THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'the review authority only goes forward';
END $$;
CREATE TRIGGER keep_authority BEFORE UPDATE OR DELETE ON attention.authority FOR EACH ROW EXECUTE FUNCTION attention.keep_authority();
-- This database is the stage that `mark` names, was never put back from a copy, and still has the last decision known to be saved.
CREATE FUNCTION attention.right_stage(mark jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM 1 FROM live.bridge l JOIN job_trial.binding b ON (b.stage,b.name)=(l.stage,l.name)
    WHERE l.stage='test' AND b.name::text=mark->>'name' AND b.epoch::text=mark->>'bridge' AND b.restored_from IS NULL FOR SHARE OF l,b;
  RETURN FOUND AND (coalesce(jsonb_typeof(mark->'last')='null',false) OR EXISTS (SELECT FROM attention.attention_review r
    WHERE r.ticket=mark#>>'{last,ticket}' AND r.command=mark#>>'{last,command}'));
END $$;
-- For the desk, first and last in each transaction: nothing about who may review changes until it ends.
CREATE FUNCTION attention.hold_authority(mark jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM 1 FROM attention.authority a WHERE (a.queue::text,a.name::text,a.bridge::text,a.epoch::text,a.digest)
    =(mark->>'queue',mark->>'name',mark->>'bridge',mark->>'epoch',mark->>'digest') FOR SHARE;
  RETURN FOUND AND attention.right_stage(mark);
END $$;
CREATE FUNCTION attention.read_authority() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('queue',a.queue,'epoch',a.epoch::text,'digest',a.digest) FROM attention.authority a
$$;
-- Waits for every decision under way. Once it answers true, none made under an earlier change can still be saved.
CREATE FUNCTION attention.raise_authority(mark jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a attention.authority;
BEGIN
  IF NOT attention.right_stage(mark) THEN RETURN false; END IF;
  INSERT INTO attention.authority(queue,name,bridge,epoch,digest)
    VALUES ((mark->>'queue')::uuid,(mark->>'name')::uuid,(mark->>'bridge')::bigint,(mark->>'epoch')::bigint,mark->>'digest') ON CONFLICT DO NOTHING;
  SELECT * INTO STRICT a FROM attention.authority FOR UPDATE;
  IF a.queue::text<>mark->>'queue' OR a.epoch>(mark->>'epoch')::bigint OR a.epoch=(mark->>'epoch')::bigint AND a.digest<>mark->>'digest' THEN RETURN false; END IF;
  IF a.epoch<(mark->>'epoch')::bigint THEN UPDATE attention.authority SET (name,bridge,epoch,digest)
    =ROW((mark->>'name')::uuid,(mark->>'bridge')::bigint,(mark->>'epoch')::bigint,mark->>'digest'); END IF;
  RETURN true;
END $$;
-- Whether one request was saved. It waits as above, so `false` is final for what was under way. Null means that this database can't say.
CREATE FUNCTION attention.settle_request(mark jsonb, asked_ticket text, asked_command text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM 1 FROM attention.authority a WHERE (a.queue::text,a.epoch::text,a.digest)=(mark->>'queue',mark->>'epoch',mark->>'digest') FOR UPDATE;
  IF NOT FOUND OR NOT attention.right_stage(mark) THEN RETURN NULL; END IF;
  RETURN EXISTS (SELECT FROM attention.attention_review r WHERE r.ticket=asked_ticket AND r.command=asked_command);
END $$;
-- The host that keeps both databases in step. It can't read or decide a review.
CREATE ROLE attention_authority NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
GRANT USAGE ON SCHEMA attention TO attention_authority;
REVOKE ALL ON attention.authority FROM PUBLIC;
REVOKE ALL ON FUNCTION attention.keep_authority,attention.right_stage,attention.hold_authority,attention.read_authority,attention.raise_authority,attention.settle_request FROM PUBLIC;
GRANT EXECUTE ON FUNCTION attention.hold_authority TO attention_desk;
GRANT EXECUTE ON FUNCTION attention.read_authority,attention.raise_authority,attention.settle_request TO attention_authority;
