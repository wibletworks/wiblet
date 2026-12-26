-- Keeper, private Test only, in a transaction after installed-visitor.sql and
-- off-owner.sql. Dedicated non-login definer owns the locks. No table grants
-- to the operation writer. Keep EXECUTE revoked until provisioned explicitly.
CREATE FUNCTION form_receipts.hold_install(seq bigint, token text, ticket text,
  original text, reviewed text, asked text, answered text, inventory bigint)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT true FROM form_receipts.intake i
  JOIN plugin_off.stage s ON s.singleton AND s.active AND s.stage='test'
  JOIN live.bridge b ON b.single AND b.name=s.database_id AND b.stage=s.stage
  JOIN job_trial.binding t ON t.single AND t.stage=b.stage AND t.name=b.name
    AND t.epoch=s.epoch AND t.restored_from IS NULL
  JOIN plugin_off.job j ON j.job=ticket AND j.epoch=s.epoch AND j.owner_id=s.owner_id AND j.state='spent'
  JOIN plugin_off.receipt a ON a.job=j.job AND a.request=j.request AND a.generation=j.generation+1
  JOIN plugin_off.package p ON p.job=j.job AND p.id=i.plugin AND p.version='1.1.1'
  JOIN plugin_off.install_exchange x ON x.job=j.job AND x.once=i.nonce AND x.claim_id IS NOT NULL
  JOIN plugin_off.install_decision d ON d.job=j.job AND NOT d.withdrawn
  JOIN plugin_off.owner_event e ON e.job=j.job AND e.action='install-off' AND e.proof=d.signature
  WHERE current_database()='wiblet_test' AND s.db_name=current_database()
    AND i.plugin='forms' AND NOT i.closed AND i.generation=seq AND i.nonce=token
    AND i.expires>floor(extract(epoch FROM clock_timestamp())*1000)
    AND i.decision#>>'{scope,stage}'=s.stage AND i.decision#>>'{scope,database}'=s.database_id::text
    AND i.decision#>>'{scope,site}'=s.site AND i.decision#>>'{scope,epoch}'=s.epoch::text
    AND i.decision#>>'{scope,owner}'=s.owner_id
    AND i.decision#>>'{scope,ownerSpki}'=translate(encode(s.owner_spki,'base64'),'+/=','-_')
    AND i.decision#>>'{release,generation}'=i.generation::text
    AND i.decision#>>'{receipt,job}'=j.job AND i.decision#>>'{receipt,request}'=j.request
    AND i.decision#>>'{receipt,proof}'=a.proof AND i.decision#>>'{receipt,generation}'=a.generation::text
    AND i.decision#>>'{receipt,sourcePin}'=p.record->>'sourcePin'
    AND s.source_pins->>p.id=p.record->>'sourcePin'
    AND i.decision->'pin'=jsonb_build_object('publisher','wiblet-works','id',p.id,
      'version',p.version,'digest','3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01')
    AND p.record @> (i.decision->'pin') AND p.record->>'state'='off'
    AND s.generation=inventory AND a.generation<=inventory AND a.packages=1 AND a.proof=original
    AND x.ask_signature=asked AND x.answer_signature=answered AND d.fingerprint=reviewed
    AND d.expires>extract(epoch FROM clock_timestamp())
  FOR SHARE OF i,s,b,t,j,a,p,x,d,e
$$;
REVOKE ALL ON FUNCTION form_receipts.hold_install FROM PUBLIC;
