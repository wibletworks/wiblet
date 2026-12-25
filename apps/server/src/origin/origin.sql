-- Where this installation's site comes from, and the keys and servers of Git. Run as the administrator, after installation.sql.
-- Neither of the server's own logins may read or write any of it: what asks here has the administrator's login, and asks who is an owner first.

-- One row. How far a first launch is, so that someone can close the browser and go on, and afterwards where newer versions come from.
CREATE TABLE IF NOT EXISTS installation.origin (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  way text CHECK (way IN ('new', 'git', 'folder', 'example')),
  folder text,       -- of `projects/`, for every way but Git
  address jsonb,     -- the parts of a repository's address, never a name with a password
  key text,
  branches jsonb,    -- the first is the one the server names
  branch text,
  folders jsonb,     -- where there are several sites in it
  part text,         -- which of those, or null
  commit text,       -- what came in last
  before jsonb,      -- what was here until someone named another repository, for as long as that one hasn't been read
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO installation.origin DEFAULT VALUES ON CONFLICT DO NOTHING;

-- The private half is sealed, and what opens it isn't here. docs/architecture/22a-first-launch.md#keys
CREATE TABLE IF NOT EXISTS installation.git_keys (
  id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{32}$'),
  name text NOT NULL CHECK (name <> ''),
  server text NOT NULL,
  public text NOT NULL,
  fingerprint text NOT NULL,
  sealed text NOT NULL,
  made boolean NOT NULL,
  lost boolean NOT NULL DEFAULT false,
  added_by text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  used_at timestamptz
);
-- Servers that someone said yes to. Those that Wiblet knows are in its code and never here.
CREATE TABLE IF NOT EXISTS installation.git_servers (
  server text PRIMARY KEY,
  prints jsonb NOT NULL,
  agreed_by text NOT NULL,
  agreed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON installation.origin, installation.git_keys, installation.git_servers FROM PUBLIC;
