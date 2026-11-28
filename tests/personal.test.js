import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../src/index.js';
import {personalApi,makeMarkdown} from '../src/personal.js';
const token='abcdefghijklmnopqrstuvwxyz0123456789',base='https://example.test';
function wrap(sqlite){return {prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};},async batch(stmts){sqlite.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());sqlite.exec('COMMIT');return r;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};}
test('private API denies access before touching databases',async()=>{
 let touched=false;const env={ADMIN_TOKEN:token,get DB(){touched=true;throw Error();},get PRIVATE_DB(){touched=true;throw Error();}};
 for(const path of ['','/catalog','/export','/notes/a']){
  const r=await worker.fetch(new Request(base+'/api/admin/personal'+path),env);assert.equal(r.status,401);assert.equal(r.headers.get('cache-control'),'no-store');
 }
 assert.equal(touched,false);
});
test('markdown export escapes active HTML and markdown image syntax',()=>{
 const md=makeMarkdown({folders:[],bookmarks:[],notes:[{title:'x',body:'<script>alert(1)</script> ![x](https://example.com/a)'}]});
 assert.ok(md.includes('&lt;script&gt;'));assert.ok(!md.includes('<script>'));assert.ok(md.includes('\\!\\[x\\]'));
});
test('real private database CRUD, separation, deletion, export and public API isolation',async()=>{
 const pub=new DatabaseSync(':memory:'),priv=new DatabaseSync(':memory:');
 for(const name of ['0001_schema.sql','0002_seed.sql','0003_manage_catalog.sql','0004_radar.sql','0005_discovery.sql','0006_quality.sql'])pub.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 priv.exec(readFileSync(new URL('../private-migrations/0001_personal.sql',import.meta.url),'utf8'));
 const env={DB:wrap(pub),PRIVATE_DB:wrap(priv),ADMIN_TOKEN:token};
 const req=(path,method='GET',body)=>worker.fetch(new Request(base+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),env);
 const p='/api/admin/personal';
 assert.equal((await req(p+'/folders','POST',{name:'Research'})).status,201);
 const folder=priv.prepare("SELECT id FROM private_folders WHERE name='Research'").get().id;
 const b={kind:'record',ref_id:'lifeline-communication',folder_id:folder};
 assert.equal((await req(p+'/bookmarks','POST',b)).status,201);assert.equal((await req(p+'/bookmarks','POST',b)).status,409);
 const id=priv.prepare('SELECT id FROM private_bookmarks').get().id;
 assert.equal((await req(p+'/bookmarks/'+id,'PUT',{folder_id:folder,note:'private example',tracking:'research'})).status,200);
 assert.equal((await req(p+'/notes','POST',{title:'private title',body:'private example'})).status,201);
 assert.equal((await req(p+'/searches','POST',{term:'public research'})).status,201);
 assert.equal((await req(p+'/folders/'+folder,'DELETE')).status,200);
 assert.equal(priv.prepare('SELECT folder_id FROM private_bookmarks').get().folder_id,'inbox');
 const all=await (await req(p)).json();assert.equal(all.notes.length,1);assert.equal(all.searches.length,1);
 const exp=await req(p+'/export');assert.equal(exp.headers.get('cache-control'),'no-store');assert.match(await exp.text(),/private example/);
 assert.equal((await req(p+'/searches','DELETE')).status,200);
 assert.equal(priv.prepare('SELECT count(*) n FROM private_searches').get().n,0);
 assert.equal(pub.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'private_%'").get().n,0);
 const publicResponse=await worker.fetch(new Request(base+'/api/records'),env);assert.equal(publicResponse.status,200);assert.ok(!(await publicResponse.text()).includes('private example'));
 pub.close();priv.close();
});
