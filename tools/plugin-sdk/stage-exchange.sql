-- Private Test candidate only, after paired-stage.sql. No files, keys or active grants.
BEGIN;
CREATE TABLE plugin_off.install_exchange (
  job text PRIMARY KEY REFERENCES plugin_off.receipt(job),
  once text UNIQUE NOT NULL CHECK (once ~ '^[A-Za-z0-9_-]{24}$'),
  ask_moment text NOT NULL CHECK (length(ask_moment) BETWEEN 1 AND 512),
  ask_signature text NOT NULL CHECK (ask_signature ~ '^[A-Za-z0-9_-]{86}$'),
  positions smallint[] NOT NULL CHECK (array_ndims(positions)=1 AND cardinality(positions) BETWEEN 1 AND 256),
  answer_moment text CHECK (length(answer_moment) BETWEEN 1 AND 512),
  answer_signature text CHECK (answer_signature ~ '^[A-Za-z0-9_-]{86}$'),
  CHECK ((answer_moment IS NULL) = (answer_signature IS NULL))
);
REVOKE ALL ON plugin_off.install_exchange FROM PUBLIC, off_writer;

-- Application verifies both signatures. A direct SQL call cannot grant inspection.
CREATE FUNCTION plugin_off.exchange_test(
  place text, db uuid, pairing bigint, person text, spki bytea,
  package_id text, source_hash text, release_version text, publisher_id text, package_hash text,
  requested text, expected bigint, deadline bigint, ticket text, owner_proof text,
  action_name text, nonce text, asked text, ask_sig text, ordering smallint[], answered text, answer_sig text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE result jsonb;
BEGIN
  IF expected IS NULL OR plugin_off.inspect_test(place,db,pairing,person,spki,package_id,source_hash,
      release_version,publisher_id,package_hash,requested,expected,deadline) IS DISTINCT FROM expected
    OR NOT EXISTS (SELECT FROM plugin_off.receipt r JOIN plugin_off.job j USING(job,request)
      WHERE j.job=ticket AND j.owner_id=person AND j.request=requested AND j.state='spent'
        AND r.proof=owner_proof AND r.packages=1 AND r.generation=expected)
    THEN RAISE EXCEPTION 'Unavailable'; END IF;

  IF action_name='reserve' AND answered IS NULL AND answer_sig IS NULL THEN
    INSERT INTO plugin_off.install_exchange(job,once,ask_moment,ask_signature,positions)
      VALUES(ticket,nonce,asked,ask_sig,ordering) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN NULL; END IF;
  ELSIF action_name='confirm' AND answered IS NOT NULL AND answer_sig IS NOT NULL THEN
    UPDATE plugin_off.install_exchange SET answer_moment=answered,answer_signature=answer_sig
      WHERE job=ticket AND once=nonce AND ask_moment=asked AND ask_signature=ask_sig
        AND positions=ordering AND answer_signature IS NULL;
  ELSIF action_name IS DISTINCT FROM 'read' THEN
    RAISE EXCEPTION 'Unavailable';
  END IF;
  SELECT jsonb_build_object('once',x.once,'asked',x.ask_moment,'askSig',x.ask_signature,
    'positions',x.positions,'answered',x.answer_moment,'answerSig',x.answer_signature)
    INTO result FROM plugin_off.install_exchange x WHERE x.job=ticket FOR SHARE;
  RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION plugin_off.exchange_test FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugin_off.exchange_test TO off_writer;
COMMIT;
