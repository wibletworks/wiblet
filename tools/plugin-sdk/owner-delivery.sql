-- Management only, after intent-management.sql. The separate trusted approval
-- issuer alone provisions rows. Never grant the request role INSERT or UPDATE.
BEGIN;
CREATE TABLE installation.owner_deliveries(
  job text PRIMARY KEY CHECK(job ~ '^[0-9a-f]{64}$'),
  actor text NOT NULL, site text NOT NULL, request text NOT NULL CHECK(request ~ '^[0-9a-f]{64}$'),
  fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
  expires timestamptz NOT NULL, stopped boolean NOT NULL DEFAULT false,
  sent text UNIQUE, retired text UNIQUE
);
REVOKE ALL ON installation.owner_deliveries FROM PUBLIC,wiblet_drafts,wiblet_identity;
CREATE FUNCTION installation.owner_delivery(held text, who text, place text, installation_id text,
  wanted text,ticket text,reviewed text,intent text,challenge text,mode text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET lock_timeout='2s'
AS $fn$
DECLARE saved text;
BEGIN
  IF session_user<>'wiblet_drafts' OR challenge IS NULL OR challenge !~ '^[A-Za-z0-9_-]{24}$'
    OR intent IS NULL OR intent NOT IN ('install-off','withdraw-off')
    OR mode IS NULL OR mode NOT IN ('reserve','held') OR installation_id IS NULL
    OR identity.hold_session(held,who) IS NOT TRUE THEN RETURN NULL; END IF;
  PERFORM 1 FROM drafts.site_owners o WHERE o.site=place AND o.actor=who FOR SHARE;
  IF NOT FOUND OR EXISTS(SELECT FROM drafts.delegations d WHERE d.actor=who) THEN RETURN NULL; END IF;
  PERFORM 1 FROM installation.installation a JOIN installation.sites s ON s.id=place
    WHERE a.single AND a.id::text=installation_id FOR SHARE OF a,s;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF intent='install-off' AND installation.off_pending(held,who,place,wanted)
    IS DISTINCT FROM installation_id THEN RETURN NULL; END IF;
  SELECT CASE WHEN d.stopped THEN d.retired ELSE d.sent END INTO saved
    FROM installation.owner_deliveries d WHERE d.job=ticket AND d.actor=who AND d.site=place
      AND d.request=wanted AND d.fingerprint=reviewed AND d.stopped=(intent='withdraw-off')
      AND d.expires>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF mode='held' THEN RETURN CASE WHEN saved=challenge THEN saved END; END IF;
  IF saved IS NOT NULL THEN RETURN NULL; END IF;
  IF intent='install-off' THEN
    UPDATE installation.owner_deliveries SET sent=challenge WHERE job=ticket;
  ELSE
    UPDATE installation.owner_deliveries SET retired=challenge WHERE job=ticket;
  END IF;
  RETURN challenge;
END $fn$;
REVOKE ALL ON FUNCTION installation.owner_delivery FROM PUBLIC;
GRANT EXECUTE ON FUNCTION installation.owner_delivery TO wiblet_drafts;
COMMIT;
