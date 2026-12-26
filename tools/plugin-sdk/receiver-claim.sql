-- Disposable empty Test exchange only. Requires stage-exchange.sql.
-- Do not infer claims from old reservations or historical answers.
BEGIN;
ALTER TABLE plugin_off.install_exchange ADD COLUMN claim_id uuid UNIQUE;
DO $check$
BEGIN
  IF EXISTS (SELECT FROM plugin_off.install_exchange) THEN
    RAISE EXCEPTION 'Exchange migration requires empty fixture';
  END IF;
END $check$;
ALTER TABLE plugin_off.install_exchange ADD CONSTRAINT answer_requires_claim
  CHECK (answer_signature IS NULL OR claim_id IS NOT NULL);

CREATE FUNCTION plugin_off.claim_test(
  place text, db uuid, pairing bigint, person text, spki bytea,
  package_id text, source_hash text, release_version text, publisher_id text, package_hash text,
  requested text, expected bigint, deadline bigint, ticket text, owner_proof text,
  nonce text, asked text, ask_sig text, ordering smallint[], attempt uuid, consume boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE result uuid;
BEGIN
  IF attempt IS NULL OR consume IS NULL OR expected IS NULL OR
    plugin_off.inspect_test(place,db,pairing,person,spki,package_id,source_hash,
      release_version,publisher_id,package_hash,requested,expected,deadline) IS DISTINCT FROM expected
    OR NOT EXISTS (SELECT FROM plugin_off.receipt r JOIN plugin_off.job j USING(job,request)
      WHERE j.job=ticket AND j.owner_id=person AND j.request=requested AND j.state='spent'
        AND r.proof=owner_proof AND r.packages=1 AND r.generation=expected)
    THEN RETURN NULL; END IF;
  IF consume THEN
    UPDATE plugin_off.install_exchange SET claim_id=attempt
      WHERE job=ticket AND once=nonce AND ask_moment=asked AND ask_signature=ask_sig
        AND positions=ordering AND answer_signature IS NULL AND claim_id IS NULL
      RETURNING claim_id INTO result;
  ELSE
    SELECT claim_id INTO result FROM plugin_off.install_exchange
      WHERE job=ticket AND once=nonce AND ask_moment=asked AND ask_signature=ask_sig
        AND positions=ordering AND answer_signature IS NULL AND claim_id=attempt FOR SHARE;
  END IF;
  RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION plugin_off.claim_test FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugin_off.claim_test TO off_writer;
COMMIT;
