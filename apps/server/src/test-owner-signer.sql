-- Management installation writer only. One external key per short Test ceremony.
BEGIN;
CREATE TABLE installation.test_owner_signers (
  lease uuid PRIMARY KEY,
  installation text NOT NULL, site text NOT NULL, stage text NOT NULL CHECK (stage='test'),
  actor text NOT NULL, session_hash text NOT NULL, epoch text NOT NULL,
  spki text NOT NULL UNIQUE, challenge text NOT NULL UNIQUE, proof bytea NOT NULL,
  created timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
  stopped timestamptz, stopped_by text,
  CHECK (expires > created AND expires <= created + interval '15 minutes'),
  CHECK ((stopped IS NULL) = (stopped_by IS NULL))
);
CREATE TABLE installation.test_owner_decisions (
  lease uuid NOT NULL REFERENCES installation.test_owner_signers,
  purpose text NOT NULL CHECK (purpose IN ('plan','install-off','open-submissions','switch',
    'close-submissions','withdraw','retry-open','retry-close','retry-switch')),
  message text NOT NULL, proof bytea NOT NULL, approved timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (lease,purpose)
);
REVOKE ALL ON installation.test_owner_signers,installation.test_owner_decisions
  FROM PUBLIC,wiblet_identity,wiblet_drafts;
COMMIT;
