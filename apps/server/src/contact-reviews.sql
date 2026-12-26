-- A second person's decision about one link between a contact and one participant of one record. An administrator installs this
-- after contact-authority.sql. It has references and no names: whoever decides sees the person in the Contacts store.
BEGIN;
CREATE TABLE installation.contact_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  directory bigint NOT NULL REFERENCES installation.contact_directories, grant_id uuid NOT NULL REFERENCES installation.contact_grants,
  action text NOT NULL CHECK (action IN ('link', 'detach')), ref uuid NOT NULL, participant jsonb NOT NULL,
  -- The contact's revision and the slot's version when it was asked. Either one moving on makes the decision void.
  revision bigint NOT NULL, expected bigint NOT NULL, evidence text NOT NULL CHECK (evidence ~ '^[A-Za-z0-9_-]{1,128}$'),
  created timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL DEFAULT clock_timestamp() + interval '24 hours',
  approved boolean, reviewer text, review_grant uuid REFERENCES installation.contact_grants, decided timestamptz,
  closed timestamptz,
  CHECK ((approved IS NULL) = (reviewer IS NULL) AND (approved IS NULL) = (review_grant IS NULL) AND (approved IS NULL) = (decided IS NULL))
);
CREATE INDEX open_contact_reviews ON installation.contact_reviews (directory, expires) WHERE closed IS NULL;
CREATE FUNCTION installation.keep_contact_review() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  -- One decision, and one end. Neither changes what was asked, or the other.
  IF TG_OP = 'UPDATE' AND OLD.closed IS NULL AND (
    OLD.approved IS NULL AND NEW.approved IS NOT NULL AND to_jsonb(NEW) - '{approved,reviewer,review_grant,decided}'::text[] = to_jsonb(OLD) - '{approved,reviewer,review_grant,decided}'::text[]
    OR NEW.closed IS NOT NULL AND to_jsonb(NEW) - 'closed' = to_jsonb(OLD) - 'closed') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'a contact review is decided once';
END;
$fn$;
CREATE TRIGGER keep_review BEFORE UPDATE OR DELETE ON installation.contact_reviews FOR EACH ROW EXECUTE FUNCTION installation.keep_contact_review();

-- Whether a grant reaches this contact and this source.
CREATE FUNCTION installation.contact_grant_reaches(g installation.contact_grants, who uuid, participant jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT (g.contacts IS NULL OR who = ANY (g.contacts))
    AND g.sources @> jsonb_build_array(jsonb_build_object('source', participant->0, 'instance', participant->1))
$fn$;
CREATE FUNCTION installation.ask_contact_review(scope jsonb, who text, bound text, asked jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; g installation.contact_grants; made uuid;
BEGIN
  IF NOT installation.contact_session(who, bound) THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  g := installation.live_contact_grant(d.id, scope->>'digest', who, 'use');
  IF g.id IS NULL OR NOT 'contacts_directory_' || (asked->>'action') || '_v1' = ANY (g.operations)
    OR NOT installation.contact_grant_reaches(g, (asked->>'ref')::uuid, asked->'participant') THEN RETURN NULL; END IF;
  -- Asking again for the same thing, after a lost answer, is the same request.
  SELECT r.id INTO made FROM installation.contact_reviews r WHERE r.grant_id = g.id AND r.closed IS NULL AND r.approved IS NULL AND r.expires > clock_timestamp()
    AND r.action = asked->>'action' AND r.ref = (asked->>'ref')::uuid AND r.participant = asked->'participant' AND r.revision = (asked->>'revision')::bigint
    AND r.expected = (asked->>'expected')::bigint AND r.evidence = asked->>'evidence';
  IF made IS NOT NULL THEN RETURN made; END IF;
  IF (SELECT count(*) FROM installation.contact_reviews r WHERE r.grant_id = g.id AND r.closed IS NULL AND r.expires > clock_timestamp()) >= 50 THEN RETURN NULL; END IF;
  INSERT INTO installation.contact_reviews (directory, grant_id, action, ref, participant, revision, expected, evidence)
    VALUES (d.id, g.id, asked->>'action', (asked->>'ref')::uuid, asked->'participant', (asked->>'revision')::bigint, (asked->>'expected')::bigint, asked->>'evidence') RETURNING id INTO made;
  RETURN made;
END;
$fn$;
-- What this person may decide: never their own request, and never one from somebody who gave them the grant or has it from them.
CREATE FUNCTION installation.contact_reviews_for(scope jsonb, who text, bound text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; mine installation.contact_grants;
BEGIN
  IF NOT installation.contact_session(who, bound) THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  mine := installation.live_contact_grant(d.id, scope->>'digest', who, 'review');
  IF mine.id IS NULL THEN RETURN NULL; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'action', r.action, 'ref', r.ref, 'participant', r.participant, 'revision', r.revision,
      'expected', r.expected, 'evidence', r.evidence, 'actor', g.actor, 'expires', installation.told(r.expires)) ORDER BY r.created, r.id), '[]')
    FROM installation.contact_reviews r JOIN installation.contact_grants g ON g.id = r.grant_id
    WHERE r.directory = d.id AND r.closed IS NULL AND r.approved IS NULL AND r.expires > clock_timestamp() AND who NOT IN (g.actor, g.sponsor) AND mine.sponsor <> g.actor
      AND installation.contact_grant_reaches(mine, r.ref, r.participant)
      AND (installation.live_contact_grant(d.id, scope->>'digest', g.actor, 'use')).id = g.id);
