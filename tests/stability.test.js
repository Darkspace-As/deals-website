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
 },async batch(statements){
  raw.exec('BEGIN');
  try{
   const results=[];
   for(const s of statements)results.push(await s.run());
   raw.exec('COMMIT');
   return results;
  }catch(e){raw.exec('ROLLBACK');throw e;}
 }};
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
  assert.equal(priv.prepare("SELECT created_at FROM notification_deliveries").get().created_at,"2026-12-21 01:00:00");
  await runNotifications(env,now+3599000,send);
  assert.equal(sent,1);
  for(const hours of [1,2,3])await runNotifications(env,now+hours*3600000,send);
  assert.equal(sent,calls);
  assert.deepEqual(priv.prepare('SELECT status FROM delivery_attempts').all().map(r=>r.status),Array(calls).fill(expected));
 }
});

import {runDiscovery} from '../src/discovery.js';
test('multi-keyword paging freezes size and date, backs off then resumes without duplicates',async()=>{
 const {env,pub}=setup();
 pub.exec("UPDATE discovery_keywords SET enabled=0 WHERE id='itin'");
 const requests=[];
 const fetcher=async url=>{
  const params=new URL(url).searchParams;
  requests.push(params);
  const page=Number(params.get('page'));
  const results=Array.from({length:page===1?20:6},(_,i)=>{
   const id='2026-'+((page-1)*20+i);
   return {document_number:id,title:'Policy '+id,html_url:'https://www.federalregister.gov/documents/'+id};
  });
  return Response.json({count:26,results});
 };
 const first=await runDiscovery(env.DB,fetcher,86000);
 assert.deepEqual(first.map(r=>r.more),[true,true]);
 await runDiscovery(env.DB,async()=>new Response('',{status:503}),86100);
 assert.deepEqual(await runDiscovery(env.DB,fetcher,86200),[]);
 await runDiscovery(env.DB,fetcher,89800,{DISCOVERY_PAGE_SIZE:5});
 assert.deepEqual(requests.map(p=>p.get('page')),['1','1','2','2']);
 assert.ok(requests.every(p=>p.get('conditions[publication_date][lte]')==='1970-01-01'&&p.get('per_page')==='20'));
 assert.equal(pub.prepare('SELECT count(*) n FROM discovery_matches').get().n,52);
 assert.equal(pub.prepare('SELECT count(*) n FROM discovery_documents').get().n,26);
});

import {runRadar} from '../src/radar.js';
test('official pages are opt-in, detect changes and reject unexpected templates',async()=>{
 const {env,pub}=setup();
 const ids="('chase-checking','visible-esim','irs-itin')";
 assert.equal(pub.prepare('SELECT sum(enabled) n FROM radar_sources WHERE id IN '+ids).get().n,0);
 pub.exec('UPDATE radar_sources SET enabled=id IN '+ids);
 const mock=value=>async url=>{
  const marker=url.includes('chase')?'Total Checking':url.includes('visible')?'eSIM':'ITIN';
  return new Response('<main>'+(value?marker:'')+' public sample '.repeat(12)+value+'</main>',{headers:{'content-type':'text/html'}});
 };
 await runRadar(env.DB,mock('first'),1);
 assert.deepEqual((await runRadar(env.DB,mock('second'),22000)).map(r=>r.count),[1,1,1]);
 assert.deepEqual((await runRadar(env.DB,mock(''),44000)).map(r=>r.outcome),Array(3).fill('missing_marker'));
});

test('admin pages filter before counting and paginate ties, histories and delivery attempts',async()=>{
 const {req,pub,priv}=setup();
 for(let i=0;i<58;i++){
  pub.prepare("INSERT INTO discovery_documents(id,title,url,kind) VALUES (?, ?, ?, 'Rule')").run('2026-'+i,'Policy '+i,'https://example.test/'+i);
  priv.prepare("INSERT INTO notifications(event_key,kind,title,body) VALUES (?,?,?,'test')").run('key'+i,i%2?'new':'change','News '+i);
 }
 priv.exec("INSERT INTO notification_deliveries(event_key,channel,status) VALUES ('push:test','email','accepted')");
 for(const path of ['quality','system','notifications','discovery','radar','quality/history/lifeline-communication']){
  const r=await req(path);
  assert.equal(r.status,200,path);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.ok((await r.json()).pages);
 }
 const a=await (await req('discovery')).json(),b=await (await req('discovery?documentsPage=2')).json();
 assert.equal(a.pages.documents.total,58);
 assert.equal(new Set([...a.documents,...b.documents].map(r=>r.id)).size,50);
 const c=await (await req('notifications?kind=new&messagesPage=2&unread=1')).json();
 assert.equal(c.pages.messages.total,29);
 assert.equal(c.messages.length,4);
 assert.equal(c.deliveries[0].history,'accepted');
 assert.equal((await (await req('quality?candidatesFilter=policy%2057')).json()).pages.candidates.total,1);
 assert.equal((await (await req("discovery?documentsFilter=%27%20OR%201%3D1")).json()).documents.length,0);
});

