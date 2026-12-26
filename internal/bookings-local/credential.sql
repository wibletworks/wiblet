-- Dedicated disposable Test connection only. The runner owns BEGIN and ROLLBACK.
CREATE TEMP TABLE booking_source (
  site text PRIMARY KEY, stage text NOT NULL, digest text NOT NULL, generation integer NOT NULL,
  provider_count integer NOT NULL, policy text NOT NULL, enabled integer NOT NULL
) ON COMMIT DROP;
CREATE TEMP TABLE booking_identity (
  realm text NOT NULL, person text NOT NULL, epoch integer NOT NULL, active integer NOT NULL,
  PRIMARY KEY (realm, person)
) ON COMMIT DROP;
CREATE TEMP TABLE booking_access (
  fingerprint text PRIMARY KEY, realm text NOT NULL, person text NOT NULL, epoch integer NOT NULL,
  site text NOT NULL, stage text NOT NULL, generation integer NOT NULL, permission text NOT NULL,
  agent text, client_id text, grant_id text, operation_pin text NOT NULL,
  expires bigint NOT NULL, active integer NOT NULL
) ON COMMIT DROP;
CREATE TEMP TABLE booking_summary (
  site text NOT NULL, stage text NOT NULL, generation integer NOT NULL,
  ref text PRIMARY KEY, member text NOT NULL, slot text NOT NULL,
  revision integer NOT NULL, state text NOT NULL
) ON COMMIT DROP;
INSERT INTO booking_identity VALUES ('member','m1',1,1), ('member','m2',1,1), ('staff','staff1',1,1);
INSERT INTO booking_summary VALUES ('demo','test',3,'r1','m1','s1',2,'confirmed'),
  ('demo','test',3,'r2','m2','s2',1,'held');
