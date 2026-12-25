-- One private site/stage database. Only the dispatcher owns this table.
-- Fingerprint the immutable operation record. Do not copy recipient data or credentials.
CREATE TABLE notice_dispatch (
  job text PRIMARY KEY NOT NULL,
  source text NOT NULL,
  receipt text NOT NULL UNIQUE,
  proof text NOT NULL CHECK (length(proof) = 64),
  created bigint NOT NULL CHECK (created BETWEEN 0 AND 9007199254740991),
  updated bigint NOT NULL CHECK (updated >= created),
  revision integer NOT NULL CHECK (revision >= 1),
  state text NOT NULL CHECK (state IN ('ready','claimed','sending','accepted','unknown','held',
    'failed','quota','conflict','rate-held','exhausted')),
  attempts integer NOT NULL CHECK (attempts BETWEEN 0 AND 3),
  due bigint NOT NULL,
  lease bigint NOT NULL CHECK ((state IN ('claimed','sending')) = (lease > 0))
);
