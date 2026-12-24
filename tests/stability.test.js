import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/index.js';
import {runLogged} from '../src/system.js';
import {runNotifications} from '../src/notifications.js';

function database(dir){
 const raw=new DatabaseSync(':memory:');
 for(const f of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort())raw.exec(readFileSync(dir+'/'+f,'utf8'));
 return {raw,prepare(sql){
  let args=[];
  return {bind(...values){args=values;return this;},
   async first(){return raw.prepare(sql).get(...args);},
   async all(){return {results:raw.prepare(sql).all(...args)};},
   async run(){return {meta:raw.prepare(sql).run(...args)};}};
 },batch(statements){return Promise.all(statements.map(s=>s.run()));}};
}
function setup(){
 const env={DB:database('migrations'),PRIVATE_DB:database('private-migrations'),ADMIN_TOKEN:'synthetic-only-administrator-token-0000'};
 const req=(path,method='GET',body)=>worker.fetch(new Request('https://example.test/api/admin/'+path,{method,headers:{Authorization:'Bearer '+env.ADMIN_TOKEN,'content-type':'application/json'},body:JSON.stringify(body)}),env);
 return {env,pub:env.DB.raw,priv:env.PRIVATE_DB.raw,req};
}
test('all module and system buttons respect the scheduled lease',async()=>{
 const {env,req}=setup();
 for(const job of ['notifications','radar','discovery','quality']){
  await runLogged(env,job,async()=>{
   for(const response of [await req(job+'/run','POST'),await req('system/run','POST',{job})]){
    assert.equal((await response.json()).outcome,'already_running');
   }
  });
 }
});
test('expired success and failure cannot overwrite a new owner',async()=>{
 for(const fails of [true,false]){
  const {env,pub}=setup();
  const old=runLogged(env,'quality',async()=>{
   pub.exec("UPDATE system_jobs SET last_started=datetime('now','-11 minutes')");
   await runLogged(env,'quality',async()=>[{status:'error'}]);
   if(fails)throw Error('obsolete');
  });
  if(fails)await assert.rejects(old);else assert.equal((await old).outcome,'superseded');
  assert.equal(pub.prepare('SELECT outcome FROM system_jobs').get().outcome,'check_results');
  assert.deepEqual(pub.prepare('SELECT outcome FROM system_runs ORDER BY id').all().map(r=>r.outcome),['timeout','check_results']);
 }
});
const now=Date.UTC(2026,11,21,1);
test('notification window includes both endpoints, drains large tied sources and deduplicates reruns',async()=>{
 const {env,pub,priv}=setup();
 priv.exec('UPDATE notification_settings SET daily=0,weekly=0');
 const radar=pub.prepare("INSERT INTO radar_items(id,source_id,title,url,fingerprint,detected_at) VALUES (?,'fed-banking','news',?,?,?)");
 for(let i=0;i<730;i++)radar.run(String(i),'https://example.test/'+i,String(i),'2026-12-14 01:00:00');
 radar.run('old','a','old','2026-12-14 00:59:59');
 radar.run('future','b','future','2026-12-21 01:00:01');
 pub.exec("INSERT INTO discovery_documents(id,title,url,kind,detected_at) VALUES ('1','news','https://example.test/1','Rule','2026-12-21 01:00:00')");
 for(let i=0;i<4;i++)await runNotifications(env,now+i*100);
 assert.equal(priv.prepare("SELECT count(*) n FROM notifications WHERE kind='new'").get().n,731);
 assert.equal(priv.prepare("SELECT count(*) n FROM notifications WHERE event_key IN ('radar:old','radar:future')").get().n,0);
 assert.equal((await runNotifications(env,now)).count,0);
});

test('only explicit throttling retries once after an hour, with per-attempt history',async()=>{
 for(const [status,expected,calls] of [[429,'rejected_429',2],[400,'rejected_400',1],[503,'unconfirmed',1],[200,'accepted',1]]){
  const {env,priv}=setup();
  Object.assign(env,{TELEGRAM_BOT_TOKEN:'123456789:abcdefghijklmnopqrstuvwxyz0123456789',TELEGRAM_CHAT_ID:'12345678'});
  priv.exec('UPDATE notification_settings SET telegram=1,weekly=0');
  let sent=0;
  const send=async()=>{sent++;return new Response('{"ok":true}',{status});};
  await runNotifications(env,now,send);
  priv.exec("UPDATE notification_deliveries SET created_at='2026-12-21 01:00:00'");
  await runNotifications(env,now+3599000,send);
  assert.equal(sent,1);
  for(const hours of [1,2,3])await runNotifications(env,now+hours*3600000,send);
  assert.equal(sent,calls);
  assert.deepEqual(priv.prepare('SELECT status FROM delivery_attempts').all().map(r=>r.status),Array(calls).fill(expected));
 }
});
