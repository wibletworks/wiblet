import {randomBytes} from 'node:crypto';
import {Pool} from 'pg';
import {lstat,realpath} from 'node:fs/promises';
import type {Client} from '../../../tools/plugin-sdk/postgres-off.mts';
import {heldPlan,type Supervisor} from './keeper-off.ts';

function need(ok:unknown):asserts ok{if(!ok)throw Error('Test vault unavailable');}
// Only the independent Keeper supplies the already measured Unix socket.
// No password, URI, user selection or privileged connection crosses into Live.
export async function testVisitorVault(s:Supervisor,connect:()=>Promise<Client>,directory:string,port:number){
  return privateVault(s,connect,directory,port,false);
}

// A reader uses a separate vault and cannot create visitor or Keeper logins.
export async function testReaderVault(s:Supervisor,connect:()=>Promise<Client>,directory:string,port:number){
  const {provisionScram,open,close}=await privateVault(s,connect,directory,port,true);
  return {provisionScram,open,close};
}
async function privateVault(s:Supervisor,connect:()=>Promise<Client>,directory:string,port:number,reader:boolean){
  const held=heldPlan(s),r=held.plan.review;
  need(Number.isInteger(port)&&port>=1024&&port<=65535&&directory.startsWith('/')&&directory.length<90&&
    await realpath(directory)===directory);
  const path=directory+'/.s.PGSQL.'+port;
  async function sample(){
    await held.current();
    const d=await lstat(directory),f=await lstat(path);
    need(d.isDirectory()&&d.uid===process.getuid!()&&!(d.mode&0o077)&&f.isSocket()&&f.uid===d.uid&&
      await realpath(directory)===directory);
    return [d.dev,d.ino,f.dev,f.ino].join('/');
  }
  const original=await sample();
  const pools=new Map<string,Pool>();
  let closed=false;
  async function check(){need(!closed&&await sample()===original);}
  return {connect,async provisionScram(db:Client,login:string){
    await check();
    need(!pools.has(login)&&(reader?login==='wb_forms_test_reader':login==='wiblet_test_keeper'||/^login_[0-9a-f]{44}$/.test(login)));
    need((await db.query(`SELECT 1 WHERE current_database()='wiblet_test' AND current_user=session_user
      AND session_user='postgres' AND current_setting('listen_addresses')='' AND inet_server_addr() IS NULL
      AND current_setting('port')::int=$1 AND current_setting('unix_socket_directories')=$2
      AND plugin_off.target($3,$4,$5) AND NOT pg_is_in_recovery()
      AND EXISTS(SELECT FROM pg_authid WHERE rolname=$6 AND NOT rolcanlogin AND rolpassword IS NULL
        AND xmin=pg_current_xact_id()::xid)`,[port,directory,r.database,r.epoch,held.plan.systems.test,login])).rowCount===1);
    const password=randomBytes(48).toString('base64url');
    await db.query(`SET LOCAL password_encryption='scram-sha-256'; SET LOCAL log_statement='none';
      SET LOCAL log_min_error_statement='panic'; SET LOCAL log_parameter_max_length=0;
      SET LOCAL log_parameter_max_length_on_error=0;
      CREATE FUNCTION pg_temp.issue_test_login(text,text) RETURNS void LANGUAGE plpgsql
        SET search_path=pg_catalog,pg_temp AS $issue$
        BEGIN EXECUTE format('ALTER ROLE %I LOGIN PASSWORD %L',$1,$2); END $issue$`);
    try{await db.query('SELECT pg_temp.issue_test_login($1,$2)',[login,password]);}
    catch{throw Error('Test credential unavailable');}
    await db.query('DROP FUNCTION pg_temp.issue_test_login(text,text)');
    await check();
    const pool=new Pool({host:directory,port,user:login,database:'wiblet_test',password,
      ssl:false,max:login==='wiblet_test_keeper'?5:1,connectionTimeoutMillis:2000,
      options:'-c search_path=pg_catalog,pg_temp -c statement_timeout=5000'});
    pool.on('error',()=>{});
    pools.set(login,pool);
  },async open(login:string){
    await check();
    const pool=pools.get(login);
    need(pool);
    const db=await pool.connect();
    try{await check();return db;}catch{db.release(true);throw Error('Test socket unavailable');}
  },async close(){
    closed=true;
    await Promise.all([...pools.values()].map(pool=>pool.end()));
    pools.clear();
  }};
}
