-- Who may use the Contacts directory on a Test host, for what and until when. An administrator installs this once, after ordinary
-- setup: docs/plugins/contacts-authority.md. The caller holds PEOPLE_TURN and the session. Nothing here has a name, tag or evidence in it.
BEGIN;
-- One Contacts store. `turn` counts the times it was opened and `head` is its latest ledger entry, so that a store or a management
-- database that went back in time shows.
CREATE TABLE installation.contact_directories (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  installation text NOT NULL, site text NOT NULL, stage text NOT NULL CHECK (stage = 'test'), instance text NOT NULL CHECK (instance ~ '^[A-Za-z0-9_-]{1,128}$'),
  turn bigint NOT NULL DEFAULT 0, head bigint NOT NULL DEFAULT 0, digest text NOT NULL DEFAULT '',
  UNIQUE (installation, site, stage, instance)
);
-- What may never come back: append only, each entry sealed to the one before it.
CREATE TABLE installation.contact_ledger (
  directory bigint NOT NULL REFERENCES installation.contact_directories, seq bigint NOT NULL,
  kind text NOT NULL, subject text NOT NULL, digest text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (directory, seq)
);
CREATE TABLE installation.contact_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  directory bigint NOT NULL REFERENCES installation.contact_directories, package text NOT NULL CHECK (package ~ '^[0-9a-f]{64}$'),
  purpose text NOT NULL CHECK (purpose IN ('use', 'review')),
  actor text NOT NULL, sponsor text NOT NULL, epoch text NOT NULL,
  operations text[] NOT NULL, contacts uuid[], sources jsonb NOT NULL,
  created timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
  ended timestamptz, ended_by text,
  CHECK (expires > created AND expires <= created + interval '30 days 1 minute'),
  CHECK ((ended IS NULL) = (ended_by IS NULL)),
  CHECK (purpose = 'use' AND cardinality(operations) > 0 OR purpose = 'review' AND cardinality(operations) = 0)
);
CREATE UNIQUE INDEX one_contact_grant ON installation.contact_grants (directory, purpose, actor) WHERE ended IS NULL;
CREATE TABLE installation.contact_answers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, grant_id uuid NOT NULL REFERENCES installation.contact_grants,
  actor text NOT NULL, session_hash text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION installation.keep_contact_records() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'contact records are kept'; END;
$fn$;
CREATE TRIGGER keep_ledger BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.contact_ledger FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_contact_records();
CREATE TRIGGER keep_answers BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.contact_answers FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_contact_records();
CREATE FUNCTION installation.keep_contact_grant() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.ended IS NULL AND NEW.ended IS NOT NULL
    AND to_jsonb(NEW) - 'ended' - 'ended_by' = to_jsonb(OLD) - 'ended' - 'ended_by' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'a contact grant can only be ended';
END;
$fn$;
CREATE TRIGGER keep_grant BEFORE UPDATE OR DELETE ON installation.contact_grants FOR EACH ROW EXECUTE FUNCTION installation.keep_contact_grant();

-- This installation's own site and no other. Locks the row, so everything about one directory happens in turn.
CREATE FUNCTION installation.contact_directory(scope jsonb, make boolean DEFAULT false)
RETURNS installation.contact_directories LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories;
BEGIN
  IF scope->>'stage' IS DISTINCT FROM 'test' OR scope->>'site' IS DISTINCT FROM installation.site()
    OR NOT EXISTS (SELECT FROM installation.installation i WHERE i.id::text = scope->>'installation') THEN RETURN NULL; END IF;
  IF make THEN INSERT INTO installation.contact_directories (installation, site, stage, instance)
    VALUES (scope->>'installation', scope->>'site', 'test', scope->>'instance') ON CONFLICT DO NOTHING; END IF;
  SELECT * INTO d FROM installation.contact_directories c WHERE c.installation = scope->>'installation'
    AND c.site = scope->>'site' AND c.stage = 'test' AND c.instance = scope->>'instance' FOR UPDATE;
  RETURN d;
