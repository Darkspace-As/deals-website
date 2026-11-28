import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {checkable,probeLink,effectiveStatus,canonicalUrl,qualityApi} from '../src/quality.js';
test('link checks are restricted to exact known URLs and never follow redirects',async()=>{
 const url='https://www.visible.com/plans';assert.equal(checkable(url),true);assert.equal(checkable(url+'?x=1'),false);
 let called=false;assert.equal((await probeLink('https://127.0.0.1/',async()=>{called=true;})).status,'unsupported');assert.equal(called,false);
 assert.equal((await probeLink(url,async(u,opts)=>{assert.equal(opts.redirect,'manual');assert.equal(opts.method,'HEAD');return new Response(null,{status:302});})).status,'redirect');
 assert.equal((await probeLink(url,async()=>new Response(null,{status:404}))).status,'missing');
 assert.equal((await probeLink(url,async()=>new Response(null,{status:403}))).status,'restricted');
});
test('expiry is separate from verification and canonical URLs reject credentials',()=>{
 assert.equal(effectiveStatus({review_status:'verified',expires_at:'2026-10-01'},'2026-11-28'),'expired');
 assert.equal(effectiveStatus({review_status:'unverified'},'2026-11-28'),'unverified');
 assert.equal(canonicalUrl('https://example.com/x/?a=1#b'),'https://example.com/x');
 assert.equal(canonicalUrl('https://user@example.com/x'),null);
});
test('quality API denies unauthorized calls',async()=>{
 const r=await qualityApi(new Request('https://example.test/api/admin/quality'),{DB:{}},{authorized:async()=>false,error:(s,c)=>({s,c})});assert.equal(r.s,403);
});
test('SQLite migration snapshots baseline and changes without duplicate no-op snapshots',()=>{
 const db=new DatabaseSync(':memory:');
 for(const name of ['0001_schema.sql','0002_seed.sql','0003_manage_catalog.sql','0004_radar.sql','0005_discovery.sql','0006_quality.sql'])db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 assert.equal(db.prepare('SELECT count(*) n FROM record_versions').get().n,7);
 db.exec("UPDATE records SET amount='new amount',review_status='needs_review' WHERE id='lifeline-communication'");
 const rows=db.prepare("SELECT snapshot FROM record_versions WHERE record_id='lifeline-communication' ORDER BY id").all();
 assert.equal(rows.length,2);assert.notEqual(JSON.parse(rows[0].snapshot).amount,JSON.parse(rows[1].snapshot).amount);
 db.exec("UPDATE records SET amount=amount WHERE id='lifeline-communication'");
 assert.equal(db.prepare('SELECT count(*) n FROM record_versions').get().n,8);
 db.close();
});

import worker from '../src/index.js';
test('admin promotion atomically preserves provenance and prevents duplicate source publication',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 for(const name of ['0001_schema.sql','0002_seed.sql','0003_manage_catalog.sql','0004_radar.sql','0005_discovery.sql','0006_quality.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 sqlite.exec("INSERT INTO discovery_documents(id,title,url,kind) VALUES ('2026-12345','Public policy','https://www.federalregister.gov/documents/test-policy','Rule'),('2026-12346','Duplicate title','https://www.federalregister.gov/documents/test-policy/','Rule')");
 const db={prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};},async batch(stmts){sqlite.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());sqlite.exec('COMMIT');return r;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 const token='abcdefghijklmnopqrstuvwxyz0123456789',env={DB:db,ADMIN_TOKEN:token};
 const record={title:'Public policy',provider:'Federal Register',category_id:'bank',summary:'Public information',amount:'Not applicable',details:'See original document',tags:[],verified_at:'2026-11-28'};
 const request=key=>new Request('https://example.test/api/admin/quality/promote',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({candidate_key:'discovery:'+key,confirm_reviewed:true,record})});
 const first=await worker.fetch(request('2026-12345'),env);assert.equal(first.status,201);
 assert.equal((await worker.fetch(request('2026-12346'),env)).status,409);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM records').get().n,8);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM quality_promotions').get().n,1);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM record_versions').get().n,8);
 sqlite.close();
});
