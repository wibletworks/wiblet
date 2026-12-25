-- Isolated SQLite fixture, one approved synthetic source per empty database.
CREATE TABLE origin (singleton INTEGER PRIMARY KEY CHECK(singleton=1), scope TEXT NOT NULL, clock INTEGER NOT NULL) STRICT;
CREATE TABLE reviews (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL CHECK(enabled IN (0,1))) STRICT;
CREATE TABLE directory (form TEXT PRIMARY KEY, entry TEXT NOT NULL) STRICT;
CREATE TABLE receipts (
  ref TEXT PRIMARY KEY, receipt TEXT UNIQUE NOT NULL, form TEXT NOT NULL REFERENCES directory,
  digest TEXT NOT NULL, received INTEGER NOT NULL, deadline INTEGER NOT NULL CHECK(deadline>received),
  policy_digest TEXT NOT NULL, policy TEXT NOT NULL, initial TEXT NOT NULL, duplicate TEXT, source_path TEXT
) STRICT;
CREATE TRIGGER frozen BEFORE UPDATE ON receipts BEGIN SELECT RAISE(ABORT,'Frozen'); END;
CREATE TRIGGER retained BEFORE DELETE ON receipts BEGIN SELECT RAISE(ABORT,'Retained'); END;
CREATE TABLE answers (
  ref TEXT REFERENCES receipts, ordinal INTEGER NOT NULL, field TEXT NOT NULL, role TEXT NOT NULL,
  question TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(ref,field), UNIQUE(ref,ordinal)
) STRICT;
CREATE TABLE records (
  ref TEXT PRIMARY KEY REFERENCES receipts, version INTEGER NOT NULL CHECK(version>0),
  state TEXT NOT NULL CHECK(state IN ('new','open','handled','spam')), note TEXT NOT NULL
) STRICT;
CREATE TABLE tickets (
  review TEXT REFERENCES reviews, kind TEXT NOT NULL, token TEXT NOT NULL, binding TEXT NOT NULL,
  ref TEXT NOT NULL REFERENCES records, version INTEGER NOT NULL, prior TEXT, snapshot TEXT, expires INTEGER NOT NULL,
  PRIMARY KEY(review,kind,token)
) STRICT;
CREATE TABLE attempts (
  id TEXT PRIMARY KEY, review TEXT NOT NULL REFERENCES reviews, proof TEXT NOT NULL, result TEXT NOT NULL
) STRICT;
CREATE TABLE audit (
  attempt TEXT REFERENCES attempts, ref TEXT REFERENCES records, actor TEXT NOT NULL, at INTEGER NOT NULL,
  action TEXT NOT NULL, previous INTEGER NOT NULL, version INTEGER NOT NULL CHECK(version=previous+1),
  PRIMARY KEY(attempt,ref), UNIQUE(ref,version)
) STRICT;