test('history preserves the next snapshot for a page boundary comparison',async()=>{
 const {pub,req}=setup();
 for(let i=0;i<35;i++)pub.prepare("UPDATE records SET title=? WHERE id='lifeline-communication'").run('Title '+i);
 const a=await (await req('quality/history/lifeline-communication')).json();
 const b=await (await req('quality/history/lifeline-communication?versionsPage=2')).json();
 assert.equal(a.pages.versions.total,36);
 assert.deepEqual(a.previous,b.versions[0].snapshot);
 assert.equal(b.versions.length,11);
});
test('public pagination bounds each transfer and excludes archives; admin and errors stay uncached',async()=>{
 const {env,pub}=setup();
 pub.exec(`WITH RECURSIVE ns(id) AS (SELECT 1 UNION ALL SELECT id+1 FROM ns WHERE id<60)
  INSERT INTO records(id,title,provider,category_id,summary,amount,details,source_url,tags,verified_at)
  SELECT 'mock-'||id,'Mock','provider','bank','sample','n/a','test','https://example.test/'||id,'[]','2026-12-01' FROM ns;
  UPDATE records SET archived_at=CURRENT_TIMESTAMP WHERE id='mock-1';`);
 const get=page=>worker.fetch(new Request('https://example.test/api/records?page='+page),env);
 const first=await (await get(1)).json(),last=await (await get(first.next)).json();
 assert.equal(first.records.length,50);
 const ids=new Set([...first.records,...last.records].map(r=>r.id));
 assert.equal(ids.size,66);assert.ok(!ids.has('mock-1'));assert.equal(last.next,null);
 pub.prepare("UPDATE records SET archived_at=CURRENT_TIMESTAMP WHERE id=?").run(first.records[0].id);
 const after=value=>worker.fetch(new Request('https://example.test/api/records?cursor='+value),env);
 const rest=await (await after(encodeURIComponent(first.nextCursor))).json();
 assert.deepEqual(rest.records,last.records);
 assert.equal(rest.nextCursor,null);
 for(const bad of ['','abc','0:bad%20id','0:mock-2&page=2','0:mock-2&cursor=1:a'])
  assert.equal((await after(bad)).status,400);
 const invalid=await get(-1);assert.equal(invalid.status,400);assert.equal(invalid.headers.get('cache-control'),'no-store');
});
test('concurrent search reservations cap provider calls, including failures',async()=>{
 const {env}=setup();
 const {webSearch}=await import('../src/system.js');
 let calls=0;
 const results=await Promise.allSettled(Array.from({length:18},()=>webSearch(env,'sample',async()=>{
  calls++;throw Error('network');
 })));
 assert.equal(calls,10);
 assert.equal(results.filter(x=>x.reason?.message==='daily_limit').length,8);
});

