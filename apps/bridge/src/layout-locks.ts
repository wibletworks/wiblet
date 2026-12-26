// Generated only in Keeper's fresh, paired Test DDL transaction. No table
// privileges, role membership or mutable search path for either caller.
export function layoutLocks(namespace:string){
  if(!/^p_test_[a-f0-9]{40}$/.test(namespace))throw Error('Invalid physical area');
  return `
    CREATE TABLE plugin_control.writers (
      login name PRIMARY KEY, generation bigint NOT NULL UNIQUE,
      form text NOT NULL CHECK(form IN ('question','enquiry')), authority text NOT NULL, expires bigint NOT NULL);
    CREATE TABLE plugin_control.entries (receipt uuid PRIMARY KEY REFERENCES live.attempts(receipt), number bigint UNIQUE NOT NULL);
    REVOKE ALL ON plugin_control.writers,plugin_control.entries FROM PUBLIC;

    CREATE FUNCTION plugin_control.add_entry(ticket uuid,cells jsonb)
    RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
    DECLARE n bigint; chosen text; rushed boolean;
    BEGIN
      SELECT a.form,a.rush INTO STRICT chosen,rushed FROM live.attempts a
      JOIN plugin_ops.attempts m ON m.receipt=a.receipt AND m.plugin='forms' AND m.xmin=a.xmin
      JOIN plugin_control.writers w ON w.login=session_user AND w.form=a.form
      JOIN plugin_ops.current_release r ON r.plugin=m.plugin AND r.stage='test' AND r.generation=w.generation AND r.enabled
      JOIN plugin_ops.grants g ON g.plugin=r.plugin AND g.generation=w.generation AND g.enabled AND g.authority=w.authority
      JOIN form_receipts.intake i ON i.generation=w.generation AND i.plugin=r.plugin AND i.candidate=r.candidate
      JOIN live.policy y ON y.number=i.policy AND y.open->a.form->>'to'='forms.send'
      JOIN notice_trial.policy p ON p.name=r.database_id AND p.site=r.site AND p.stage=r.stage AND NOT p.external
      JOIN plugin_off.stage s ON s.active AND s.database_id=r.database_id AND s.epoch=p.epoch AND s.site=r.site
      JOIN plugin_off.install_decision d ON d.job=i.decision#>>'{receipt,job}' AND NOT d.withdrawn
      WHERE current_database()='wiblet_test' AND a.receipt=ticket AND a.act='forms.send'
        AND a.xmin=pg_current_xact_id()::xid AND NOT i.closed AND i.expires=w.expires
        AND g.expires>clock_timestamp() AND d.expires>extract(epoch FROM clock_timestamp())
        AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN greatest(y.wall,r.high_water)
          AND least(y.wall+y.fresh*1000,i.expires-1)
      FOR SHARE OF a,m,w,g,i,y,p,s,d FOR UPDATE OF r;
      IF jsonb_typeof(cells) IS DISTINCT FROM 'object' OR cells->>'form' IS DISTINCT FROM chosen
        OR cells->>'state' NOT IN ('spam','new') OR (rushed AND cells->>'state'<>'spam')
        OR jsonb_typeof(cells->'from') IS DISTINCT FROM 'string'
        OR jsonb_typeof(cells->'message') IS DISTINCT FROM 'string'
        OR cells - ARRAY['form','state','from','message','name','more'] <> '{}'::jsonb
        OR (chosen='question' AND cells ?| ARRAY['name','more'])
        OR (chosen='enquiry' AND (jsonb_typeof(cells->'name') IS DISTINCT FROM 'string'
          OR jsonb_typeof(cells->'more') IS DISTINCT FROM 'array' OR jsonb_array_length(cells->'more')<>1))
        THEN RAISE EXCEPTION 'Invalid submission'; END IF;
      INSERT INTO ${namespace}.enquiry(form,state,"from",message,name,more)
        VALUES(chosen,cells->>'state',cells->>'from',cells->>'message',cells->>'name',coalesce(cells->'more','[]'::jsonb))
        RETURNING _number INTO STRICT n;
      INSERT INTO plugin_control.entries VALUES(ticket,n);
      RETURN n;
    END $fn$;
    CREATE FUNCTION plugin_control.advance_clock(text,bigint) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
      UPDATE plugin_ops.current_release r SET high_water=$2 FROM plugin_control.writers w
       WHERE current_database()='wiblet_test' AND r.stage='test' AND r.plugin='forms' AND r.plugin=$1
         AND w.login=session_user AND r.generation=w.generation AND r.enabled
         AND $2 BETWEEN r.high_water AND floor(extract(epoch FROM clock_timestamp())*1000)
         AND w.expires>extract(epoch FROM clock_timestamp())*1000
         AND EXISTS(SELECT FROM plugin_ops.journal j WHERE j.plugin=r.plugin AND j.generation=w.generation
           AND j.authority=w.authority AND j.writer=pg_current_xact_id() AND j.notice='off' AND j.job IS NULL)
       RETURNING true
    $fn$;
    CREATE FUNCTION plugin_control.hold_layout(text,text) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
    SELECT true FROM plugin_control.prepared p WHERE current_database()='wiblet_test'
      AND p.plugin='forms' AND p.plugin=$1 AND p.layout=$2 FOR SHARE OF p
    $fn$;
    CREATE FUNCTION plugin_control.hold_witness(
      text,uuid,bigint,text,text,text,text,bigint,bigint,uuid,uuid,text,text,text,text,jsonb,jsonb,text)
    RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
    SELECT true FROM plugin_ops.current_release r
    JOIN plugin_control.prepared p ON p.plugin=r.plugin AND p.layout=r.layout
    JOIN live.policy y ON y.number=$8
    JOIN plugin_ops.grants g ON g.plugin=r.plugin AND g.generation=r.generation AND g.enabled
    JOIN plugin_ops.records m ON m.plugin=r.plugin AND m.target='enquiry' AND m.number=$9
    JOIN ${namespace}.enquiry e ON e._number=m.number AND e._version=1
    JOIN plugin_control.entries z ON z.number=e._number AND z.xmin=e.xmin
    JOIN live.attempts a ON a.receipt=z.receipt AND a.xmin=e.xmin AND a.receipt=$10 AND NOT a.rush
    JOIN form_receipts.pending q ON q.receipt=a.receipt AND q.xmin=e.xmin AND q.ref=m.ref
    JOIN plugin_ops.journal j ON j.receipt=q.receipt AND j.visitor_receipt=a.receipt AND j.ref=m.ref
      AND j.generation=r.generation AND j.candidate=r.candidate AND j.authority=g.authority AND j.binding=r.binding
      AND j.actor='visitor' AND j.operation=m.operation AND j.plugin=r.plugin AND j.writer::xid=m.xmin
      AND j.xmin=q.xmin AND j.notice='off' AND j.job IS NULL
    JOIN form_receipts.intake i ON i.plugin=j.plugin AND i.generation=j.generation AND i.policy=y.number
      AND NOT i.closed AND i.expires>floor(extract(epoch FROM clock_timestamp())*1000)::bigint
      AND i.candidate=j.candidate AND i.decision->'release'->>'bundle'=$15
      AND i.decision->'receipt'=$16::jsonb AND i.decision->'scope'=$17::jsonb
    JOIN notice_trial.forms_received f ON f.receipt=q.receipt AND f.ref=q.ref AND f.entry=m.number
      AND f.xmin=q.xmin AND f.writer=j.writer AND f.consumer=r.package AND f.definition=m.digest
      AND f.activation=r.generation AND f.release=r.candidate AND f.status='off' AND f.job IS NULL
    WHERE current_database()='wiblet_test' AND r.plugin='forms' AND r.site=$1 AND r.database_id=$2 AND r.stage='test' AND r.enabled
      AND r.generation=$3 AND r.candidate=$4 AND r.package=$5 AND r.layout=$6 AND r.schema_digest=$7
      AND m.ref=$11 AND m.digest=$12 AND m.operation='forms.send' AND m.initial='new'
      AND e.state='new' AND e.form=$18 AND f.form=e.form AND a.form=e.form AND a.act=m.operation
      AND q.state='pending' AND q.kind='forms.received'
      AND m.comparison ~ '^[a-f0-9]{64}$' AND m.xmin=q.xmin AND j.writer<>pg_current_xact_id()
      AND encode(sha256(convert_to(r.binding,'UTF8')),'hex')=$13
      AND encode(sha256(convert_to(g.authority,'UTF8')),'hex')=$14
      AND clock_timestamp()<g.expires AND floor(extract(epoch FROM clock_timestamp())*1000)::bigint
        BETWEEN greatest(r.high_water,y.wall) AND y.wall+y.fresh*1000
    FOR SHARE OF r,p,y,g,m,e,z,a,q,j,i,f
    $fn$;
    CREATE FUNCTION plugin_control.hold_release(text,text,text,uuid,bigint,text,text,text,text,text,text,text)
    RETURNS TABLE(now_ms bigint, high_water bigint)
    LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
    SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now_ms,
        r.high_water FROM plugin_ops.current_release r
      JOIN live.bridge b ON b.name=r.database_id AND b.stage=r.stage
      JOIN plugin_control.prepared p ON p.plugin=r.plugin AND p.layout=r.layout
      JOIN plugin_ops.grants g ON g.plugin=r.plugin AND g.generation=r.generation
      JOIN plugin_control.writers w ON w.login=session_user AND w.generation=r.generation AND w.authority=g.authority
        AND w.expires>extract(epoch FROM clock_timestamp())*1000
      WHERE current_database()='wiblet_test' AND r.stage='test' AND r.plugin='forms' AND r.plugin=$1 AND r.site=$2 AND r.stage=$3 AND r.database_id=$4 AND r.generation=$5
        AND r.candidate=$6 AND r.package=$7 AND r.schema_digest=$8 AND r.layout=$9 AND r.binding=$10
        AND g.authority=$11 AND g.enabled AND r.enabled AND g.expires>clock_timestamp()
        AND current_database()=$12
      FOR UPDATE OF r FOR SHARE OF g,b,p
    $fn$;
    CREATE FUNCTION plugin_control.hold_receipt(bigint,uuid,text,uuid,bigint,uuid,text,text,boolean,timestamptz,bigint)
    RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
    SELECT p.generation AS registry FROM live.attempts a
    JOIN live.policy y ON y.number=$1 JOIN notice_trial.policy p ON p.installation=$2 AND p.site=$3
    JOIN job_trial.binding b ON (b.stage,b.name,b.epoch)=(p.stage,p.name,p.epoch)
    JOIN live.bridge l ON (l.stage,l.name)=(b.stage,b.name)
    WHERE NOT p.external AND current_database()='wiblet_test' AND p.stage='test' AND p.name=$4 AND p.epoch=$5
      AND b.restored_from IS NULL AND y.open->a.form->>'to'='forms.send'
      AND a.receipt=$6 AND a.form=$7 AND a.key=$8 AND a.rush=$9 AND a.act='forms.send'
      AND date_trunc('milliseconds',a.at)=$10::timestamptz AND a.xmin=pg_current_xact_id()::xid
      AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN y.wall AND least(y.wall+y.fresh*1000,$11::bigint-1)
      AND NOT EXISTS(SELECT FROM notice_trial.decisions d WHERE d.receipt=a.receipt)
    FOR SHARE OF a,y,p,b,l
    $fn$;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA plugin_control FROM PUBLIC;
    GRANT USAGE ON SCHEMA plugin_control TO wiblet_test_keeper;
    GRANT EXECUTE ON FUNCTION plugin_control.hold_layout,plugin_control.hold_witness TO wiblet_test_keeper`;
}
