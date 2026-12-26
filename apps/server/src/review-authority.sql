-- Who may review uncertain Test jobs, which ones, and until when: attention-host/authority.md. An administrator installs this once, after
-- ordinary setup and strict sign-in. The caller holds PEOPLE_TURN. Nothing here holds a visitor's words, a job's key or a provider's answer.
BEGIN;
-- One review queue: this installation's site and the Test stage it is paired with now. `epoch` counts every change to who may do what, and
-- `digest` seals it to all changes before it. The Test database keeps the latest of both, so that either database going back in time shows.
CREATE TABLE installation.review_queues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  installation text NOT NULL, workspace text NOT NULL, site text NOT NULL, destination text NOT NULL,
  name uuid NOT NULL, bridge bigint NOT NULL CHECK (bridge > 0), paired bigint NOT NULL,
  epoch bigint NOT NULL DEFAULT 0, digest text NOT NULL DEFAULT '',
  UNIQUE (installation, workspace, site, destination)
);
CREATE TABLE installation.review_ledger (
  queue uuid NOT NULL REFERENCES installation.review_queues, epoch bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('paired', 'granted', 'ended', 'duty')), subject text NOT NULL, who text NOT NULL, digest text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY (queue, epoch)
);
-- The name a review goes by. It says nothing of the receipt, and one receipt keeps one name.
CREATE TABLE installation.review_cases (
  resource uuid PRIMARY KEY DEFAULT gen_random_uuid(), queue uuid NOT NULL REFERENCES installation.review_queues, receipt uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (queue, receipt)
);
CREATE TABLE installation.review_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), queue uuid NOT NULL REFERENCES installation.review_queues,
  actor text NOT NULL, agent boolean NOT NULL,
  sponsor text NOT NULL, owner text NOT NULL, -- the owner who gave it, and their tenure and sign-in at the time
  known bigint NOT NULL, -- the last thing done about this person's access when it was given
  rights text[] NOT NULL CHECK (rights <@ '{status,request,acknowledge,handled}' AND 'status' = ANY (rights)),
  resources uuid[], -- null is every review, also later ones
  created timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
  ended timestamptz, ended_by text,
  CHECK (expires > created AND expires <= created + interval '30 days 1 minute'), CHECK ((ended IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX one_review_grant ON installation.review_grants (queue, actor) WHERE ended IS NULL;
-- The one person an overdue review goes to.
CREATE TABLE installation.review_duty (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, queue uuid NOT NULL REFERENCES installation.review_queues, grant_id uuid NOT NULL REFERENCES installation.review_grants,
  who text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- What someone asked for, saved before the Test database hears of it, and then what came of it. No outcome means that nobody knows yet.
CREATE TABLE installation.review_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, queue uuid NOT NULL REFERENCES installation.review_queues, grant_id uuid NOT NULL REFERENCES installation.review_grants,
  epoch bigint NOT NULL, session_hash text, -- null for an agent
  action text NOT NULL CHECK (action IN ('request', 'acknowledge', 'handled')), resource uuid NOT NULL REFERENCES installation.review_cases,
  request uuid NOT NULL, base bigint NOT NULL CHECK (base > 0), ticket text NOT NULL CHECK (ticket ~ '^[0-9a-f]{64}$'), command text NOT NULL CHECK (command ~ '^[0-9a-f]{64}$'),
  at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (queue, request)
);
CREATE TABLE installation.review_outcomes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, request bigint NOT NULL UNIQUE REFERENCES installation.review_requests,
  saved boolean NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Every change that takes or gives rights here, saved with that change. It is pending until the Test database has confirmed that nothing decided
-- before it can still be saved. Nobody can review meanwhile, so one that was interrupted is confirmed before anything else.
CREATE TABLE installation.review_fences (
  id uuid PRIMARY KEY, what text NOT NULL CHECK (what IN ('paired', 'granted', 'ended', 'duty', 'person', 'session', 'agent', 'owner')), at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE installation.review_confirmations (
  fence uuid NOT NULL REFERENCES installation.review_fences, queue uuid NOT NULL REFERENCES installation.review_queues, at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY (fence, queue)
);
CREATE FUNCTION installation.keep_review_records() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'review records are kept'; END;
$fn$;
CREATE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.review_ledger FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();
CREATE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.review_cases FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();
CREATE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.review_duty FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();
CREATE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.review_requests FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();
CREATE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.review_outcomes FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();
CREATE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.review_fences FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();
CREATE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.review_confirmations FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();
CREATE FUNCTION installation.keep_review_grant() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.ended IS NULL AND NEW.ended IS NOT NULL AND to_jsonb(NEW) - 'ended' - 'ended_by' = to_jsonb(OLD) - 'ended' - 'ended_by' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'a review grant can only be ended';
END;
$fn$;
CREATE TRIGGER keep BEFORE UPDATE OR DELETE ON installation.review_grants FOR EACH ROW EXECUTE FUNCTION installation.keep_review_grant();
CREATE TRIGGER keep_all BEFORE TRUNCATE ON installation.review_grants FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_review_records();

-- This installation's own site and no other. Everything about one queue happens in turn.
CREATE FUNCTION installation.review_queue(scope jsonb)
RETURNS installation.review_queues LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues;
BEGIN
  IF scope->>'site' IS DISTINCT FROM installation.site() OR NOT EXISTS (SELECT FROM installation.installation i WHERE i.id::text = scope->>'installation') THEN RETURN NULL; END IF;
  SELECT * INTO q FROM installation.review_queues r WHERE (r.installation, r.workspace, r.site, r.destination) = (scope->>'installation', scope->>'workspace', scope->>'site', scope->>'destination') FOR UPDATE;
  RETURN q;
END;
$fn$;
CREATE FUNCTION installation.note_review(target uuid, what text, about text, by_ text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues; seal text;
BEGIN
  SELECT * INTO STRICT q FROM installation.review_queues WHERE id = target FOR UPDATE;
  -- The random part makes two histories differ even where the same change was made again after going back in time.
  seal := encode(sha256(convert_to(jsonb_build_array('wiblet/reviews/ledger/v1', q.id, q.name, q.bridge, q.digest, q.epoch + 1, what, about, by_, gen_random_uuid())::text, 'UTF8')), 'hex');
  INSERT INTO installation.review_ledger (queue, epoch, kind, subject, who, digest) VALUES (q.id, q.epoch + 1, what, about, by_, seal);
  UPDATE installation.review_queues SET epoch = q.epoch + 1, digest = seal WHERE id = q.id;
  INSERT INTO installation.review_fences (id, what) VALUES (gen_random_uuid(), what);
END;
$fn$;
-- For whatever takes access away outside this file, in the same transaction and as its last step. It takes no lock that a review holds. An `id`
-- is for one change: using it again fails, and that transaction with it, so that an old confirmation never counts for something new.
CREATE FUNCTION installation.fence_reviews(change uuid, what text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF what IS NULL OR what NOT IN ('person', 'session', 'agent', 'owner') THEN RAISE EXCEPTION 'not a change of access'; END IF;
  INSERT INTO installation.review_fences (id, what) VALUES (change, what);
END;
$fn$;
CREATE FUNCTION installation.pending_review_fences(scope jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(jsonb_agg(f.id), '[]') FROM installation.review_queue(scope) q CROSS JOIN installation.review_fences f
    WHERE q.id IS NOT NULL AND NOT EXISTS (SELECT FROM installation.review_confirmations c WHERE c.fence = f.id AND c.queue = q.id)
$fn$;
-- Only for the ones that were pending before the Test database was asked. One that came later has to be asked for again.
CREATE FUNCTION installation.confirm_review_fences(scope jsonb, asked jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues := installation.review_queue(scope);
BEGIN
  IF q.id IS NULL THEN RETURN false; END IF;
  INSERT INTO installation.review_confirmations (fence, queue) SELECT value::uuid, q.id FROM jsonb_array_elements_text(asked) ON CONFLICT DO NOTHING;
  RETURN true;
END;
$fn$;
-- Whether one change is confirmed. Where reviews were never started there is nothing to wait for. A change that nobody saved is never confirmed.
CREATE FUNCTION installation.review_fence_done(scope jsonb, change uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT scope->>'site' IS NOT DISTINCT FROM installation.site() AND EXISTS (SELECT FROM installation.review_fences f WHERE f.id = change)
    AND NOT EXISTS (SELECT FROM installation.review_queues q WHERE (q.installation, q.workspace, q.site, q.destination) = (scope->>'installation', scope->>'workspace', scope->>'site', scope->>'destination')
      AND NOT EXISTS (SELECT FROM installation.review_confirmations c WHERE c.fence = change AND c.queue = q.id))
$fn$;
-- A current owner in a session that passed the authenticator. Agents have no such session.
CREATE FUNCTION installation.review_owner(place text, who text, held text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN identity.hold_agent_session(held, who) AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who) THEN drafts.hold_credential_owner(place, who) END
$fn$;
CREATE FUNCTION installation.last_access_event(place text, person text)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(max(e.id), 0) FROM drafts.access_events e WHERE e.site = place AND e.about = person
$fn$;
-- A grant with everything it depends on. A person who was removed, changed or let back in since needs a new one: nothing revives it.
CREATE FUNCTION installation.live_review_grant(q installation.review_queues, who text)
RETURNS installation.review_grants LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE g installation.review_grants;
BEGIN
  SELECT * INTO g FROM installation.review_grants r WHERE r.queue = q.id AND r.actor = who AND r.ended IS NULL AND r.expires > clock_timestamp() FOR SHARE;
  IF g.id IS NULL OR drafts.hold_credential_owner(q.site, g.sponsor) IS DISTINCT FROM g.owner THEN RETURN NULL; END IF;
  IF g.agent THEN
    PERFORM drafts.hold_delegation(who);
    IF NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who AND d.site = q.site AND d.sponsor = g.sponsor AND d.expires_at > clock_timestamp()) THEN RETURN NULL; END IF;
  ELSIF NOT installation.has_access(q.site, who) OR installation.last_access_event(q.site, who) <> g.known THEN RETURN NULL; END IF;
  RETURN g;
END;
$fn$;

-- Starts the queue for one Test stage, or starts it again after that stage was replaced or put back. Every grant from before ends.
CREATE FUNCTION installation.pair_reviews(scope jsonb, who text, held text, stage uuid, stage_epoch bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues;
BEGIN
  IF installation.review_owner(scope->>'site', who, held) IS NULL OR scope->>'site' IS DISTINCT FROM installation.site()
    OR NOT EXISTS (SELECT FROM installation.installation i WHERE i.id::text = scope->>'installation') THEN RETURN false; END IF;
  INSERT INTO installation.review_queues (installation, workspace, site, destination, name, bridge, paired)
    VALUES (scope->>'installation', scope->>'workspace', scope->>'site', scope->>'destination', stage, stage_epoch, 1) ON CONFLICT DO NOTHING;
  q := installation.review_queue(scope);
  UPDATE installation.review_grants SET ended = clock_timestamp(), ended_by = who WHERE queue = q.id AND ended IS NULL;
  UPDATE installation.review_queues SET name = stage, bridge = stage_epoch, paired = q.epoch + 1 WHERE id = q.id;
  PERFORM installation.note_review(q.id, 'paired', stage || ':' || stage_epoch, who);
  RETURN true;
END;
$fn$;
-- For the host that imports evidence: what this receipt's review is called.
CREATE FUNCTION installation.review_case(scope jsonb, wanted uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues := installation.review_queue(scope);
BEGIN
  IF q.id IS NULL THEN RETURN NULL; END IF;
  INSERT INTO installation.review_cases (queue, receipt) VALUES (q.id, wanted) ON CONFLICT DO NOTHING;
  RETURN (SELECT c.resource FROM installation.review_cases c WHERE c.queue = q.id AND c.receipt = wanted);
END;
$fn$;

CREATE FUNCTION installation.grant_review(scope jsonb, who text, held text, asked jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues; tenure text; them text := asked->>'actor'; lent record; made uuid; wanted text[]; only_ uuid[];
BEGIN
  tenure := installation.review_owner(scope->>'site', who, held);
  q := installation.review_queue(scope);
  -- Left out isn't the same as null, which is every review.
  IF tenure IS NULL OR q.id IS NULL OR coalesce(jsonb_typeof(asked->'resources'), '') NOT IN ('array', 'null') OR (asked->>'hours')::int NOT BETWEEN 1 AND 720 THEN RETURN NULL; END IF;
  wanted := ARRAY(SELECT DISTINCT jsonb_array_elements_text(asked->'rights') ORDER BY 1);
  IF jsonb_typeof(asked->'resources') = 'array' THEN
    only_ := ARRAY(SELECT DISTINCT jsonb_array_elements_text(asked->'resources')::uuid ORDER BY 1);
    IF cardinality(only_) NOT BETWEEN 1 AND 100 OR EXISTS (SELECT FROM unnest(only_) r WHERE NOT EXISTS (SELECT FROM installation.review_cases c WHERE c.resource = r AND c.queue = q.id)) THEN RETURN NULL; END IF;
  END IF;
  SELECT d.sponsor, d.site, d.expires_at INTO lent FROM drafts.delegations d WHERE d.actor = them;
  -- An agent answers to the owner who let it in, so only that owner can give it more.
  IF FOUND THEN IF lent.sponsor <> who OR lent.site <> q.site OR lent.expires_at <= clock_timestamp() THEN RETURN NULL; END IF;
  ELSIF NOT installation.has_access(q.site, them) THEN RETURN NULL; END IF;
  -- A new grant replaces the old one. It never adds to it.
  UPDATE installation.review_grants SET ended = clock_timestamp(), ended_by = who WHERE queue = q.id AND actor = them AND ended IS NULL;
  INSERT INTO installation.review_grants (queue, actor, agent, sponsor, owner, known, rights, resources, expires)
    VALUES (q.id, them, lent.sponsor IS NOT NULL, who, tenure, installation.last_access_event(q.site, them), wanted, only_, clock_timestamp() + make_interval(hours => (asked->>'hours')::int)) RETURNING id INTO made;
  PERFORM installation.note_review(q.id, 'granted', made::text, who);
  RETURN made;
END;
$fn$;
CREATE FUNCTION installation.end_review_grant(scope jsonb, who text, held text, target uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues;
BEGIN
  IF installation.review_owner(scope->>'site', who, held) IS NULL THEN RETURN false; END IF;
  q := installation.review_queue(scope);
  UPDATE installation.review_grants SET ended = clock_timestamp(), ended_by = who WHERE id = target AND queue = q.id AND ended IS NULL;
  IF FOUND THEN PERFORM installation.note_review(q.id, 'ended', target::text, who); END IF;
  -- Ending one that has ended is the same answer, so a lost one can be asked again.
  RETURN EXISTS (SELECT FROM installation.review_grants WHERE id = target AND queue = q.id);
END;
$fn$;
-- Whoever takes over an overdue review has to be able to finish any of them, and be a person.
CREATE FUNCTION installation.name_review_duty(scope jsonb, who text, held text, them text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues; g installation.review_grants;
BEGIN
  IF installation.review_owner(scope->>'site', who, held) IS NULL THEN RETURN false; END IF;
  q := installation.review_queue(scope);
  g := installation.live_review_grant(q, them);
  IF g.id IS NULL OR g.agent OR g.resources IS NOT NULL OR NOT g.rights @> '{acknowledge,handled}' THEN RETURN false; END IF;
  INSERT INTO installation.review_duty (queue, grant_id, who) VALUES (q.id, g.id, who);
  PERFORM installation.note_review(q.id, 'duty', g.id::text, who);
  RETURN true;
END;
$fn$;
-- `duty` works only through the grant it was given with. Null when nobody has it now.
CREATE FUNCTION installation.read_reviews(scope jsonb, who text, held text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues;
BEGIN
  IF installation.review_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  q := installation.review_queue(scope);
  IF q.id IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'duty', (SELECT g.actor FROM (SELECT d.grant_id FROM installation.review_duty d WHERE d.queue = q.id ORDER BY d.id DESC LIMIT 1) l
      JOIN installation.review_grants g ON g.id = l.grant_id WHERE (installation.live_review_grant(q, g.actor)).id = g.id),
    'grants', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'actor', g.actor, 'agent', g.agent, 'sponsor', g.sponsor, 'rights', g.rights, 'resources', g.resources, 'expires', installation.told(g.expires),
      'works', (installation.live_review_grant(q, g.actor)).id IS NOT NULL AND (NOT g.agent OR (installation.live_review_grant(q, g.sponsor)).id IS NOT NULL)) ORDER BY g.created, g.id), '[]')
      FROM installation.review_grants g WHERE g.queue = q.id AND g.ended IS NULL),
    'pending', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'what', f.what, 'at', installation.told(f.at)) ORDER BY f.at, f.id), '[]')
      FROM installation.review_fences f WHERE NOT EXISTS (SELECT FROM installation.review_confirmations c WHERE c.fence = f.id AND c.queue = q.id)),
    -- The newest 50. An outcome of null is one nobody knows yet.
    'requests', (SELECT coalesce(jsonb_agg(jsonb_build_object('actor', x.actor, 'sponsor', x.sponsor, 'action', x.action, 'resource', x.resource, 'at', installation.told(x.at), 'saved', x.saved) ORDER BY x.id DESC), '[]')
      FROM (SELECT r.id, g.actor, g.sponsor, r.action, r.resource, r.at, o.saved FROM installation.review_requests r JOIN installation.review_grants g ON g.id = r.grant_id
        LEFT JOIN installation.review_outcomes o ON o.request = r.id WHERE r.queue = q.id ORDER BY r.id DESC LIMIT 50) x));
END;
$fn$;

-- The caller proves who they are each time: a person's session that passed the authenticator, or an agent's current key by its SHA-256.
-- Being able to call these functions is not enough to act for somebody.
-- Holds all of it until this transaction ends. An agent gets no more than its owner has here now. Null says no, and never why.
CREATE FUNCTION installation.hold_review(scope jsonb, caller jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues; g installation.review_grants; boss installation.review_grants; who text; until timestamptz; may text[]; only_ uuid[];
BEGIN
  IF caller ? 'agent' THEN
    who := caller->>'agent';
    IF drafts.hold_agent_proof(who, caller->>'proof') IS NOT TRUE THEN RETURN NULL; END IF;
  ELSE
    who := caller->>'actor';
    IF identity.hold_agent_session(caller->>'session', who) IS NOT TRUE THEN RETURN NULL; END IF;
    SELECT s."expiresAt" INTO until FROM identity.session s WHERE s.id = caller->>'session';
  END IF;
  q := installation.review_queue(scope);
  IF q.id IS NULL THEN RETURN NULL; END IF;
  g := installation.live_review_grant(q, who);
  IF g.id IS NULL OR g.agent <> (caller ? 'agent') THEN RETURN NULL; END IF;
  may := g.rights; only_ := g.resources; until := least(until, g.expires); -- least() passes over a null
  IF g.agent THEN
    boss := installation.live_review_grant(q, g.sponsor);
    IF boss.id IS NULL THEN RETURN NULL; END IF;
    may := ARRAY(SELECT unnest(may) INTERSECT SELECT unnest(boss.rights) ORDER BY 1);
    only_ := CASE WHEN only_ IS NULL THEN boss.resources WHEN boss.resources IS NULL THEN only_ ELSE ARRAY(SELECT unnest(only_) INTERSECT SELECT unnest(boss.resources)) END;
    until := least(until, boss.expires, (SELECT d.expires_at FROM drafts.delegations d WHERE d.actor = who));
  END IF;
  RETURN jsonb_build_object('grant', g.id, 'actor', who, 'sponsor', CASE WHEN g.agent THEN g.sponsor ELSE who END, 'rights', may, 'expires', floor(extract(epoch FROM until) * 1000),
    'resources', (SELECT coalesce(jsonb_agg(c.resource ORDER BY c.resource), '[]') FROM installation.review_cases c WHERE c.queue = q.id AND (only_ IS NULL OR c.resource = ANY (only_))),
    'mark', installation.review_mark(q));
END;
$fn$;
-- What the Test database has to agree with. `last` is the newest decision known to be saved there since the pairing: a copy without it went back.
CREATE FUNCTION installation.review_mark(q installation.review_queues)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('queue', q.id, 'name', q.name, 'bridge', q.bridge::text, 'epoch', q.epoch::text, 'digest', q.digest, 'last',
    (SELECT jsonb_build_object('ticket', r.ticket, 'command', r.command) FROM installation.review_outcomes o JOIN installation.review_requests r ON r.id = o.request
      WHERE r.queue = q.id AND r.epoch >= q.paired AND o.saved ORDER BY o.id DESC LIMIT 1))
$fn$;
CREATE FUNCTION installation.current_review_mark(scope jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues := installation.review_queue(scope);
BEGIN RETURN CASE WHEN q.id IS NOT NULL THEN installation.review_mark(q) END; END;
$fn$;
-- Whether the ledger still has what the Test database last saw. Not so when this database is the one that went back.
CREATE FUNCTION installation.review_known(scope jsonb, seen jsonb)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM installation.review_queue(scope) q JOIN installation.review_ledger l ON l.queue = q.id
    WHERE q.id::text = seen->>'queue' AND l.epoch = (seen->>'epoch')::bigint AND l.digest = seen->>'digest')
$fn$;
-- Notes what someone is about to ask. The same request again is that request, unless it is known to have come to nothing.
CREATE FUNCTION installation.ask_review(scope jsonb, caller jsonb, asked jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE held jsonb := installation.hold_review(scope, caller); prior installation.review_requests;
BEGIN
  IF held IS NULL OR NOT held->'rights' ? (asked->>'action') OR NOT held->'resources' ? (asked->>'resource') THEN RETURN false; END IF;
  SELECT * INTO prior FROM installation.review_requests r WHERE r.queue = (held#>>'{mark,queue}')::uuid AND r.request = (asked->>'request')::uuid;
  IF FOUND THEN RETURN (prior.grant_id::text, prior.action, prior.resource::text, prior.base::text) = (held->>'grant', asked->>'action', asked->>'resource', asked->>'base')
    AND NOT EXISTS (SELECT FROM installation.review_outcomes o WHERE o.request = prior.id AND NOT o.saved); END IF;
  INSERT INTO installation.review_requests (queue, grant_id, epoch, session_hash, action, resource, request, base, ticket, command)
    VALUES ((held#>>'{mark,queue}')::uuid, (held->>'grant')::uuid, (held#>>'{mark,epoch}')::bigint,
      CASE WHEN caller ? 'session' THEN encode(sha256(convert_to('wiblet/reviews/session/v1:' || (caller->>'session'), 'UTF8')), 'hex') END,
      asked->>'action', (asked->>'resource')::uuid, (asked->>'request')::uuid, (asked->>'base')::bigint, asked->>'ticket', asked->>'command');
  RETURN true;
END;
$fn$;
-- Only what the Test database itself said, and once. It never says anything about the job or its delivery.
CREATE FUNCTION installation.settle_review_request(scope jsonb, asked uuid, was_saved boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues := installation.review_queue(scope); r installation.review_requests;
BEGIN
  SELECT * INTO r FROM installation.review_requests x WHERE x.queue = q.id AND x.request = asked;
  IF NOT FOUND OR was_saved IS NULL THEN RETURN false; END IF;
  INSERT INTO installation.review_outcomes (request, saved) VALUES (r.id, was_saved) ON CONFLICT DO NOTHING;
  RETURN EXISTS (SELECT FROM installation.review_outcomes o WHERE o.request = r.id AND o.saved = was_saved);
END;
$fn$;
-- What nobody knows the outcome of since the pairing, for an owner to settle. Null for anyone else.
CREATE FUNCTION installation.open_review_requests(scope jsonb, who text, held text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE q installation.review_queues;
BEGIN
  IF installation.review_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  q := installation.review_queue(scope);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('request', x.request, 'ticket', x.ticket, 'command', x.command) ORDER BY x.id), '[]') FROM (SELECT r.* FROM installation.review_requests r
    WHERE r.queue = q.id AND r.epoch >= q.paired AND NOT EXISTS (SELECT FROM installation.review_outcomes o WHERE o.request = r.id) ORDER BY r.id LIMIT 100) x);
END;
$fn$;

REVOKE ALL ON installation.review_queues, installation.review_ledger, installation.review_cases, installation.review_grants, installation.review_duty, installation.review_requests, installation.review_outcomes,
  installation.review_fences, installation.review_confirmations
  FROM PUBLIC, wiblet_identity, wiblet_drafts;
REVOKE ALL ON FUNCTION installation.keep_review_records, installation.keep_review_grant, installation.review_queue, installation.note_review, installation.review_owner, installation.last_access_event,
  installation.live_review_grant, installation.pair_reviews, installation.review_case, installation.grant_review, installation.end_review_grant, installation.name_review_duty, installation.read_reviews,
  installation.hold_review, installation.review_mark, installation.current_review_mark, installation.review_known, installation.ask_review, installation.settle_review_request, installation.open_review_requests,
  installation.fence_reviews, installation.pending_review_fences, installation.confirm_review_fences, installation.review_fence_done
  FROM PUBLIC, wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.pair_reviews, installation.review_case, installation.grant_review, installation.end_review_grant, installation.name_review_duty, installation.read_reviews,
  installation.hold_review, installation.current_review_mark, installation.review_known, installation.ask_review, installation.settle_review_request, installation.open_review_requests,
  installation.pending_review_fences, installation.confirm_review_fences, installation.review_fence_done TO wiblet_drafts;
-- Sessions and passwords change under the other login.
GRANT EXECUTE ON FUNCTION installation.fence_reviews TO wiblet_drafts, wiblet_identity;
COMMIT;
