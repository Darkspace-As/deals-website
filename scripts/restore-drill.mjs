// Local synthetic data only. Never import into an existing database.
import {DatabaseSync} from 'node:sqlite';
import {cpSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {backupTables} from '../src/system.js';

const dir=mkdtempSync(join(tmpdir(),'radar-drill-'));
// First reconstruct main's deployed schema with data. Only the temporary
// fixture gets the newer migrations, never edit the repository's history.
function baseline(folder,last){
 cpSync(folder,join(dir,folder),{recursive:true,filter:file=>
  file===folder||!file.endsWith('.sql')||Number(file.split(/[\\/]/).pop().slice(0,4))<=last});
}
function local(...args){
 execFileSync(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),'d1',...args,'--local','-c','wrangler.sandbox.toml'],
  {cwd:dir,env:{...process.env,WRANGLER_SEND_METRICS:'false'},timeout:120000,stdio:['ignore','pipe','inherit']});
}
function snapshot(db){
 assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all();
 const counts=Object.fromEntries(tables.map(({name})=>[name,db.prepare('SELECT count(*) n FROM "'+name+'"').get().n]));
 const migrations=db.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map(r=>r.name);
 const schema=db.prepare("SELECT type,name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all();
 const hashes=Object.fromEntries(tables.map(({name})=>{
  const rows=db.prepare('SELECT * FROM "'+name+'"').all().map(r=>JSON.stringify(r)).sort();
  return [name,createHash('sha256').update(JSON.stringify(rows)).digest('hex')];
 }));
 return {counts,migrations,schema,hashes};
}
const restored={};
try{
 cpSync('wrangler.sandbox.toml',join(dir,'wrangler.sandbox.toml'));
 baseline('migrations',8);
 baseline('private-migrations',2);
 for(const [binding,scope,seed] of [
  ['DB','public',"UPDATE records SET title='Synthetic record' WHERE id='lifeline-communication'; INSERT INTO radar_items(id,title,url,source_id,fingerprint) VALUES('sample','Synthetic','https://example.test/','fed-banking','abc')"],
  ['PRIVATE_DB','private',"INSERT INTO private_bookmarks(id,kind,ref_id,folder_id,title,url) VALUES('sample','record','lifeline-communication','inbox','Synthetic record','https://example.test/'); INSERT INTO private_notes(id,title,body) VALUES('n','Sample','Synthetic fixture')"]
 ]){
  local('migrations','apply',binding,'-y');
  const legacy=scope==='public'
   ? `INSERT INTO system_jobs(job,last_started,outcome,executions) VALUES ('radar','2026-11-15 01:00:00','running',107);
      INSERT INTO discovery_runs(keyword_id,outcome,created_at) VALUES ('bank','ok','2026-11-15 03:00:00'),('bank','http_503','2026-11-15 04:00:00')`
   : `INSERT INTO notification_deliveries(event_key,channel,status) VALUES ('push:2026-11-15','telegram','accepted');
      INSERT INTO notifications(event_key,kind,title,body) VALUES ('radar:sample','new','Existing','Fixture')`;
  local('execute',binding,'--command',seed+';'+legacy);
  const folder=scope==='public'?'migrations':'private-migrations';
  cpSync(folder,join(dir,folder),{recursive:true});
  local('migrations','apply',binding,'-y');
  const file=join(dir,scope+'.sql');
  local('export',binding,'--output',file);
  const sql=readFileSync(file);
  assert.ok(sql.includes('CREATE TABLE'));
  let original;
  for(const f of readdirSync(dir,{recursive:true}).filter(x=>/[a-f0-9]{64}\.sqlite$/.test(x))){
   const db=new DatabaseSync(resolve(dir,f),{readOnly:true});
   if(db.prepare("SELECT 1 FROM sqlite_schema WHERE name=?").get(scope==='public'?'records':'private_notes'))original=snapshot(db);
   db.close();
  }
  assert.ok(original);
  const target=restored[scope]=new DatabaseSync(':memory:');
  target.exec('PRAGMA foreign_keys=OFF;');
  target.exec(sql.toString('utf8'));
  target.exec('PRAGMA foreign_keys=ON;');
  assert.deepEqual(snapshot(target),original);
  assert.deepEqual(original.migrations,readdirSync(scope==='public'?'migrations':'private-migrations').filter(n=>n.endsWith('.sql')).sort());
  assert.deepEqual(Object.keys(original.counts).sort(),[...backupTables(scope)].sort());
  console.log(scope,JSON.stringify({sha256:createHash('sha256').update(sql).digest('hex'),migrations:original.migrations.length,counts:original.counts}));
 }
 const pub=restored.public,priv=restored.private;
 // Exercise backfills and triggers after the restore, including the old
 // in-flight lease and the immutable prior delivery.
 assert.equal(pub.prepare("SELECT last_success FROM discovery_keywords WHERE id='bank'").get().last_success,'2026-11-15 03:00:00');
 assert.equal(pub.prepare("SELECT count(*) n FROM radar_sources WHERE id IN ('irs-itin','visible-esim','chase-checking') AND enabled=0").get().n,3);
 pub.exec("UPDATE system_jobs SET executions=executions+1,last_started=CURRENT_TIMESTAMP,lease='fixture' WHERE job='radar'; UPDATE system_jobs SET last_finished=CURRENT_TIMESTAMP, outcome='ok', lease=NULL WHERE job='radar'");
 assert.deepEqual(pub.prepare('SELECT execution,outcome FROM system_runs ORDER BY execution').all().map(r=>[r.execution,r.outcome]),[[107,'timeout'],[108,'ok']]);
 assert.equal(priv.prepare("SELECT count(*) n FROM notification_deliveries d JOIN delivery_attempts a ON d.id=a.delivery_id WHERE d.attempts=1 AND a.status='accepted'").get().n,1);
 assert.equal(priv.prepare("INSERT OR IGNORE INTO notifications(event_key,kind,title,body) VALUES ('radar:sample','new','Replay','Fixture')").run().changes,0);
 const r=priv.prepare("SELECT b.ref_id FROM private_bookmarks b JOIN private_folders f ON b.folder_id=f.id WHERE b.id='sample'").get();
 assert.equal(pub.prepare('SELECT r.title FROM records r JOIN categories c ON c.id=r.category_id WHERE r.id=?').get(r.ref_id).title,'Synthetic record');
 assert.equal(pub.prepare('SELECT count(*) n FROM record_versions WHERE record_id=?').get(r.ref_id).n,2);
 assert.equal(pub.prepare('SELECT count(*) n FROM radar_items i JOIN radar_sources s ON s.id=i.source_id').get().n,1);
 assert.equal(priv.prepare('SELECT count(*) n FROM private_notes').get().n,1);
 assert.throws(()=>pub.prepare('SELECT * FROM private_notes'));
 assert.throws(()=>priv.prepare('SELECT * FROM records'));
 console.log('Isolated restores and application queries passed');
}finally{
 for(const db of Object.values(restored))db.close();
 rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
