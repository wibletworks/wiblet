-- Management database only, after management.sql and G3 publishing setup.
BEGIN;
CREATE FUNCTION installation.off_pending(held text, who text, place text, wanted text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF wanted IS NULL OR installation.plugin_intent(held,who,place,'test','status',NULL)
    IS DISTINCT FROM wanted THEN RETURN NULL; END IF;
  -- Restoring ownership does not revive a request from before access ended.
  RETURN (SELECT a.id::text FROM installation.installation a
    JOIN installation.sites s ON s.id=place
    JOIN installation.plugin_intents i ON i.site=s.id AND i.destination='test' AND i.actor=who
    WHERE a.single AND i.pending AND i.request=wanted
      AND NOT EXISTS (SELECT FROM releases.ended e WHERE e.site=i.site AND e.destination=i.destination
        AND e.actor=i.actor AND e.at>=i.created));
END $fn$;
REVOKE ALL ON FUNCTION installation.off_pending FROM PUBLIC;
GRANT EXECUTE ON FUNCTION installation.off_pending TO wiblet_drafts;
COMMIT;
