import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reserve,selectSources,MODEL} from '../src/assistant.js';
import worker from '../src/index.js';
const token='abcdefghijklmnopqrstuvwxyz0123456789';
function wrap(sqlite){return {prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};}};}
test('AI retrieval uses explicit selections and bilingual keywords without inventing sources',()=>{
 const rows=[{kind:'record',id:'a',title:'Bank account',category:'金融'},{kind:'radar',id:'b',title:'Mobile plan'}];
 assert.equal(selectSources(rows,'银行开户',[],'ask')[0].id,'a');
 assert.equal(selectSources(rows,'',[],'ask').length,0);
 assert.equal(selectSources(rows,'bank',['radar:b'],'compare')[0].id,'b');
 assert.equal(selectSources(rows,'',[],'digest')[0].id,'b');
});
test('AI usage cap is atomic and resets by UTC day',async()=>{
 const s=new DatabaseSync(':memory:');s.exec(readFileSync(new URL('../migrations/0007_ai.sql',import.meta.url),'utf8'));
 const db=wrap(s);for(let i=0;i<5;i++)assert.equal(await reserve(db,'2026-11-29'),true);
 assert.equal(await reserve(db,'2026-11-29'),false);assert.equal(await reserve(db,'2026-11-30'),true);s.close();
});
test('AI endpoint checks authorization before any database or model access',async()=>{
 let touched=false;const env={ADMIN_TOKEN:token,get DB(){touched=true;throw Error();},get AI(){touched=true;throw Error();}};
 const r=await worker.fetch(new Request('https://example.test/api/admin/assistant'),env);assert.equal(r.status,401);assert.equal(touched,false);
});
test('AI sends only selected public data with consent, never reads private database and enforces quota',async()=>{
 const s=new DatabaseSync(':memory:');for(const name of ['0001_schema.sql','0002_seed.sql','0003_manage_catalog.sql','0004_radar.sql','0005_discovery.sql','0006_quality.sql','0007_ai.sql','0008_release.sql'])s.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 let calls=0;const env={DB:wrap(s),ADMIN_TOKEN:token,get PRIVATE_DB(){throw Error('private database touched');},AI:{async run(model,args){calls++;assert.equal(model,MODEL);assert.equal(args.max_tokens,600);assert.ok(args.messages[1].content.includes('lifeline-communication'));return {choices:[{message:{content:'test summary [1]'}}]};}}};
 const req=b=>worker.fetch(new Request('https://example.test/api/admin/assistant',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(b)}),env);
 const body={mode:'summary',query:'public information',selection:['record:lifeline-communication'],consent:true};
 assert.equal((await req({...body,consent:false})).status,400);
 assert.equal((await req({...body,query:'private note'})).status,400);
 for(let i=0;i<5;i++){const r=await req(body);assert.equal(r.status,200);const d=await r.json();assert.equal(d.sources.length,1);assert.equal(d.used,i+1);}
 assert.equal((await req(body)).status,429);assert.equal(calls,5);s.close();
});
test('PWA assets are installable and service worker bypasses APIs and authorization',()=>{
 const m=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));assert.equal(m.display,'standalone');assert.equal(m.start_url,'/');
 for(const size of [192,512]){const png=readFileSync(new URL('../public/icon-'+size+'.png',import.meta.url));assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);}
 const sw=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');assert.match(sw,/startsWith\('\/api\/'\)/);assert.match(sw,/headers.has\('authorization'\)/);assert.ok(!sw.includes('cache.put'));
});
