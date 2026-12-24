import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {periods,matches,deliver,runNotifications,notificationApi} from '../src/notifications.js';
import worker from '../src/index.js';
const token='abcdefghijklmnopqrstuvwxyz0123456789';
function wrap(sqlite){return {batch(statements){return Promise.all(statements.map(s=>s.run()));},prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};}};}
test('report periods use Beijing calendar and Monday week boundaries',()=>{
 const p=periods(Date.UTC(2026,10,29,16));assert.equal(p.today,'2026-11-30');assert.equal(p.weekday,1);assert.equal(p.daily.key,'2026-11-29');assert.equal(p.weekly.key,'2026-11-23');assert.equal(p.daily.start,'2026-11-28 16:00:00');assert.equal(p.daily.end,'2026-11-29 16:00:00');
 assert.equal(matches({keyword:'BANK',category:'金融'},'Bank account','金融 / 银行'),true);assert.equal(matches({keyword:'bank',category:'金融'},'Bank account',''),false);
});
test('notification endpoints deny access before reading either database',async()=>{
 let touched=false;const env={ADMIN_TOKEN:token,get DB(){touched=true;throw Error();},get PRIVATE_DB(){touched=true;throw Error();}};
 const r=await worker.fetch(new Request('https://example.test/api/admin/notifications'),env);assert.equal(r.status,401);assert.equal(touched,false);
});
test('external delivery is fixed destination API, fixed non-private payload, no redirect',async()=>{
 const env={TELEGRAM_BOT_TOKEN:'123456789:abcdefghijklmnopqrstuvwxyz0123456789',TELEGRAM_CHAT_ID:'12345678',RESEND_API_KEY:'re_abcdefghijklmnopqrstuvwxyz',NOTIFY_EMAIL_FROM:'sender@example.com',NOTIFY_EMAIL_TO:'owner@example.com'};
 let calls=0;const fetcher=async(u,o)=>{calls++;assert.equal(o.redirect,'manual');assert.ok(['api.telegram.org','api.resend.com'].includes(new URL(u).hostname));assert.ok(!o.body.includes('private note'));return new Response(JSON.stringify({ok:true,id:'accepted'}));};
 assert.equal(await deliver({},'telegram',fetcher),'not_configured');assert.equal(await deliver(env,'telegram',fetcher),'accepted');assert.equal(await deliver(env,'email',fetcher),'accepted');assert.equal(calls,2);
});
test('real SQLite notifications: dedupe, unread, expiry, digests, delivery opt-in, API',async()=>{
 const pub=new DatabaseSync(':memory:'),priv=new DatabaseSync(':memory:');
 for(const name of ['0001_schema.sql','0002_seed.sql','0003_manage_catalog.sql','0004_radar.sql','0005_discovery.sql','0006_quality.sql'])pub.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 for(const name of ['0001_personal.sql','0002_notifications.sql','0003_delivery.sql'])priv.exec(readFileSync(new URL('../private-migrations/'+name,import.meta.url),'utf8'));
 pub.exec("INSERT INTO radar_items(id,source_id,title,url,fingerprint,detected_at) VALUES ('test','fed-banking','Bank update','https://www.federalreserve.gov/test','hash','2026-11-29 01:00:00'); UPDATE records SET expires_at='2026-12-02' WHERE id='lifeline-communication'; UPDATE radar_sources SET failures=2 WHERE id='fed-banking';");
 const env={DB:wrap(pub),PRIVATE_DB:wrap(priv),ADMIN_TOKEN:token};
 let calls=0;const fetcher=async()=>{calls++;return new Response('{"ok":true}');};
 const now=Date.UTC(2026,10,30,1);const a=await runNotifications(env,now,fetcher);assert.ok(a.count>=5);assert.equal((await runNotifications(env,now,fetcher)).count,0);assert.equal(calls,0);
 const req=(path,method='GET',body)=>worker.fetch(new Request('https://example.test/api/admin/notifications'+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),env);
 const before=await (await req('')).json();assert.equal(before.unread,a.count);assert.equal((await req('/read-all','POST')).status,200);assert.equal((await (await req('')).json()).unread,0);
 const settings={new_items:true,changes:true,expiry:true,health:true,daily:true,weekly:true,telegram:true,email:false,keyword:'',category:'',expiry_days:7};
 assert.equal((await req('/settings','PUT',settings)).status,400);
 env.TELEGRAM_BOT_TOKEN='123456789:abcdefghijklmnopqrstuvwxyz0123456789';env.TELEGRAM_CHAT_ID='12345678';assert.equal((await req('/settings','PUT',settings)).status,200);
 pub.exec("INSERT INTO radar_items(id,source_id,title,url,fingerprint,detected_at) VALUES ('test2','fed-banking','Another update','https://www.federalreserve.gov/test2','hash2','2026-11-30 01:00:00')");
 await runNotifications(env,now+3600000,fetcher);await runNotifications(env,now+7200000,fetcher);assert.equal(calls,1);
 assert.equal(priv.prepare('SELECT count(*) n FROM notification_deliveries').get().n,1);
 pub.close();priv.close();
});

test('scheduled jobs use independent cron invocations',async()=>{
 const env={get DB(){throw Error('test database unavailable');}};let promise;await worker.scheduled({cron:'7 * * * *'},env,{waitUntil(p){promise=p;}});assert.ok(promise);await assert.rejects(promise,/scheduled_job_failed/);
 let called=false;await worker.scheduled({cron:'0 * * * *'},env,{waitUntil(){called=true;}});assert.equal(called,false);
});
