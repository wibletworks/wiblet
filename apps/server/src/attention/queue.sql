-- Dedicated synthetic Test schema. Append each audit entry and state together.
-- The runtime reader gets SELECT, the trusted writer SELECT and INSERT only.
CREATE TABLE attention_review (
  ticket text NOT NULL CHECK(length(ticket)=64),
  origin text NOT NULL CHECK(length(origin)=64),
  version bigint NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
  command text NOT NULL CHECK(length(command)=64),
  due bigint,
  record text NOT NULL CHECK(length(record) BETWEEN 1 AND 2048),
  PRIMARY KEY(ticket, version),
  UNIQUE(origin, version),
  UNIQUE(ticket, command)
);
CREATE INDEX attention_deadline ON attention_review(due,ticket) WHERE due IS NOT NULL;
