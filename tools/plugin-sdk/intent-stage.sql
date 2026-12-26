-- Separate Test-stage rehearsal only. Requires the G3 live and recovery schemas,
-- a trusted pairing binding, the inactive store and restricted off_writer.
BEGIN;
CREATE UNIQUE INDEX one_off_request ON plugin_off.job(owner_id,request);

-- Keep row locks without granting the writer UPDATE on live or recovery tables.
CREATE FUNCTION plugin_off.test_fence(place text, db uuid, pairing bigint, person text, spki bytea)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE current_generation bigint;
BEGIN
  IF session_user <> 'off_writer' OR current_database() <> 'wiblet_test'
    OR NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname=session_user AND r.rolcanlogin
      AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid))
    THEN RAISE EXCEPTION 'Unavailable'; END IF;
  SELECT s.generation INTO STRICT current_generation FROM plugin_off.stage s
    JOIN live.bridge b ON b.single AND b.name=s.database_id AND b.stage=s.stage
    JOIN job_trial.binding t ON t.single AND t.stage=b.stage AND t.name=b.name AND t.epoch=s.epoch
    WHERE s.singleton AND s.active AND s.db_name=current_database() AND s.site=place
      AND s.stage='test' AND s.database_id=db AND s.epoch=pairing AND t.restored_from IS NULL
      AND s.owner_id=person AND s.owner_spki=spki
    FOR UPDATE OF s FOR SHARE OF b,t;
  RETURN current_generation;
END $fn$;

CREATE FUNCTION plugin_off.reserve_test(place text, db uuid, pairing bigint, person text, spki bytea,
  expected bigint, ticket text, digest text, started bigint, deadline bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE actual bigint; seconds bigint;
BEGIN
  actual := plugin_off.test_fence(place,db,pairing,person,spki);
  -- A spent job can only reach proof matching in the writer. Never reopen it.
  IF actual > expected THEN
    RETURN EXISTS (SELECT FROM plugin_off.job j JOIN plugin_off.receipt r USING(job,request)
      WHERE j.job=ticket AND j.request=digest AND j.state='spent' AND j.generation=expected
        AND j.epoch=pairing AND j.owner_id=person AND j.issued=started AND j.expires=deadline
        AND r.generation=expected+1);
  END IF;
  seconds := floor(extract(epoch FROM clock_timestamp()))::bigint;
  IF actual IS DISTINCT FROM expected OR ticket !~ '^[0-9a-f]{64}$' OR started>seconds
    OR deadline<=seconds OR deadline-started<>300 THEN RETURN false; END IF;
  INSERT INTO plugin_off.job(job,request,generation,epoch,owner_id,issued,expires,state)
    VALUES(ticket,digest,expected,pairing,person,started,deadline,'pending-owner');
  RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION plugin_off.test_fence,plugin_off.reserve_test FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugin_off.test_fence,plugin_off.reserve_test TO off_writer;
COMMIT;
