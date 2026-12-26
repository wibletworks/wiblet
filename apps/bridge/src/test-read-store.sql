-- Keeper, once in a private Test transaction. No credential is issued here.
DO $guard$
BEGIN
  IF current_database()<>'wiblet_test' OR current_setting('listen_addresses')<>''
    OR (SELECT count(*) FROM live.bridge WHERE stage='test')<>1 THEN
    RAISE EXCEPTION 'isolated Test required';
  END IF;
END $guard$;
CREATE ROLE wb_forms_test_reader NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA forms_access;
REVOKE ALL ON SCHEMA forms_access FROM PUBLIC;
CREATE TABLE forms_access.approval (
  generation bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash bytea UNIQUE NOT NULL CHECK(octet_length(token_hash)=32),
  intent text UNIQUE NOT NULL, signature bytea UNIQUE NOT NULL CHECK(octet_length(signature)=64),
  closed boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX one_reader ON forms_access.approval(closed) WHERE NOT closed;
CREATE TABLE forms_access.delivery (
  generation bigint NOT NULL REFERENCES forms_access.approval,
  turn xid8 PRIMARY KEY DEFAULT pg_current_xact_id(),
  delivered timestamptz NOT NULL DEFAULT clock_timestamp(),
  action text NOT NULL CHECK(action IN ('menu','records','detail')),
  ref uuid, version bigint, CHECK((action='detail')=(ref IS NOT NULL AND version IS NOT NULL))
);
REVOKE ALL ON ALL TABLES IN SCHEMA forms_access FROM PUBLIC;

-- No dynamic field list. The only identifier is the Keeper-derived layout.
CREATE FUNCTION forms_access.step(secret bytea, op text, target uuid, wanted bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  g bigint; request jsonb; physical text; answer jsonb; item jsonb; rows_ jsonb:='[]';
BEGIN
  SELECT a.generation,a.intent::jsonb INTO STRICT g,request
  FROM forms_access.approval a
  JOIN package_trial.head h ON h.plugin='forms' AND h.stamp=a.intent::jsonb->'stamp'
    AND h.witness=a.intent::jsonb->'witness'
  JOIN live.bridge b ON b.stage='test' AND b.name::text=h.stamp#>>'{scope,database}'
  JOIN plugin_ops.current_release r ON r.plugin=h.plugin AND r.enabled AND r.stage='test'
    AND r.database_id=b.name AND r.site=h.stamp#>>'{scope,site}'
    AND r.package='3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01'
    AND r.package=h.stamp#>>'{active,pin,digest}' AND r.layout=h.witness->>'layout'
    AND r.candidate=h.witness->>'candidate' AND r.generation::text=h.stamp#>>'{active,release,generation}'
  JOIN plugin_off.stage s ON s.singleton AND s.active AND s.stage='test' AND s.database_id=b.name
    AND s.owner_id=h.stamp#>>'{scope,owner}' AND s.epoch::text=h.stamp#>>'{scope,epoch}'
  WHERE current_database()='wiblet_test' AND NOT a.closed AND a.token_hash=sha256(secret)
    AND (a.intent::jsonb->>'expires')::bigint>extract(epoch FROM clock_timestamp())*1000
    AND a.intent::jsonb->>'operation'='forms.read'
  FOR SHARE OF a,h,b,r,s;
  IF op='check' THEN RETURN jsonb_build_object('generation',g,'intent',request); END IF;
  IF op IN ('audit-menu','audit-records','audit-detail') THEN
    INSERT INTO forms_access.delivery(generation,action,ref,version) VALUES(g,substr(op,7),target,wanted);
    RETURN 'true'::jsonb;
  END IF;
  IF op NOT IN ('records','mapping','detail') OR op IS NULL OR (op='records')<>(target IS NULL)
    THEN RAISE EXCEPTION 'unknown projection'; END IF;
  physical:='p_test_'||left(encode(sha256(convert_to((request#>>'{stamp,scope,database}')||':'||
    (request#>>'{stamp,active,pin,digest}'),'UTF8')),'hex'),40);
  FOR item IN EXECUTE format(
    'SELECT jsonb_build_object(''ref'',m.ref,''state'',e.state,''version'',e._version) ||
       CASE WHEN $4 THEN jsonb_build_object(''message'',coalesce(e.message,'''')) ELSE ''{}''::jsonb END
     FROM plugin_ops.records m JOIN %I.enquiry e ON e._number=m.number
     JOIN plugin_ops.journal j ON j.ref=m.ref AND j.plugin=m.plugin AND j.operation=m.operation
       AND j.actor=''visitor'' AND j.visitor_receipt=j.receipt AND j.candidate=$5 AND j.generation=$6
     WHERE m.plugin=''forms'' AND m.target=''enquiry'' AND m.operation=''forms.send''
       AND e.form=$1 AND m.digest=$2 AND ($3 IS NULL OR m.ref=$3)
     ORDER BY m.number LIMIT 26 FOR SHARE OF m,e,j',physical)
    USING coalesce(request#>>'{witness,form}','question'),request#>>'{witness,digest}',target,op='detail',
      request#>>'{witness,candidate}',(request#>>'{stamp,active,release,generation}')::bigint
  LOOP
    rows_:=rows_||jsonb_build_array(item);
  END LOOP;
  IF op='records' AND jsonb_array_length(rows_)<=25 THEN RETURN rows_; END IF;
  IF target IS NULL OR jsonb_array_length(rows_)<>1 THEN RAISE EXCEPTION 'incomplete projection'; END IF;
  answer:=rows_->0;
  IF op='detail' AND wanted IS DISTINCT FROM (answer->>'version')::bigint THEN RAISE EXCEPTION 'changed'; END IF;
  RETURN answer;
END $$;
REVOKE ALL ON FUNCTION forms_access.step(bytea,text,uuid,bigint) FROM PUBLIC;
GRANT USAGE ON SCHEMA forms_access TO wb_forms_test_reader;
GRANT EXECUTE ON FUNCTION forms_access.step(bytea,text,uuid,bigint) TO wb_forms_test_reader;