END;
$fn$;
CREATE FUNCTION installation.note_contacts(dir bigint, what text, about text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; seal text;
BEGIN
  SELECT * INTO STRICT d FROM installation.contact_directories WHERE id = dir FOR UPDATE;
  seal := encode(sha256(convert_to(jsonb_build_array('wiblet/contacts/ledger/v1', d.installation, d.site, d.instance, d.digest, d.head + 1, what, about)::text, 'UTF8')), 'hex');
  INSERT INTO installation.contact_ledger (directory, seq, kind, subject, digest) VALUES (dir, d.head + 1, what, about, seal);
  UPDATE installation.contact_directories SET head = d.head + 1, digest = seal WHERE id = dir;
END;
$fn$;
-- Whether the ledger still has what the store last saw. Not so when the management database is the one that went back.
CREATE FUNCTION installation.contact_store_known(dir bigint, store jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT (store->>'seq')::bigint = 0 AND store->>'digest' = '' OR EXISTS (SELECT FROM installation.contact_ledger l
    WHERE l.directory = dir AND l.seq = (store->>'seq')::bigint AND l.digest = store->>'digest')
$fn$;
CREATE FUNCTION installation.contact_entries(dir bigint, after_ bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('seq', l.seq, 'kind', l.kind, 'subject', l.subject, 'digest', l.digest) ORDER BY l.seq), '[]')
    FROM installation.contact_ledger l WHERE l.directory = dir AND l.seq > after_
$fn$;
-- A current owner, in a session that passed the authenticator. Agents have no such session.
CREATE FUNCTION installation.contact_owner(place text, who text, held text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN identity.hold_agent_session(held, who) THEN drafts.hold_credential_owner(place, who) END
$fn$;
-- The same for anyone, by the hash that the route gives instead of the ID (`binding` in contact-authority.ts). Being able to call
-- these functions is not enough to act for somebody: it takes a session of theirs.
CREATE FUNCTION installation.contact_session(who text, bound text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce((SELECT identity.hold_agent_session(s.id, who) FROM identity.session s WHERE s."userId" = who
    AND encode(sha256(convert_to('wiblet/contacts/session/v1', 'UTF8') || '\x00'::bytea || convert_to(s.id, 'UTF8')), 'hex') = bound), false)
$fn$;
-- The grant with everything it depends on: its own end, the owner who gave it and this person's access to the site.
CREATE FUNCTION installation.live_contact_grant(dir bigint, pin text, who text, what text)
RETURNS installation.contact_grants LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE g installation.contact_grants; place text;
BEGIN
  SELECT * INTO g FROM installation.contact_grants c WHERE c.directory = dir AND c.package = pin AND c.actor = who AND c.purpose = what
    AND c.ended IS NULL AND c.expires > clock_timestamp() FOR SHARE;
  SELECT site INTO place FROM installation.contact_directories WHERE id = dir;
  IF g.id IS NULL OR drafts.hold_credential_owner(place, g.sponsor) IS DISTINCT FROM g.epoch
    OR NOT installation.has_access(place, who) THEN RETURN NULL; END IF;
  RETURN g;
END;
$fn$;

CREATE FUNCTION installation.grant_contacts(scope jsonb, who text, held text, asked jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; owner text; made uuid; before uuid; wanted text[];
BEGIN
  owner := installation.contact_owner(scope->>'site', who, held);
  -- Left out isn't the same as null, which is everyone.
  IF owner IS NULL OR coalesce(jsonb_typeof(asked->'contacts'), '') NOT IN ('array', 'null') OR NOT installation.has_access(scope->>'site', asked->>'actor') OR (asked->>'hours')::int NOT BETWEEN 1 AND 720 THEN RETURN NULL; END IF;
  wanted := ARRAY(SELECT DISTINCT jsonb_array_elements_text(asked->'operations') ORDER BY 1);
  IF NOT wanted <@ ARRAY['contacts_directory_list_v1', 'contacts_directory_read_v1', 'contacts_directory_create_v1', 'contacts_directory_edit_v1',
    'contacts_directory_tags_v1', 'contacts_directory_archive_v1', 'contacts_directory_link_v1', 'contacts_directory_detach_v1',
    'contacts_directory_read_tags_v1', 'contacts_directory_read_history_v1']
    OR EXISTS (SELECT FROM jsonb_array_elements(asked->'sources') s WHERE NOT (s ?& ARRAY['source', 'instance'])
      OR s->>'source' !~ '^[A-Za-z0-9_-]{1,128}$' OR s->>'instance' !~ '^[A-Za-z0-9_-]{1,128}$') THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope, true);
  IF d.id IS NULL THEN RETURN NULL; END IF;
  -- A new grant replaces the old one. It never adds to it.
  UPDATE installation.contact_grants SET ended = clock_timestamp(), ended_by = who
    WHERE directory = d.id AND purpose = asked->>'purpose' AND actor = asked->>'actor' AND ended IS NULL RETURNING id INTO before;
  IF before IS NOT NULL THEN PERFORM installation.note_contacts(d.id, 'ended', before::text); END IF;
  INSERT INTO installation.contact_grants (directory, package, purpose, actor, sponsor, epoch, operations, contacts, sources, expires)
    VALUES (d.id, scope->>'digest', asked->>'purpose', asked->>'actor', who, owner, wanted,
      CASE WHEN jsonb_typeof(asked->'contacts') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(asked->'contacts')::uuid) END,
      asked->'sources', clock_timestamp() + make_interval(hours => (asked->>'hours')::int)) RETURNING id INTO made;
  RETURN made;
END;
$fn$;
CREATE FUNCTION installation.end_contact_grant(scope jsonb, who text, held text, target uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL THEN RETURN false; END IF;
  d := installation.contact_directory(scope);
  UPDATE installation.contact_grants SET ended = clock_timestamp(), ended_by = who WHERE id = target AND directory = d.id AND ended IS NULL;
  IF FOUND THEN PERFORM installation.note_contacts(d.id, 'ended', target::text); END IF;
  -- Ending one that has ended is the same answer, so a lost one can be asked again.
  RETURN EXISTS (SELECT FROM installation.contact_grants WHERE id = target AND directory = d.id);
END;
$fn$;
CREATE FUNCTION installation.read_contact_grants(scope jsonb, who text, held text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'purpose', g.purpose, 'actor', g.actor, 'sponsor', g.sponsor, 'operations', g.operations,
      'contacts', g.contacts, 'sources', g.sources, 'expires', installation.told(g.expires),
      'works', (installation.live_contact_grant(d.id, scope->>'digest', g.actor, g.purpose)).id IS NOT NULL) ORDER BY g.created, g.id), '[]')
    FROM installation.contact_grants g WHERE g.directory = d.id AND g.ended IS NULL);
