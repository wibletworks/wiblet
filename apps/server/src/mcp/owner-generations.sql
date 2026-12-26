-- An approved OAuth client is a separate identity from the human-readable label.
-- A new client requires a new owner decision. No access or refresh token is stored.
CREATE TABLE IF NOT EXISTS installation.owner_enrolments (
  grant_id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  actor text NOT NULL UNIQUE REFERENCES drafts.delegations(actor),
  installation text NOT NULL CHECK (installation <> ''),
  workspace text NOT NULL CHECK (workspace <> ''),
  stage text NOT NULL CHECK (stage IN ('dev','test','production')),
  client_id text NOT NULL CHECK (client_id <> ''),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON installation.owner_enrolments FROM PUBLIC, wiblet_identity, wiblet_drafts;
GRANT SELECT ON installation.owner_enrolments TO wiblet_drafts;
GRANT INSERT (actor,installation,workspace,stage,client_id) ON installation.owner_enrolments TO wiblet_drafts;
