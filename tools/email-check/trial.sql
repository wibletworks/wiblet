-- Disposable tables. One trusted stage per database. No answers, keys or address columns.
CREATE TABLE trial_scope (
  singleton integer PRIMARY KEY CHECK (singleton = 1),
  site text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('dev', 'test', 'production'))
);
CREATE TABLE trial_entries (
  event text PRIMARY KEY NOT NULL,
  job text NOT NULL UNIQUE
);
CREATE TABLE trial_notices (
  event text PRIMARY KEY NOT NULL REFERENCES trial_entries(event),
  status text NOT NULL CHECK (status IN ('off', 'unavailable', 'queued')),
  decision text NOT NULL,
  -- Synthetic, exact request frozen with the decision, never a dispatch permission.
  payload text,
  CHECK ((status = 'queued') = (payload IS NOT NULL))
);
