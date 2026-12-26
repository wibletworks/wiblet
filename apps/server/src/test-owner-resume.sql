BEGIN;
CREATE TABLE installation.test_owner_resumes (
  lease uuid PRIMARY KEY REFERENCES installation.test_owner_signers,
  original uuid NOT NULL REFERENCES installation.test_owner_signers,
  message text NOT NULL UNIQUE, proof bytea NOT NULL CHECK(octet_length(proof)=64),
  approved timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK (lease<>original)
);
REVOKE ALL ON installation.test_owner_resumes FROM PUBLIC,wiblet_identity,wiblet_drafts;
COMMIT;