END;
$fn$;
CREATE FUNCTION installation.decide_contact_review(scope jsonb, who text, bound text, target uuid, yes boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; mine installation.contact_grants;
BEGIN
  IF NOT installation.contact_session(who, bound) THEN RETURN false; END IF;
  d := installation.contact_directory(scope);
  mine := installation.live_contact_grant(d.id, scope->>'digest', who, 'review');
  -- Null when the grant ran out between the two reads.
  IF mine.id IS NULL OR (installation.contact_reviews_for(scope, who, bound) @> jsonb_build_array(jsonb_build_object('id', target))) IS NOT TRUE THEN RETURN false; END IF;
  UPDATE installation.contact_reviews SET approved = yes, reviewer = who, review_grant = mine.id, decided = clock_timestamp() WHERE id = target;
  RETURN FOUND;
END;
$fn$;
-- What was approved for this person's current grant, while the reviewer still has theirs.
CREATE FUNCTION installation.approved_contact_reviews(scope jsonb, who text, bound text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; g installation.contact_grants;
BEGIN
  IF NOT installation.contact_session(who, bound) THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  g := installation.live_contact_grant(d.id, scope->>'digest', who, 'use');
  IF g.id IS NULL THEN RETURN NULL; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'action', r.action, 'ref', r.ref, 'participant', r.participant, 'revision', r.revision,
      'expected', r.expected, 'evidence', r.evidence, 'reviewer', r.reviewer, 'expires', floor(extract(epoch FROM r.expires) * 1000))), '[]')
    FROM installation.contact_reviews r WHERE r.grant_id = g.id AND r.approved AND r.closed IS NULL AND r.expires > clock_timestamp()
      AND (installation.live_contact_grant(d.id, scope->>'digest', r.reviewer, 'review')).id = r.review_grant);
END;
$fn$;
-- Before a restored store opens: nothing approved earlier counts any more, and every detachment that was approved is carried out there again.
CREATE FUNCTION installation.close_contact_reviews(scope jsonb, who text, held text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  IF d.id IS NULL THEN RETURN NULL; END IF;
  UPDATE installation.contact_reviews SET closed = clock_timestamp() WHERE directory = d.id AND closed IS NULL;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'ref', r.ref, 'participant', r.participant, 'expected', r.expected,
      'evidence', r.evidence, 'actor', g.actor, 'reviewer', r.reviewer) ORDER BY r.decided, r.id), '[]')
    FROM installation.contact_reviews r JOIN installation.contact_grants g ON g.id = r.grant_id
    WHERE r.directory = d.id AND r.action = 'detach' AND r.approved AND g.package = scope->>'digest');
END;
$fn$;

REVOKE ALL ON installation.contact_reviews FROM PUBLIC, wiblet_identity, wiblet_drafts;
REVOKE ALL ON FUNCTION installation.keep_contact_review, installation.contact_grant_reaches, installation.ask_contact_review, installation.contact_reviews_for,
  installation.decide_contact_review, installation.approved_contact_reviews, installation.close_contact_reviews FROM PUBLIC, wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.ask_contact_review, installation.contact_reviews_for, installation.decide_contact_review,
  installation.approved_contact_reviews, installation.close_contact_reviews TO wiblet_drafts;
COMMIT;
