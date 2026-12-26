-- Who may use an installation's site: inviting people, changing what they may do and taking it away again. Also who
-- approves what they publish. For the owners.
-- Run as the administrator after installation.sql, as one transaction. Safe to repeat. It creates what is absent, never
-- alters a table and by itself gives and takes no right. What a job opens is in internal/persistence/members.sql.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- Links that work once: an invitation, or a new way in for someone who lost their password. Only the SHA-256 of what is in
-- the link is here, so nobody can read one back.
CREATE TABLE IF NOT EXISTS drafts.invitations (
  id text PRIMARY KEY DEFAULT gen_random_uuid(),
  site text NOT NULL,
  hash text NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$'),
  name text NOT NULL,
  email text NOT NULL,
  jobs text[] NOT NULL,
  person text, -- whose new way in it is. Null for an invitation
  boss text NOT NULL, -- the owner who made it. It is worth nothing once they own the site no more
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '7 days',
  ended_at timestamptz,
  CHECK ((person IS NULL) = (cardinality(jobs) > 0))
);
CREATE OR REPLACE FUNCTION drafts.keep_invitation() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.ended_at IS NULL AND to_jsonb(NEW) - 'ended_at' = to_jsonb(OLD) - 'ended_at' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'an invitation can only be ended, once';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_invitation BEFORE UPDATE OR DELETE ON drafts.invitations FOR EACH ROW EXECUTE FUNCTION drafts.keep_invitation();
CREATE OR REPLACE TRIGGER keep_invitations BEFORE TRUNCATE ON drafts.invitations FOR EACH STATEMENT EXECUTE FUNCTION drafts.keep_invitation();

-- What the owners did about people, and who came in with a link. Never a link or a password. It is also the receipt of each
-- request, so one sent twice is done once.
CREATE TABLE IF NOT EXISTS drafts.access_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  site text NOT NULL,
  actor text NOT NULL CHECK (actor <> ''),
  what text NOT NULL CHECK (what <> ''),
  about text,  -- whose access it was
  named text,  -- what they were called then, for someone who never came
  jobs text[], -- what they may do since
  was text[],  -- and what they could do before
  operation text,
  request jsonb,
  UNIQUE (site, actor, operation),
  CHECK ((operation IS NULL) = (request IS NULL))
);
CREATE OR REPLACE TRIGGER keep_activity BEFORE UPDATE OR DELETE OR TRUNCATE ON drafts.access_events
  FOR EACH STATEMENT EXECUTE FUNCTION drafts.keep_activity();

-- **Locks, always in this order:** this turn, one's own session, the other person's sessions, then the site's turn, its
-- destinations, its drafts by ID and the grants. Whoever wants to change someone's access or end their sessions takes this
-- turn first, before even their own session: two owners who remove each other would otherwise wait for each other. Once
-- someone's sessions are held, nothing of theirs is under way, so the rest can wait for nobody who waits for it.
CREATE OR REPLACE FUNCTION installation.people_turn()
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT pg_advisory_xact_lock(hashtextextended('wiblet people', 0));
$fn$;

CREATE OR REPLACE FUNCTION installation.told(at timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$ SELECT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') $fn$;
-- Whoever claimed the installation. Their access can't be changed here.
CREATE OR REPLACE FUNCTION installation.claimed_by(person text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM installation.installation i WHERE i.owner = person);
$fn$;
-- Whether someone can do anything on this site now, however they got it.
CREATE OR REPLACE FUNCTION installation.has_access(place text, person text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = person) AND (installation.claimed_by(person) OR cardinality(drafts.jobs_of(place, person)) > 0
    OR EXISTS (SELECT FROM drafts.draft_grants g WHERE g.site = place AND g.actor = person AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()))
    OR EXISTS (SELECT FROM drafts.draft_creators c WHERE c.site = place AND c.actor = person AND (c.expires_at IS NULL OR c.expires_at > clock_timestamp()))
    OR EXISTS (SELECT FROM drafts.link_grants l WHERE l.site = place AND l.actor = person AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())) -- a picture is something to see too
    OR EXISTS (SELECT FROM releases.grants r WHERE r.site = place AND r.actor = person AND (r.expires_at IS NULL OR r.expires_at > clock_timestamp())));
$fn$;

