-- Isolated G3 management fixture only. Provision as the installation owner.
BEGIN;
CREATE TABLE installation.plugin_intents (
  site text NOT NULL, destination text NOT NULL CHECK (destination IN ('dev','test','production')),
  actor text NOT NULL, request text NOT NULL CHECK (request ~ '^[0-9a-f]{64}$'),
  pending boolean NOT NULL DEFAULT true, created timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (site, destination, actor, request)
);
REVOKE ALL ON installation.plugin_intents FROM PUBLIC, wiblet_drafts, wiblet_identity;
CREATE UNIQUE INDEX plugin_intent_current ON installation.plugin_intents(site,destination,actor) WHERE pending;

CREATE FUNCTION installation.plugin_intent(held text, who text, place text, dest text, action text, wanted text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s'
AS $fn$
DECLARE prior text;
BEGIN
  IF NOT identity.hold_session(held, who) THEN RETURN NULL; END IF;
  PERFORM 1 FROM drafts.site_owners o WHERE o.site=place AND o.actor=who FOR SHARE;
  IF NOT FOUND OR EXISTS (SELECT FROM drafts.delegations d WHERE d.actor=who) THEN RETURN NULL; END IF;
  PERFORM 1 FROM releases.destinations d WHERE d.site=place AND d.id=dest FOR UPDATE;
  IF NOT FOUND OR installation.knows_of(place,dest,who) IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT i.request INTO prior FROM installation.plugin_intents i
    WHERE i.site=place AND i.destination=dest AND i.actor=who AND i.pending FOR UPDATE;
  IF action='status' AND wanted IS NULL THEN RETURN coalesce(prior,'empty'); END IF;
  IF wanted IS NULL OR wanted !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  IF action='eligible' THEN
    IF EXISTS (SELECT FROM installation.plugin_intents i WHERE i.site=place AND i.destination=dest
               AND i.actor=who AND i.request=wanted AND NOT i.pending) THEN RETURN 'withdrawn'; END IF;
    RETURN 'eligible';
  END IF;
  IF action='intent' THEN
    IF prior=wanted THEN RETURN 'recorded'; END IF;
    IF prior IS NOT NULL THEN RETURN 'conflict'; END IF;
    INSERT INTO installation.plugin_intents(site,destination,actor,request)
      VALUES(place,dest,who,wanted) ON CONFLICT DO NOTHING;
    IF FOUND THEN RETURN 'recorded'; END IF;
    RETURN 'conflict';
  END IF;
  IF action='withdraw' AND prior=wanted THEN
    UPDATE installation.plugin_intents i SET pending=false
      WHERE i.site=place AND i.destination=dest AND i.actor=who AND i.request=wanted AND i.pending;
    IF FOUND THEN RETURN 'withdrawn'; END IF;
  END IF;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION installation.plugin_intent FROM PUBLIC;
GRANT EXECUTE ON FUNCTION installation.plugin_intent TO wiblet_drafts;
COMMIT;