function telegramFixture(){
 const fixture=setup();
 Object.assign(fixture.env,{TELEGRAM_BOT_TOKEN:'123456:'+('x'.repeat(24)),TELEGRAM_CHAT_ID:'123456'});
 fixture.priv.exec('UPDATE notification_settings SET telegram=1,weekly=0');
 return fixture;
}
test('an interrupted private write cannot lose the only daily reminder',async()=>{
 const {env,priv}=telegramFixture();
 let calls=0;
 const send=async()=>{calls++;return Response.json({ok:true});};
 priv.exec(`CREATE TRIGGER stop_delivery BEFORE INSERT ON notification_deliveries
  BEGIN SELECT RAISE(ABORT,'simulated write interruption'); END`);
 await assert.rejects(runNotifications(env,now,send));
 priv.exec('DROP TRIGGER stop_delivery');
 await runNotifications(env,now,send);
 await runNotifications(env,now,send);
 assert.equal(calls,1);
 assert.equal(priv.prepare('SELECT count(*) n FROM notifications').get().n,1);
});
test('a queued send survives a crash before claim, sending is never replayed',async()=>{
 const {env,priv}=telegramFixture();
 priv.exec(`INSERT INTO notification_deliveries(event_key,channel,status)
  VALUES('push:2026-12-21','telegram','queued')`);
 let calls=0;
 const send=async()=>{calls++;return Response.json({ok:true});};
 priv.exec('UPDATE notification_settings SET daily=0');
 await runNotifications(env,now,send);
 assert.equal(calls,1);
 priv.exec("UPDATE notification_deliveries SET status='sending'");
 await runNotifications(env,now+7200000,send);
 assert.equal(calls,1);
});
test('disabling a channel during a scan prevents a new claim',async()=>{
 const {env,priv}=telegramFixture();
 const original=env.DB.prepare;
 env.DB.prepare=sql=>{
  priv.exec('UPDATE notification_settings SET telegram=0');
  return original(sql);
 };
 let calls=0;
 await runNotifications(env,now,async()=>{calls++;return Response.json({ok:true});});
 assert.equal(calls,0);
});
test('a timed out worker cannot commit fetched results after takeover',async()=>{
 const {env,pub,req}=setup();
 pub.exec("UPDATE radar_sources SET enabled=id='fed-banking'");
 env.fetcher=async()=>{
  pub.exec("UPDATE system_jobs SET last_started=datetime('now','-11 minutes')");
  await runLogged(env,'radar',async()=>[]);
  return new Response('<rss><item><title>Late</title><link>/late</link></item></rss>',{headers:{'content-type':'text/xml'}});
 };
 const response=await req('radar/run','POST');
 assert.equal((await response.json()).outcome,'superseded');
 assert.equal(pub.prepare('SELECT count(*) n FROM radar_items').get().n,0);
 assert.equal(pub.prepare('SELECT count(*) n FROM radar_runs').get().n,0);
});

test('interrupted source and quality claims expire with the ten-minute job lease',async()=>{
 const {env,pub}=setup();
 const {runRadar}=await import('../src/radar.js');
 const {runQuality}=await import('../src/quality.js');
 pub.exec("UPDATE radar_sources SET enabled=id='fed-banking'");
 const fixture=async()=>new Response('<rss><item><title>Late</title><link>/late</link></item></rss>',{headers:{'content-type':'text/xml'}});
 for(const run of [runRadar,runQuality])await run(env.DB,fixture,12345,()=>false);
 assert.equal(pub.prepare('SELECT next_check FROM quality_checks').get().next_check,12945);
 assert.equal(pub.prepare('SELECT next_check FROM radar_sources WHERE enabled=1').get().next_check,12945);
});

test('quality ranks once per page, assistant picker skips article bodies',async()=>{
 const {env,req,pub}=setup();
 pub.exec("INSERT INTO discovery_documents(id,title,url,kind) VALUES ('123','Example','https://example.test/a','Rule')");
 const sql=[],prepare=env.DB.prepare;
 env.DB.prepare=q=>{sql.push(q);return prepare(q);};
 const result=await (await req('quality?candidatesFilter=example')).json();
 assert.equal(result.pages.candidates.total,1);
 assert.equal(sql.filter(q=>q.includes('row_number()')).length,1);
 assert.equal((await (await req('quality?candidatesPage=4')).json()).pages.candidates.number,1);
 sql.length=0;
 const picker=await (await req('assistant')).json();
 assert.ok(picker.items.some(r=>r.id==='123'));
 assert.equal(sql.some(q=>/intel_content|r\.details/.test(q)),false);
});

test('discovery respects an explicit last page when total count is missing',async()=>{
 const {env}=setup();
 const fetcher=()=>Response.json({total_pages:1,next_page_url:null,results:[
  {document_number:'2026-10',title:'Policy',html_url:'https://www.federalregister.gov/documents/10'}]});
 const [first]=await runDiscovery(env.DB,fetcher,12345,{DISCOVERY_PAGE_SIZE:1});
 assert.equal(first.more,false);
});