END;
$fn$;

-- Holds the grant until this transaction ends. Null means no grant, and {"paused": true} that one of the two databases went back in time.
CREATE FUNCTION installation.hold_contacts(scope jsonb, who text, bound text, what text, store jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories; g installation.contact_grants; opened bigint;
BEGIN
  IF NOT installation.contact_session(who, bound) THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope);
  g := installation.live_contact_grant(d.id, scope->>'digest', who, what);
  IF g.id IS NULL THEN RETURN NULL; END IF;
  -- An answer that wasn't saved here puts the store one ahead. A million is more than that can explain.
  IF (store->>'turn')::bigint NOT BETWEEN d.turn AND d.turn + 1000000 OR NOT installation.contact_store_known(d.id, store) THEN RETURN '{"paused": true}'; END IF;
  opened := (store->>'turn')::bigint + 1;
  UPDATE installation.contact_directories SET turn = opened WHERE id = d.id;
  RETURN jsonb_build_object('grant', g.id, 'operations', g.operations, 'contacts', g.contacts, 'sources', g.sources,
    'expires', floor(extract(epoch FROM g.expires) * 1000), 'turn', opened, 'entries', installation.contact_entries(d.id, (store->>'seq')::bigint));
END;
$fn$;
CREATE FUNCTION installation.record_contact_answer(target uuid, who text, bound text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  INSERT INTO installation.contact_answers (grant_id, actor, session_hash)
    SELECT id, actor, bound FROM installation.contact_grants WHERE installation.contact_session(who, bound) AND id = target AND actor = who AND ended IS NULL AND expires > clock_timestamp();
  RETURN FOUND;
END;
$fn$;
-- What an owner needs to bring the store up to date. Paused when the ledger no longer has what the store saw, and also for a
-- store that went back in time, unless the owner asks for exactly that. Null for anyone else.
CREATE FUNCTION installation.reopen_contacts(scope jsonb, who text, held text, store jsonb, restored boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE d installation.contact_directories;
BEGIN
  IF installation.contact_owner(scope->>'site', who, held) IS NULL THEN RETURN NULL; END IF;
  d := installation.contact_directory(scope, true);
  IF d.id IS NULL THEN RETURN NULL; END IF;
  IF NOT installation.contact_store_known(d.id, store) OR (store->>'turn')::bigint NOT BETWEEN 0 AND 1000000000000
    OR (NOT restored AND (store->>'turn')::bigint NOT BETWEEN d.turn AND d.turn + 1000000) THEN RETURN '{"paused": true}'; END IF;
  IF restored THEN UPDATE installation.contact_directories SET turn = greatest(turn, (store->>'turn')::bigint) WHERE id = d.id RETURNING * INTO d; END IF;
  RETURN jsonb_build_object('turn', greatest(d.turn, (store->>'turn')::bigint), 'entries', installation.contact_entries(d.id, (store->>'seq')::bigint));
END;
$fn$;

REVOKE ALL ON installation.contact_directories, installation.contact_ledger, installation.contact_grants, installation.contact_answers FROM PUBLIC, wiblet_identity, wiblet_drafts;
REVOKE ALL ON FUNCTION installation.keep_contact_records, installation.keep_contact_grant, installation.contact_directory, installation.note_contacts, installation.contact_store_known,
  installation.contact_entries, installation.contact_owner, installation.contact_session, installation.live_contact_grant, installation.grant_contacts, installation.end_contact_grant,
  installation.read_contact_grants, installation.hold_contacts, installation.record_contact_answer, installation.reopen_contacts FROM PUBLIC, wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.grant_contacts, installation.end_contact_grant, installation.read_contact_grants, installation.hold_contacts,
  installation.record_contact_answer, installation.reopen_contacts TO wiblet_drafts;
COMMIT;
