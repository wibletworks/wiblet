-- Installed Test only, as the installation writer after installation.sql.
-- One client ID per decision, never recycled after withdrawal.
CREATE TABLE IF NOT EXISTS installation.test_oauth_clients (
  client text PRIMARY KEY CHECK (client ~ '^[A-Za-z0-9_-]{1,128}$'),
  installation uuid NOT NULL, workspace text NOT NULL CHECK (workspace <> ''),
  site text NOT NULL, stage text NOT NULL CHECK (stage='test'),
  creator text NOT NULL, tenure bigint NOT NULL, credentials bigint NOT NULL,
  resource text NOT NULL, callback text NOT NULL,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp(), withdrawn timestamptz
);
REVOKE ALL ON installation.test_oauth_clients FROM PUBLIC, wiblet_identity, wiblet_drafts;

CREATE OR REPLACE FUNCTION installation.hold_test_client(
  deploy text, space_id text, place text, target text, human text, registered text, endpoint text, redirect text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
  SELECT EXISTS (
    SELECT FROM installation.test_oauth_clients c
      JOIN installation.installation i ON i.id=c.installation AND i.claimed_at IS NOT NULL
      JOIN installation.sites s ON s.id=c.site
      JOIN drafts.site_owners o ON o.site=c.site AND o.actor=c.creator
      WHERE c.installation::text=deploy AND c.workspace=space_id AND c.site=place AND c.stage=target
      AND c.creator=human AND c.client=registered AND c.resource=endpoint AND c.callback=redirect
      AND c.withdrawn IS NULL AND c.tenure=o.owner_epoch AND c.credentials=o.credentials_epoch
    FOR SHARE OF c,i,s,o)
$body$;
REVOKE ALL ON FUNCTION installation.hold_test_client FROM PUBLIC,wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.hold_test_client TO wiblet_drafts;

-- An older scoped grant must not become eligible when the same person returns.
CREATE OR REPLACE FUNCTION installation.test_client_term(place text,human text,registered text,tenure_id bigint,credentials_id bigint)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
  SELECT EXISTS (SELECT FROM installation.test_oauth_clients c WHERE c.client=registered AND c.site=place
    AND c.creator=human AND c.withdrawn IS NULL AND c.tenure=tenure_id AND c.credentials=credentials_id FOR SHARE)
$body$;
REVOKE ALL ON FUNCTION installation.test_client_term FROM PUBLIC,wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.test_client_term TO wiblet_drafts;
