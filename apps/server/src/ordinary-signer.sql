-- What an enrolled Test owner approved for ordinary plugins. The management administrator runs it once, after
-- test-owner-signer.sql and ordinary-authority.sql. Only the private supervisor's own writer reaches it.
BEGIN;
CREATE TABLE installation.ordinary_owner_decisions (
  -- The one-time value in the signed words. It is spent for good, whichever enrolment used it.
  once text PRIMARY KEY CHECK (once ~ '^[A-Za-z0-9_-]{24}$'),
  number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  lease uuid NOT NULL REFERENCES installation.test_owner_signers,
  action text NOT NULL CHECK (action IN ('install', 'update', 'go-back', 'turn-on', 'turn-off', 'withdraw', 'remove')),
  plugin text NOT NULL, version text NOT NULL, digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'), revision bigint NOT NULL CHECK (revision >= 0),
  message text NOT NULL UNIQUE, proof bytea NOT NULL CHECK (octet_length(proof) = 64),
  approved timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER keep_ordinary_decision BEFORE UPDATE OR DELETE ON installation.ordinary_owner_decisions
  FOR EACH ROW EXECUTE FUNCTION installation.keep_plugin_line();
REVOKE ALL ON installation.ordinary_owner_decisions FROM PUBLIC, wiblet_identity, wiblet_drafts;
COMMIT;
