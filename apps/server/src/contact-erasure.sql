-- Erasing a person from Contacts, and a record whose own person withdrew consent to be linked. An administrator installs this after
-- contact-reviews.sql. The ledger entry is what counts: the store carries it out, also when an older copy of it is put back.
BEGIN;
CREATE TABLE installation.contact_erasures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), directory bigint NOT NULL REFERENCES installation.contact_directories,
  ref uuid NOT NULL, asked_by text NOT NULL, asked timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (directory, ref)
);
-- One for each record that was linked to the person then. The plugin that owns it answers for its own copy.
CREATE TABLE installation.contact_erasure_parts (
  erasure uuid NOT NULL REFERENCES installation.contact_erasures, participant jsonb NOT NULL,
  state text NOT NULL DEFAULT 'outstanding' CHECK (state IN ('outstanding', 'erased', 'kept')),
  reason text CHECK (reason ~ '^[A-Za-z0-9_-]{1,64}$'), answered timestamptz,
  PRIMARY KEY (erasure, participant), CHECK ((state = 'kept') = (reason IS NOT NULL)), CHECK ((state = 'outstanding') = (answered IS NULL))
);
CREATE FUNCTION installation.contact_participant(p jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN jsonb_typeof(p) = 'array' AND jsonb_array_length(p) = 4 THEN
    (SELECT bool_and(jsonb_typeof(e) = 'string' AND e #>> '{}' ~ '^[A-Za-z0-9_-]{1,128}$') FROM jsonb_array_elements(p) e) ELSE false END
$fn$;
CREATE FUNCTION installation.erase_contact(scope jsonb, who text, held text, target uuid, linked jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; made uuid;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  SELECT e.id INTO made FROM installation.contact_erasures e WHERE e.directory = d.id AND e.ref = target;
  -- Nothing linked and nothing known means that the store has nobody with this reference.
  IF made IS NOT NULL OR linked IS NULL OR jsonb_typeof(linked) = 'null' OR d.id IS NULL THEN RETURN made; END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(linked) p WHERE NOT installation.contact_participant(p)) THEN RETURN NULL; END IF;
  INSERT INTO installation.contact_erasures (directory, ref, asked_by) VALUES (d.id, target, who) RETURNING id INTO made;
  INSERT INTO installation.contact_erasure_parts (erasure, participant) SELECT made, p FROM jsonb_array_elements(linked) p;
  UPDATE installation.contact_reviews SET closed = clock_timestamp() WHERE directory = d.id AND ref = target AND closed IS NULL;
  PERFORM installation.note_contacts(d.id, 'erased', target::text);
  RETURN made;
END;
$fn$;
CREATE FUNCTION installation.answer_contact_erasure(scope jsonb, who text, held text, target uuid, part jsonb, answer text, why text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL OR answer NOT IN ('erased', 'kept') THEN RETURN false; END IF;
  d := installation.contact_directory(scope);
  UPDATE installation.contact_erasure_parts p SET state = answer, reason = nullif(why, ''), answered = clock_timestamp()
    FROM installation.contact_erasures e WHERE e.id = p.erasure AND e.directory = d.id AND e.id = target AND p.participant = part AND p.state <> 'erased';
  RETURN FOUND;
END;
$fn$;
CREATE FUNCTION installation.read_contact_erasure(scope jsonb, who text, held text, target uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  RETURN (SELECT jsonb_build_object('id', e.id, 'ref', e.ref, 'asked', installation.told(e.asked), 'parts',
      (SELECT coalesce(jsonb_agg(jsonb_build_object('participant', p.participant, 'state', p.state, 'reason', p.reason) ORDER BY p.participant), '[]')
        FROM installation.contact_erasure_parts p WHERE p.erasure = e.id))
    FROM installation.contact_erasures e WHERE e.id = target AND e.directory = d.id);
END;
$fn$;
CREATE FUNCTION installation.withdraw_contact_link(scope jsonb, who text, held text, participant text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; about jsonb := participant::jsonb;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL OR NOT installation.contact_participant(about) THEN RETURN false; END IF;
  d := installation.contact_directory(scope, true);
  IF d.id IS NULL THEN RETURN false; END IF;
  UPDATE installation.contact_reviews r SET closed = clock_timestamp() WHERE r.directory = d.id AND r.participant = about AND r.closed IS NULL;
  IF NOT EXISTS (SELECT FROM installation.contact_ledger l WHERE l.directory = d.id AND l.kind = 'withdrawn' AND l.subject::jsonb = about) THEN
    PERFORM installation.note_contacts(d.id, 'withdrawn', about::text); END IF;
  RETURN true;
END;
$fn$;
REVOKE ALL ON installation.contact_erasures, installation.contact_erasure_parts FROM PUBLIC, wiblet_identity, wiblet_drafts;
REVOKE ALL ON FUNCTION installation.contact_participant, installation.erase_contact, installation.answer_contact_erasure, installation.read_contact_erasure,
  installation.withdraw_contact_link FROM PUBLIC, wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.erase_contact, installation.answer_contact_erasure, installation.read_contact_erasure, installation.withdraw_contact_link TO wiblet_drafts;
COMMIT;