-- give_jobs with everything around it: the destinations first, then who may prepare, approve and publish there. A right that
-- stays isn't touched, because one that ends takes its approvals with it.
CREATE OR REPLACE FUNCTION installation.set_jobs(place text, them text, wanted text[], boss text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
BEGIN
  PERFORM pg_advisory_xact_lock(drafts.structure_turn(place));
  PERFORM 1 FROM releases.destinations d WHERE d.site = place ORDER BY d.id FOR UPDATE;
  PERFORM drafts.give_jobs(place, them, wanted, boss);
  PERFORM releases.give_acts(place, them, wanted);
  IF NOT 'owner' = ANY (wanted) THEN UPDATE drafts.invitations v SET ended_at = clock_timestamp() WHERE v.site = place AND v.boss = them AND v.ended_at IS NULL; END IF;
END;
$fn$;

-- Who may approve at a destination beside this person, and can sign in to do it.
CREATE OR REPLACE FUNCTION installation.others_who_approve(place text, dest text, them text)
RETURNS TABLE (name text) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT u.name FROM releases.grants g JOIN identity."user" u ON u.id = g.actor WHERE g.site = place AND g.destination = dest AND g.action = 'approve' AND g.actor <> them
    AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()) AND EXISTS (SELECT FROM identity.account a WHERE a."userId" = u.id) ORDER BY lower(u.name);
