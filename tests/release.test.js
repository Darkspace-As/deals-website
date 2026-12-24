import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {MODEL,modelAnswer,modelOptions} from '../src/assistant.js';
import {fullTextUrl,fetchDocument,boundedFetch,autoReport} from '../src/intelligence.js';
import {backupPage,backupTables,runLogged,webSearch} from '../src/system.js';
import worker from '../src/index.js';
const token='abcdefghijklmnopqrstuvwxyz0123456789';
function wrap(s){return {prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return s.prepare(sql).get(...args)||null;},async all(){return {results:s.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(s.prepare(sql).run(...args).changes)}};}};}};}
function setup(){const s=new DatabaseSync(':memory:');for(const name of ['0001_schema.sql','0002_seed.sql','0003_manage_catalog.sql','0004_radar.sql','0005_discovery.sql','0006_quality.sql','0007_ai.sql','0008_release.sql','0009_jobs.sql'])s.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));return s;}
test('production model supports chat completions, disables reasoning and storage',()=>{
 assert.equal(MODEL,'@cf/google/gemma-4-26b-a4b-it');assert.equal(modelAnswer({choices:[{message:{content:'联邦公报',reasoning_content:'hidden'}}]}),'联邦公报');
 assert.equal(modelAnswer({choices:[{message:{reasoning_content:'hidden'}}]}),'');assert.equal(modelOptions([]).chat_template_kwargs.enable_thinking,false);assert.equal(modelOptions([]).store,false);
});
test('document extraction fetches only same-origin official full-text paths matching the ID',async()=>{
 const id='2026-12345',url='https://www.federalregister.gov/documents/full_text/text/2026/11/28/'+id+'.txt';
 assert.equal(fullTextUrl(url,id),url);for(const v of [url+'?x=1',url.replace('www.federalregister.gov','example.com'),url.replace(id,'2026-12346')])assert.equal(fullTextUrl(v,id),null);
 const calls=[];const fetcher=async(u,o)=>{calls.push(u);assert.equal(o.redirect,'manual');return u===url?new Response('Official document. '.repeat(100),{headers:{'content-type':'text/plain'}}):new Response(JSON.stringify({document_number:id,raw_text_url:url,abstract:'Abstract'}),{headers:{'content-type':'application/json'}});};
 const a=await fetchDocument(id,fetcher);assert.equal(a.content_kind,'document_text');assert.equal(a.truncated,0);assert.equal(calls.length,2);
 await assert.rejects(boundedFetch(url,async()=>new Response('12345'),{max:4}),/response_too_large/);
});
test('system rejects unauthorized callers before reading private data',async()=>{
 const env={ADMIN_TOKEN:token,get DB(){throw Error('must not read');},get PRIVATE_DB(){throw Error('must not read');}};
 for(const path of ['','/backup?scope=private&table=private_notes','/content?id=2026-12345'])assert.equal((await worker.fetch(new Request('https://example.test/api/admin/system'+path),env)).status,401);
});
test('backup tables are allowlisted, paginated and recoverable in a fresh SQLite table',async()=>{
 const s=new DatabaseSync(':memory:');s.exec('CREATE TABLE private_notes(id TEXT PRIMARY KEY,title TEXT,body TEXT);');const p=s.prepare('INSERT INTO private_notes VALUES (?,?,?)');for(let i=1;i<=55;i++)p.run('n'+i,'Title '+i,'Private test content');
 const db=wrap(s);const a=await backupPage(db,'private','private_notes',0),b=await backupPage(db,'private','private_notes',a.next);assert.equal(a.rows.length,50);assert.equal(b.rows.length,5);assert.equal(b.next,null);
 await assert.rejects(backupPage(db,'public','private_notes',0),/invalid_backup/);await assert.rejects(backupPage(db,'private','private_notes; DROP TABLE private_notes',0),/invalid_backup/);
 const restore=new DatabaseSync(':memory:');restore.exec('CREATE TABLE private_notes(id TEXT PRIMARY KEY,title TEXT,body TEXT);');const insert=restore.prepare('INSERT INTO private_notes VALUES (?,?,?)');for(const r of [...a.rows,...b.rows])insert.run(r.id,r.title,r.body);assert.equal(restore.prepare('SELECT count(*) n FROM private_notes').get().n,55);assert.ok(!backupTables('public').includes('private_notes'));restore.close();s.close();
});
test('migration preserves existing records and extends reviewed monitoring sources',()=>{
 const s=setup();assert.equal(s.prepare('SELECT count(*) n FROM records').get().n,7);assert.equal(s.prepare('SELECT count(*) n FROM radar_sources').get().n,8);s.close();
});
test('logged jobs release leases and automatic AI reports require opt-in and dedupe',async()=>{
 const s=setup(),db=wrap(s);const env={DB:db,AI:{async run(){return {choices:[{message:{content:'中文摘要'}}]};}}};
 const a=await runLogged(env,'radar',async()=>[]);assert.equal(a.outcome,'ok');
 await assert.rejects(runLogged(env,'quality',async()=>{throw Error('test');}));assert.equal(s.prepare("SELECT outcome FROM system_jobs WHERE job='quality'").get().outcome,'error');
 s.exec("INSERT INTO discovery_documents(id,title,url,kind) VALUES ('2026-12345','Public policy','https://www.federalregister.gov/documents/2026/11/28/2026-12345/test','Rule')");
 assert.equal((await autoReport(env,()=>false,'2026-11-29')).outcome,'disabled');s.exec('UPDATE automation_settings SET auto_ai=1');
 assert.equal((await autoReport(env,()=>false,'2026-11-29')).outcome,'ok');assert.equal((await autoReport(env,()=>false,'2026-11-29')).outcome,'already_run');
 assert.equal(s.prepare("SELECT attempts FROM ai_usage WHERE day='2026-11-29'").get().attempts,1);s.close();
});
test('web search is bounded, strips tracking and uses fixed provider endpoint',async()=>{
 const s=setup(),env={DB:wrap(s),BRAVE_SEARCH_API_KEY:'test-placeholder-key'};
 const fetcher=async(u,o)=>{assert.equal(new URL(u).origin,'https://api.search.brave.com');assert.equal(new URL(u).searchParams.get('q'),'bank bonus');assert.equal(o.redirect,'manual');return new Response(JSON.stringify({web:{results:[{title:'Offer',url:'https://example.com/offer?tracking=1#top'},{title:'unsafe',url:'https://127.0.0.1/'}]}}),{headers:{'content-type':'application/json'}});};
 for(let i=0;i<10;i++){const r=await webSearch(env,'bank bonus',fetcher);assert.equal(r.length,1);assert.equal(r[0].url,'https://example.com/offer');}await assert.rejects(webSearch(env,'bank bonus',fetcher),/daily_limit/);s.close();
});
