-- After dispatch-owner.sql in the private Test database. The provisioner,
-- dispatch reader and management process must use different login roles.
BEGIN;
CREATE TABLE plugin_off.owner_event (
  job text NOT NULL REFERENCES plugin_off.install_decision(job),
  action text NOT NULL CHECK(action IN ('install-off','withdraw-off')),
  nonce text UNIQUE NOT NULL CHECK(nonce ~ '^[A-Za-z0-9_-]{24}$'),
  proof bytea NOT NULL CHECK(octet_length(proof)=64),
  recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(job,action)
);
REVOKE ALL ON plugin_off.owner_event, plugin_off.install_decision FROM PUBLIC,off_writer,off_decider;
GRANT USAGE ON SCHEMA plugin_off TO off_decider;

-- One change under the exact job. Withdrawal before installation creates
-- a terminal tombstone. A late install cannot replace or clear it.
CREATE FUNCTION plugin_off.owner_change(ticket text, reviewed text, person text,
  spki bytea, place text, db uuid, pairing bigint, expected bigint, deadline bigint,
  request_id text, intent text, challenge text, signature_bytes bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET lock_timeout = '1s' AS $fn$
DECLARE retiring boolean:=intent='withdraw-off';
BEGIN
  IF current_database()<>'wiblet_test' OR session_user<>'off_decider'
    OR NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname=session_user AND r.rolcanlogin
      AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid))
    OR intent IS NULL OR intent NOT IN ('install-off','withdraw-off') THEN RETURN false; END IF;
  PERFORM 1 FROM plugin_off.stage s
    JOIN plugin_off.job j ON j.job=ticket AND j.owner_id=s.owner_id AND j.epoch=s.epoch
    JOIN plugin_off.receipt a ON a.job=j.job AND a.request=j.request
    WHERE s.singleton AND s.active AND s.stage='test' AND s.site=place AND s.db_name=current_database()
      AND s.database_id=db AND s.epoch=pairing AND s.owner_id=person AND s.owner_spki=spki
      AND s.generation=expected AND a.generation=expected AND a.packages=1
      AND j.state='spent' AND j.request=request_id AND j.generation=expected-1
      AND deadline>extract(epoch FROM clock_timestamp()) AND deadline<=j.expires
    FOR SHARE OF s,a FOR UPDATE OF j;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO plugin_off.install_decision AS d(job,fingerprint,signature,expires,withdrawn)
    VALUES(ticket,reviewed,signature_bytes,deadline,retiring)
    ON CONFLICT(job) DO UPDATE SET withdrawn=true
      WHERE retiring AND NOT d.withdrawn AND d.fingerprint=reviewed AND d.expires=deadline;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO plugin_off.owner_event(job,action,nonce,proof)
    VALUES(ticket,intent,challenge,signature_bytes);
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION plugin_off.owner_change FROM PUBLIC,off_writer;
GRANT EXECUTE ON FUNCTION plugin_off.owner_change TO off_decider;
COMMIT;