$fn$;
CREATE OR REPLACE FUNCTION installation.is_private(place text, dest text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT (SELECT t.body ->> 'access' FROM releases.terms t WHERE t.site = place AND t.destination = dest ORDER BY t.version DESC LIMIT 1) IS NOT DISTINCT FROM 'private';
$fn$;
-- Whether someone may know that a destination is there. A private stage tells nobody without a part in it.
CREATE OR REPLACE FUNCTION installation.knows_of(place text, dest text, them text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT NOT installation.is_private(place, dest)
    OR EXISTS (SELECT FROM releases.grants g WHERE g.site = place AND g.destination = dest AND g.actor = them AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()));
$fn$;
-- One change, for an owner. See change_people, and call that.
CREATE OR REPLACE FUNCTION installation.decide_people(place text, who text, attempt text, asked jsonb, proof text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
DECLARE
  act text := asked ->> 'do';
  them text := asked ->> 'person';
  mail text := lower(asked ->> 'email');
  wanted text[] := '{}';
  before text[];
  prior record;
  known record;
  made record;
  issues jsonb;
  rules record;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN RAISE EXCEPTION 'change_people requires READ COMMITTED'; END IF;
  PERFORM installation.people_turn();
  -- An agent never owns a site.
  PERFORM 1 FROM drafts.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE;
  IF NOT FOUND OR EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who) THEN RETURN '{"status": "denied"}'; END IF;
  -- The parts each request has, and no others.
  IF coalesce(attempt, '') = '' OR jsonb_typeof(asked) IS DISTINCT FROM 'object' OR NOT (CASE act
    WHEN 'invite' THEN asked - '{do,name,email,jobs}'::text[] = '{}' AND asked ?& '{name,email,jobs}'
    WHEN 'change' THEN asked - '{do,person,was,jobs}'::text[] = '{}' AND asked ?& '{person,was,jobs}'
    WHEN 'remove' THEN asked - '{do,person}'::text[] = '{}' AND asked ? 'person'
    WHEN 'link' THEN asked - '{do,person}'::text[] = '{}' AND asked ? 'person'
    WHEN 'take-back' THEN asked - '{do,invitation}'::text[] = '{}' AND asked ? 'invitation'
    WHEN 'approval' THEN asked - '{do,destination,version,independent}'::text[] = '{}' AND asked ?& '{destination,version,independent}' AND jsonb_typeof(asked -> 'independent') = 'boolean'
    ELSE false END) OR asked ? 'jobs' AND jsonb_typeof(asked -> 'jobs') <> 'array' OR act IN ('invite', 'link') AND coalesce(proof, '') !~ '^[0-9a-f]{64}$' THEN RETURN '{"status": "invalid"}'; END IF;
  SELECT e.request INTO prior FROM drafts.access_events e WHERE e.site = place AND e.actor = who AND e.operation = attempt;
  IF FOUND THEN
    -- The link was in the first answer and is nowhere else.
    RETURN jsonb_build_object('status', CASE WHEN prior.request <> asked THEN 'mismatch' WHEN act IN ('invite', 'link') THEN 'repeated' ELSE 'saved' END);
  END IF;

  IF act IN ('invite', 'change') THEN
    IF NOT asked -> 'jobs' <@ '["editor", "reviewer", "owner"]' THEN RETURN '{"status": "invalid"}'; END IF;
    -- An owner has the other two already.
    wanted := CASE WHEN asked -> 'jobs' ? 'owner' THEN '{owner}' ELSE ARRAY(SELECT DISTINCT j FROM jsonb_array_elements_text(asked -> 'jobs') j ORDER BY j) END;
    IF cardinality(wanted) = 0 THEN issues := '{"jobs": "Choose at least one."}'; END IF;
  END IF;

  IF act = 'invite' THEN
    SELECT u.id INTO known FROM identity."user" u WHERE lower(u.email) = mail;
    issues := jsonb_strip_nulls(coalesce(issues, '{}') || jsonb_build_object(
      'name', CASE WHEN coalesce(asked ->> 'name', '') = '' THEN 'Type their name on one line, up to 100 characters.' END,
      'email', CASE WHEN coalesce(mail, '') = '' THEN 'That isn’t an email address someone can sign in with. Check it.'
        WHEN known.id IS NOT NULL AND installation.has_access(place, known.id) THEN 'Someone with this address has access already. You can change what they may do instead.'
        WHEN EXISTS (SELECT FROM drafts.invitations v WHERE v.site = place AND v.email = mail AND v.person IS NULL AND v.ended_at IS NULL AND v.expires_at > clock_timestamp())
          THEN 'There is an open invitation for this address. Take that one back first.' END));
    IF issues <> '{}' THEN RETURN jsonb_build_object('status', 'invalid', 'issues', issues); END IF;
    INSERT INTO drafts.invitations (site, hash, name, email, jobs, boss) VALUES (place, proof, asked ->> 'name', mail, wanted, who) RETURNING * INTO made;
    INSERT INTO drafts.access_events (site, actor, what, named, jobs, operation, request) VALUES (place, who, 'invited', made.name, wanted, attempt, asked);
    RETURN jsonb_build_object('status', 'saved', 'invitation', made.id, 'endsAt', installation.told(made.expires_at));
  ELSIF act = 'take-back' THEN
    UPDATE drafts.invitations v SET ended_at = clock_timestamp() WHERE v.site = place AND v.id = asked ->> 'invitation' AND v.ended_at IS NULL AND v.expires_at > clock_timestamp() RETURNING * INTO made;
    IF NOT FOUND THEN RETURN '{"status": "stale"}'; END IF;
    INSERT INTO drafts.access_events (site, actor, what, about, named, operation, request) VALUES (place, who, 'took-back', made.person, made.name, attempt, asked);
    RETURN '{"status": "saved"}';
  END IF;

  IF act = 'approval' THEN
    PERFORM 1 FROM releases.destinations d WHERE d.site = place AND d.id = asked ->> 'destination' FOR UPDATE; -- a switch under way ends first
    SELECT p.version, p.independent INTO rules FROM releases.policies p WHERE p.site = place AND p.destination = asked ->> 'destination' ORDER BY p.version DESC LIMIT 1;
    IF NOT FOUND OR asked -> 'version' <> to_jsonb(rules.version) OR NOT installation.knows_of(place, asked ->> 'destination', who) THEN RETURN '{"status": "stale"}'; END IF;
    -- Without anyone else, nothing the owner worked on could go out.
    IF asked -> 'independent' = 'true' AND NOT EXISTS (SELECT FROM installation.others_who_approve(place, asked ->> 'destination', who)) THEN
      RETURN '{"status": "invalid", "issues": {"independent": "Nobody else may approve yet. Under People, make someone a Reviewer or an Owner first."}}'; END IF;
    IF asked -> 'independent' <> to_jsonb(rules.independent) THEN
      INSERT INTO releases.policies (site, destination, version, independent) VALUES (place, asked ->> 'destination', rules.version + 1, (asked ->> 'independent')::boolean); -- which ends the approvals given under the old one
    END IF;
    IF asked -> 'independent' = 'false' THEN PERFORM releases.give_acts(place, o.actor, '{owner}', asked ->> 'destination') FROM drafts.site_owners o WHERE o.site = place
      AND EXISTS (SELECT FROM releases.grants g WHERE g.site = place AND g.destination = asked ->> 'destination' AND g.actor = o.actor); END IF; -- not whom the operator took everything there from
    INSERT INTO drafts.access_events (site, actor, what, operation, request) VALUES (place, who, 'approval', attempt, asked);
    RETURN '{"status": "saved"}';
  END IF;

  -- The rest is about someone who has access now.
  SELECT u.id, u.name, u.email INTO known FROM identity."user" u WHERE u.id = them;
  IF NOT FOUND OR NOT installation.has_access(place, them) THEN RETURN '{"status": "stale"}'; END IF;
  -- So a site always keeps an owner: the one who asks owns it still, and the next one to ask waits its turn.
  IF them = who THEN RETURN '{"status": "denied", "why": "self"}'; END IF;
  IF installation.claimed_by(them) THEN RETURN '{"status": "denied", "why": "first"}'; END IF;
  before := drafts.jobs_of(place, them);
  IF act = 'link' THEN
    UPDATE drafts.invitations v SET ended_at = clock_timestamp() WHERE v.site = place AND v.person = them AND v.ended_at IS NULL; -- one at a time
    INSERT INTO drafts.invitations (site, hash, name, email, jobs, person, boss) VALUES (place, proof, known.name, known.email, '{}', them, who) RETURNING * INTO made;
    INSERT INTO drafts.access_events (site, actor, what, about, named, operation, request) VALUES (place, who, 'made-link', them, known.name, attempt, asked);
    RETURN jsonb_build_object('status', 'saved', 'invitation', made.id, 'endsAt', installation.told(made.expires_at));
  END IF;
  IF act = 'change' THEN
    IF issues IS NOT NULL THEN RETURN jsonb_build_object('status', 'invalid', 'issues', issues); END IF;
    IF asked -> 'was' <> to_jsonb(before) THEN RETURN '{"status": "stale"}'; END IF; -- it was decided on something else
  END IF;
  -- What they have under way ends first, and what they send next waits.
  PERFORM 1 FROM identity.session s WHERE s."userId" = them ORDER BY s.id FOR UPDATE;
  PERFORM installation.set_jobs(place, them, wanted, who);
  IF act = 'remove' THEN
    UPDATE drafts.invitations v SET ended_at = clock_timestamp() WHERE v.site = place AND (v.person = them OR v.email = lower(known.email)) AND v.ended_at IS NULL; -- also one for a person who then came in another way
    PERFORM set_config('wiblet.ending', 'owner', true); -- for the record of it, in activity.sql
    DELETE FROM identity.session s WHERE s."userId" = them;
    DELETE FROM identity.account a WHERE a."userId" = them; -- their password, so they can't sign in again either
  END IF;
  INSERT INTO drafts.access_events (site, actor, what, about, named, jobs, was, operation, request)
    VALUES (place, who, CASE act WHEN 'remove' THEN 'removed' ELSE 'changed' END, them, known.name, wanted, before, attempt, asked);
  RETURN '{"status": "saved"}';
END;
$fn$;
-- One change to who has access. Answers {status, and invitation and endsAt, issues, or why: 'self' or 'first'}. The same
-- request again is done once, and gets the same answer, or `repeated` where the first one had a link.
--   {do: 'invite', name, email, jobs}, with the SHA-256 of the link's code
--   {do: 'change', person, was, jobs}, where `was` is what the asker saw
--   {do: 'remove', person}
--   {do: 'link', person}, a new way in, with the SHA-256 of its code
--   {do: 'take-back', invitation}
--   {do: 'approval', destination, version, independent}, whether nobody approves what they worked on
CREATE OR REPLACE FUNCTION installation.change_people(place text, who text, attempt text, asked jsonb, proof text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  said jsonb := installation.decide_people(place, who, attempt, asked, proof);
BEGIN
  IF said ->> 'status' NOT IN ('saved', 'repeated') THEN
    INSERT INTO drafts.refused_saves (actor, site, operation, outcome) VALUES (who, place, attempt, said ->> 'status');
  END IF;
  RETURN said;
END;
$fn$;

-- The link this is the hash of, if it still works: not used, taken back or over, from someone who still owns the site.
CREATE OR REPLACE FUNCTION installation.open_invitation(proof text)
RETURNS SETOF drafts.invitations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT v.* FROM drafts.invitations v WHERE v.hash = proof AND v.ended_at IS NULL AND v.expires_at > clock_timestamp()
    AND EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = v.site AND o.actor = v.boss)
    AND CASE WHEN v.person IS NULL THEN NOT EXISTS (SELECT FROM identity."user" u WHERE lower(u.email) = v.email AND installation.has_access(v.site, u.id))
      ELSE installation.has_access(v.site, v.person) AND NOT installation.claimed_by(v.person) END;
$fn$;
-- What its page shows before anyone has signed in, and null for any other. With `hold`, nobody can end or use it until this
-- transaction ends.
CREATE OR REPLACE FUNCTION installation.read_invitation(proof text, hold boolean DEFAULT false)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
BEGIN
  IF hold THEN PERFORM installation.people_turn(); END IF;
  RETURN (SELECT json_build_object('person', v.person, 'name', v.name, 'email', v.email, 'jobs', v.jobs, 'endsAt', installation.told(v.expires_at),
      'by', (SELECT u.name FROM identity."user" u WHERE u.id = v.boss), 'site', (SELECT s.name FROM installation.sites s WHERE s.id = v.site))
    FROM installation.open_invitation(proof) v);
END;
$fn$;
-- Spends the link for the person it was made for, whose account and new password are in this same transaction. Asks again,
-- so it can't be used by itself. Sessions from before end.
CREATE OR REPLACE FUNCTION installation.finish_invitation(proof text, arrived text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
DECLARE
  held drafts.invitations;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN RAISE EXCEPTION 'joining requires READ COMMITTED'; END IF;
  PERFORM installation.people_turn();
  SELECT * INTO held FROM installation.open_invitation(proof);
  IF NOT FOUND OR held.person <> arrived OR NOT EXISTS (SELECT FROM identity."user" u WHERE u.id = arrived AND lower(u.email) = held.email) THEN
    RAISE EXCEPTION 'this link cannot be used'; END IF;
  PERFORM set_config('wiblet.ending', 'owner', true);
  DELETE FROM identity.session s WHERE s."userId" = arrived;
  UPDATE drafts.invitations v SET ended_at = clock_timestamp() WHERE v.id = held.id;
  IF held.person IS NULL THEN
    PERFORM installation.set_jobs(held.site, arrived, held.jobs, held.boss);
  ELSE
    -- Completing an owner-assisted account recovery ends creator-bound
    -- keys. Merely requesting a link or signing out does not.
    PERFORM drafts.end_owner_keys(held.site, arrived, held.boss);
  END IF;
  INSERT INTO drafts.access_events (site, actor, what, about, named, jobs) VALUES (held.site, arrived, CASE WHEN held.person IS NULL THEN 'joined' ELSE 'used-link' END, arrived, held.name, nullif(held.jobs, '{}'));
END;
$fn$;

-- Ends the open links that are a new way in for this person. For when they choose a password themselves. Take the people turn first.
CREATE OR REPLACE FUNCTION installation.end_links(them text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  UPDATE drafts.invitations v SET ended_at = clock_timestamp() WHERE v.person = them AND v.ended_at IS NULL;
$fn$;

-- Everyone with access, the open invitations and what was done about people, for an owner. Null for anyone else. `jobs` is
-- empty for someone who got their access another way, and `has` then counts what that is.
CREATE OR REPLACE FUNCTION installation.read_people(place text, who text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('people', (SELECT coalesce(json_agg(json_strip_nulls(json_build_object('id', u.id, 'name', u.name, 'email', u.email, 'you', u.id = who, 'first', installation.claimed_by(u.id),
        'jobs', drafts.jobs_of(place, u.id), 'agents', (SELECT count(*) FROM drafts.delegations d WHERE d.site = place AND d.sponsor = u.id AND d.expires_at > clock_timestamp()),
        'lastSignIn', (SELECT installation.told(max(s.at)) FROM drafts.sign_ins s WHERE s.actor = u.id AND s.what = 'signed-in'),
        'link', (SELECT json_build_object('id', v.id, 'endsAt', installation.told(v.expires_at)) FROM drafts.invitations v WHERE v.site = place AND v.person = u.id AND v.ended_at IS NULL AND v.expires_at > clock_timestamp()),
        'has', CASE WHEN cardinality(drafts.jobs_of(place, u.id)) = 0 THEN json_build_object(
          'create', EXISTS (SELECT FROM drafts.draft_creators c WHERE c.site = place AND c.actor = u.id AND (c.expires_at IS NULL OR c.expires_at > clock_timestamp())),
          'read', (SELECT count(DISTINCT g.name) FROM drafts.draft_grants g WHERE g.site = place AND g.actor = u.id AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())),
          'save', (SELECT count(DISTINCT g.name) FROM drafts.draft_grants g WHERE g.site = place AND g.actor = u.id AND g.action = 'save' AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()))) END,
        'acts', (SELECT coalesce(json_agg(DISTINCT r.action), '[]') FROM releases.grants r WHERE r.site = place AND r.actor = u.id AND (r.expires_at IS NULL OR r.expires_at > clock_timestamp()))))
      ORDER BY installation.claimed_by(u.id) DESC, lower(u.name), u.id), '[]') FROM identity."user" u WHERE installation.has_access(place, u.id)),
    'invitations', (SELECT coalesce(json_agg(json_build_object('id', v.id, 'name', v.name, 'email', v.email, 'jobs', v.jobs, 'endsAt', installation.told(v.expires_at),
        'by', (SELECT u.name FROM identity."user" u WHERE u.id = v.boss)) ORDER BY v.at, v.id), '[]')
      FROM drafts.invitations v WHERE v.site = place AND v.person IS NULL AND v.ended_at IS NULL AND v.expires_at > clock_timestamp()))
  WHERE EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who);
$fn$;
-- The newest 50, or the 50 before one.
CREATE OR REPLACE FUNCTION installation.read_access_events(place text, who text, before bigint)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('more', count(*) > 50, 'events', coalesce(json_agg(json_strip_nulls(json_build_object('id', n.id, 'at', installation.told(n.at), 'what', n.what, 'jobs', n.jobs, 'was', n.was, 'independent', n.request -> 'independent',
      -- Only where there are several.
      'stage', (SELECT d.label FROM releases.destinations d WHERE d.site = place AND d.id = n.request ->> 'destination' AND installation.knows_of(place, d.id, who) AND EXISTS (SELECT FROM releases.destinations o WHERE o.site = place AND o.id <> d.id)),
      'by', (SELECT u.name FROM identity."user" u WHERE u.id = n.actor), 'about', coalesce((SELECT u.name FROM identity."user" u WHERE u.id = n.about), n.named))) ORDER BY n.id DESC) FILTER (WHERE n.n <= 50), '[]'))
  FROM (SELECT e.*, row_number() OVER (ORDER BY e.id DESC) AS n FROM drafts.access_events e WHERE e.site = place AND (before IS NULL OR e.id < before) ORDER BY e.id DESC LIMIT 51) n
  HAVING EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who);
