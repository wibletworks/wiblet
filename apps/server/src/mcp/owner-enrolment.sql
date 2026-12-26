CREATE OR REPLACE FUNCTION installation.hold_private_test(place text, human text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  PERFORM 1 FROM releases.destinations WHERE site=place AND id='test' FOR SHARE;
  IF NOT FOUND OR installation.site() IS DISTINCT FROM place
    OR installation.is_private(place,'test') IS NOT TRUE
    OR installation.knows_of(place,'test',human) IS NOT TRUE
    OR drafts.hold_credential_owner(place,human) IS NULL THEN RETURN false; END IF;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION installation.hold_private_test FROM PUBLIC, wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.hold_private_test TO wiblet_drafts;

-- Install as the management writer after strict identity and Test setup.
-- The drafts login cannot read sessions or stage grants directly.
CREATE OR REPLACE FUNCTION installation.hold_test_enrolment(place text, human text, held text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  IF installation.site() IS DISTINCT FROM place
     OR identity.hold_agent_session(held,human) IS NOT TRUE
     OR EXISTS (SELECT FROM drafts.delegations WHERE actor=human)
     OR NOT EXISTS (SELECT FROM identity.session s WHERE s.id=held AND s."userId"=human
       AND s."createdAt" BETWEEN clock_timestamp()-interval '10 minutes' AND clock_timestamp())
  THEN RETURN NULL; END IF;
  IF installation.hold_private_test(place,human) IS NOT TRUE THEN RETURN NULL; END IF;
  RETURN drafts.hold_credential_owner(place,human);
END;
$fn$;
REVOKE ALL ON FUNCTION installation.hold_test_enrolment FROM PUBLIC, wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.hold_test_enrolment TO wiblet_drafts;
