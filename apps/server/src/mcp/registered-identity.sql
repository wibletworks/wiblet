-- Install as wiblet_identity after provider migration. Do not run this function as the administrator.
CREATE OR REPLACE FUNCTION identity.hold_test_registration(human text, registered text, endpoint text, redirect text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
  SELECT EXISTS (
    SELECT FROM identity."user" u
      JOIN identity.wiblet_authenticator f ON f.actor=u.id
      JOIN identity.account a ON a."userId"=u.id AND a."providerId"='credential'
      JOIN identity.wiblet_strict_sessions m ON m.singleton
      JOIN identity."oauthClient" c ON c."clientId"=registered
      JOIN identity."oauthClientResource" r ON r."clientId"=c."clientId" AND r."resourceId"=endpoint
    WHERE u.id=human AND u.wiblet_totp AND f.sealed<>'' AND a.password<>''
      AND c.id=registered AND c.disabled IS FALSE AND c."skipConsent" IS NOT TRUE
      AND c."tokenEndpointAuthMethod"='none' AND c."clientSecret" IS NULL AND c."requirePKCE" IS TRUE
      AND c."clientDiscoveryId" IS NULL
      AND (CASE jsonb_typeof(to_jsonb(c."redirectUris")) WHEN 'string' THEN (to_jsonb(c."redirectUris")#>>'{}')::jsonb
           ELSE to_jsonb(c."redirectUris") END)=jsonb_build_array(redirect)
      AND (CASE jsonb_typeof(to_jsonb(c.scopes)) WHEN 'string' THEN (to_jsonb(c.scopes)#>>'{}')::jsonb
           ELSE to_jsonb(c.scopes) END)='["mcp","offline_access"]'::jsonb
      AND (CASE jsonb_typeof(to_jsonb(c."grantTypes")) WHEN 'string' THEN (to_jsonb(c."grantTypes")#>>'{}')::jsonb
           ELSE to_jsonb(c."grantTypes") END)='["authorization_code","refresh_token"]'::jsonb
      AND to_jsonb(c."responseTypes") IN ('["code"]'::jsonb,to_jsonb('["code"]'::text))
    FOR SHARE OF u,f,a,m,c,r)
$body$;
REVOKE ALL ON FUNCTION identity.hold_test_registration FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.hold_test_registration TO wiblet_drafts;


CREATE OR REPLACE FUNCTION identity.hold_strict_session(held text, human text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
  SELECT EXISTS (
    SELECT FROM identity.session s JOIN identity."user" u ON u.id=s."userId"
    JOIN identity.wiblet_authenticator f ON f.actor=u.id
    JOIN identity.wiblet_strict_sessions m ON m.singleton
    WHERE s.id=held AND u.id=human AND s.wiblet_mfa IS TRUE AND u.wiblet_totp AND f.sealed<>''
      AND s."expiresAt">clock_timestamp() FOR SHARE OF s,u,f,m)
$body$;
REVOKE ALL ON FUNCTION identity.hold_strict_session FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.hold_strict_session TO wiblet_drafts;

-- A legacy password-only sign-in must fail closed after strict activation.
ALTER TABLE identity.session DROP CONSTRAINT IF EXISTS wiblet_admitted_session;
ALTER TABLE identity.session ADD CONSTRAINT wiblet_admitted_session CHECK (wiblet_mfa IS TRUE);

-- Only the exact opaque access row selected by the issuer. Sessionless rows
-- remain sessionless. Never borrow another session for the same grant.
CREATE OR REPLACE FUNCTION identity.hold_test_access(
  access_id text,human text,registered text,grant_ref text,endpoint text,session_id text,expires bigint)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
  SELECT EXISTS (
    SELECT FROM identity."oauthAccessToken" a
    WHERE a.id=access_id AND a."userId"=human AND a."clientId"=registered
      AND a."referenceId"=grant_ref AND a.revoked IS NULL AND a.confirmation IS NULL
      AND a."expiresAt">clock_timestamp() AND floor(extract(epoch FROM a."expiresAt"))=expires
      AND (CASE jsonb_typeof(to_jsonb(a.resources)) WHEN 'string' THEN (to_jsonb(a.resources)#>>'{}')::jsonb
           ELSE to_jsonb(a.resources) END)=jsonb_build_array(endpoint)
      AND (CASE jsonb_typeof(to_jsonb(a.scopes)) WHEN 'string' THEN (to_jsonb(a.scopes)#>>'{}')::jsonb
           ELSE to_jsonb(a.scopes) END) @> '["mcp"]'::jsonb
      AND ((session_id='' AND a."sessionId" IS NULL) OR
        (session_id<>'' AND a."sessionId"=session_id AND identity.hold_strict_session(session_id,human)))
    FOR SHARE OF a)
$body$;
REVOKE ALL ON FUNCTION identity.hold_test_access FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.hold_test_access TO wiblet_drafts;