$fn$;

-- Where this site is published and who may approve there, for an owner. Null for anyone else.
CREATE OR REPLACE FUNCTION installation.read_settings(place text, who text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('destinations', (SELECT coalesce(json_agg(json_build_object('id', d.id, 'label', d.label, 'url', d.url, 'private', installation.is_private(place, d.id), 'version', p.version, 'independent', p.independent,
      'others', (SELECT coalesce(json_agg(x.name), '[]') FROM installation.others_who_approve(place, d.id, who) x)) ORDER BY array_position('{dev,test,production}', d.id), d.id), '[]')
    FROM releases.destinations d CROSS JOIN LATERAL (SELECT r.version, r.independent FROM releases.policies r WHERE r.site = d.site AND r.destination = d.id ORDER BY r.version DESC LIMIT 1) p WHERE d.site = place AND installation.knows_of(place, d.id, who)))
  WHERE EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who);
$fn$;

REVOKE ALL ON FUNCTION installation.people_turn, installation.claimed_by, installation.has_access, installation.is_private, installation.knows_of, installation.set_jobs, installation.decide_people, installation.change_people, installation.open_invitation,
  installation.read_invitation, installation.finish_invitation, installation.end_links, installation.read_people, installation.read_access_events, installation.others_who_approve, installation.read_settings FROM PUBLIC;
GRANT EXECUTE ON FUNCTION installation.change_people, installation.read_people, installation.read_access_events, installation.read_settings TO wiblet_drafts;
GRANT EXECUTE ON FUNCTION installation.read_invitation, installation.finish_invitation, installation.end_links TO wiblet_identity;
