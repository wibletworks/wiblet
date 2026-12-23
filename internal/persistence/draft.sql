-- Internal storage only. Call after authorisation, one complete draft value per edit.
-- Apply this whole file in one transaction. It creates what is absent and never alters a table.
-- The functions always use the schema current here, whatever their caller's search_path.
DO $$ BEGIN
  -- IF NOT EXISTS alone can still fail when two first-time setups overlap.
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));
  -- List pg_temp last, or a caller's temporary table could stand in for a real one.
  PERFORM set_config('search_path', quote_ident(current_schema()) || ', pg_temp', true);
END $$;
CREATE TABLE IF NOT EXISTS drafts (id text PRIMARY KEY);
CREATE TABLE IF NOT EXISTS edits (
  draft text NOT NULL REFERENCES drafts(id),
  revision bigint NOT NULL CHECK (revision > 0),
  actor text NOT NULL,
  operation text NOT NULL,
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  PRIMARY KEY (draft, revision),
  UNIQUE (draft, actor, operation)
);

-- At READ COMMITTED the statement following the lock sees the previous writer's commit.
CREATE OR REPLACE FUNCTION save_edit(target text, editor text, attempt text, base bigint, value jsonb)
RETURNS text LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  prior edits%ROWTYPE;
  latest bigint;
BEGIN
  -- A snapshot older than the lock would miss that commit and fail on a duplicate revision.
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'save_edit requires READ COMMITTED';
  END IF;
  IF editor IS NULL OR editor = '' OR attempt IS NULL OR attempt = '' OR base IS NULL
     OR value IS NULL OR jsonb_typeof(value) <> 'object' THEN
    RETURN 'invalid';
  END IF;
  PERFORM 1 FROM drafts WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  -- The edit itself is the receipt. Match before checking freshness, even after later edits.
  SELECT * INTO prior FROM edits
    WHERE draft = target AND actor = editor AND operation = attempt;
  IF FOUND THEN
    IF prior.revision - 1 <> base OR prior.body <> value THEN RETURN 'mismatch'; END IF;
    RETURN prior.revision::text;
  END IF;

  SELECT coalesce(max(revision), 0) INTO latest FROM edits WHERE draft = target;
  IF latest <> base THEN RETURN 'stale'; END IF;
  INSERT INTO edits (draft, revision, actor, operation, body)
    VALUES (target, latest + 1, editor, attempt, value);
  RETURN (latest + 1)::text;
END;
$$;

-- No row: no such draft. Revision 0 with a null body: nothing saved yet.
-- Revision and body come from one snapshot, so the revision is a valid base for that body.
CREATE OR REPLACE FUNCTION read_draft(target text)
RETURNS TABLE (revision bigint, body jsonb) LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
  SELECT coalesce(latest.revision, 0), latest.body
  FROM drafts LEFT JOIN LATERAL (
    SELECT e.revision, e.body FROM edits e WHERE e.draft = drafts.id ORDER BY e.revision DESC LIMIT 1
  ) latest ON true
  WHERE drafts.id = target;
$$;
