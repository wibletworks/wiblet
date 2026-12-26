-- Private Test candidate only, after receiver-claim.sql. Provisioning and
-- withdrawal belong to a separate trusted owner channel, never off_writer.
BEGIN;
CREATE TABLE plugin_off.install_decision (
  job text PRIMARY KEY REFERENCES plugin_off.receipt(job),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  signature bytea NOT NULL CHECK (octet_length(signature)=64),
  expires bigint NOT NULL CHECK (expires>0),
  withdrawn boolean NOT NULL DEFAULT false
);
REVOKE ALL ON plugin_off.install_decision FROM PUBLIC,off_writer;

-- Lock only the independent decision. The acquisition and claim transactions
-- take their own inventory locks. Re-entering those here would self-block.
CREATE FUNCTION plugin_off.dispatch_test(ticket text, reviewed text, person text,
  spki bytea, place text, db uuid, pairing bigint, expected bigint, deadline bigint)
RETURNS TABLE(proof bytea, nonce text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT d.signature,x.once
  FROM plugin_off.install_decision d
  JOIN plugin_off.receipt a USING(job)
  JOIN plugin_off.job j ON j.job=d.job AND j.request=a.request
  JOIN plugin_off.stage s ON s.singleton AND s.active AND s.site=place
    AND s.db_name=current_database() AND s.stage='test' AND s.database_id=db
    AND s.epoch=pairing AND s.owner_id=person AND s.owner_spki=spki
    AND s.generation=expected
  LEFT JOIN plugin_off.install_exchange x ON x.job=d.job
  WHERE current_database()='wiblet_test' AND session_user='off_writer'
    AND EXISTS (SELECT FROM pg_roles r WHERE r.rolname=session_user AND r.rolcanlogin
      AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid))
    AND d.job=ticket AND d.fingerprint=reviewed AND NOT d.withdrawn
    AND d.expires=deadline AND d.expires>extract(epoch FROM clock_timestamp())
    AND a.packages=1 AND a.generation=expected AND j.generation=expected-1
    AND j.owner_id=person AND j.epoch=pairing AND j.state='spent'
  FOR SHARE OF d
$fn$;
REVOKE ALL ON FUNCTION plugin_off.dispatch_test FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugin_off.dispatch_test TO off_writer;
COMMIT;
