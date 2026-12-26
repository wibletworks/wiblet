-- Isolated Test database only. Install after intent-stage.sql under the schema owner.
-- The restricted writer cannot directly read job links or package file maps.
BEGIN;
CREATE FUNCTION plugin_off.inspect_test(place text, db uuid, pairing bigint, person text, spki bytea,
  package_id text, source_hash text, release_version text, publisher_id text, package_hash text,
  requested text, expected bigint, deadline bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE actual bigint;
BEGIN
  actual := plugin_off.test_fence(place,db,pairing,person,spki);
  IF actual IS DISTINCT FROM expected THEN RETURN NULL; END IF;
  PERFORM 1 FROM plugin_off.package p JOIN plugin_off.job j ON j.job=p.job
    JOIN plugin_off.receipt a ON a.job=j.job AND a.request=j.request
    JOIN plugin_off.stage s ON s.singleton AND s.source_pins->>package_id=source_hash
    WHERE p.id=package_id AND p.version=release_version AND p.record->>'publisher'=publisher_id
      AND p.record->>'digest'=package_hash AND p.record->>'state'='off' AND p.record->>'sourcePin'=source_hash
      AND j.owner_id=person AND j.epoch=pairing AND j.state='spent' AND j.request=requested
      AND a.generation=j.generation+1 AND a.generation<=actual AND deadline>extract(epoch FROM clock_timestamp())
    FOR SHARE OF p,j,a;
  IF FOUND THEN RETURN actual; END IF;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION plugin_off.inspect_test FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugin_off.inspect_test TO off_writer;
COMMIT;
