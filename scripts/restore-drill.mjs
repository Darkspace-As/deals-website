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
for(const path of ['wrangler.sandbox.toml','migrations','private-migrations'])cpSync(path,join(dir,path),{recursive:true});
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
 return {counts,migrations,schema};
}
const restored={};
try{
 for(const [binding,scope,seed] of [
  ['DB','public',"UPDATE records SET title='Synthetic record' WHERE id='lifeline-communication'; INSERT INTO radar_items(id,title,url,source_id,fingerprint) VALUES('sample','Synthetic','https://example.test/','fed-banking','abc')"],
  ['PRIVATE_DB','private',"INSERT INTO private_bookmarks(id,kind,ref_id,folder_id,title,url) VALUES('sample','record','lifeline-communication','inbox','Synthetic record','https://example.test/'); INSERT INTO private_notes(id,title,body) VALUES('n','Sample','Synthetic fixture')"]
 ]){
  local('migrations','apply',binding,'-y');
  local('execute',binding,'--command',seed);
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
