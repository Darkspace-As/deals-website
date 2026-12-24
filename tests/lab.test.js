import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {labConfig,validateLab} from '../scripts/lab.mjs';
import lab from '../scripts/staging-worker.mjs';
const name='radar-lab-abcd1234abcd';
const host=name+'.example.workers.dev';
const dbs=['DB','PRIVATE_DB'].map((binding,i)=>({binding,database_name:name+(i?'-private':'-public'),
 database_id:randomUUID(),migrations_dir:i?'private-migrations':'migrations'}));
test('staging configuration rejects production IDs, shared databases and wrong targets',()=>{
 for(const id of [...readFileSync('wrangler.toml','utf8').matchAll(/database_id = "([^"]+)"/g)].map(m=>m[1])){
  for(const i of [0,1])assert.throws(()=>validateLab(name,dbs.map((d,j)=>j===i?{...d,database_id:id}:d)));
 }
 assert.throws(()=>validateLab(name,[dbs[0],{...dbs[1],database_id:dbs[0].database_id}]));
 assert.throws(()=>validateLab(name,[...dbs].reverse()));
 assert.throws(()=>validateLab('production',dbs));
 assert.throws(()=>labConfig(name,'other.example.workers.dev',dbs,0));
 const c=labConfig(name,host,dbs,Date.now()+1000);
 assert.equal(c.assets.run_worker_first,true);assert.equal(c.preview_urls,false);
 assert.deepEqual(c.triggers.crons,[]);assert.equal(c.ai,undefined);
 assert.equal(lab.scheduled,undefined);
});
test('expired, unauthenticated and cross-origin lab requests never touch either D1',async()=>{
 const env={LAB_HOST:host,LAB_ADMIN:'a'.repeat(43),LAB_ACCESS:'b'.repeat(43),LAB_UNTIL:String(Date.now()+60000)};
 const req=(p,init)=>lab.fetch(new Request('https://'+host+p,init),env);
 const cookie='__Host-radar-lab='+env.LAB_ACCESS;
 const call={method:'POST',headers:{cookie,Authorization:'Bearer '+env.LAB_ADMIN,Origin:'https://example.org'}};
 for(const p of ['/api/records','/api/admin/system','/__lab/tick/17','/app.js']){
  assert.equal((await req(p)).status,403);
  assert.equal((await req(p,call)).status,403);
 }
 assert.equal((await req('/__lab/tick/17',{method:'POST',headers:{cookie}})).status,403);
 env.LAB_UNTIL='0';
 assert.equal((await req('/api/records',{headers:{cookie}})).status,403);
});
test('exhausted lab budget blocks business calls including scheduled replays',async()=>{
 const env={LAB_HOST:host,LAB_ADMIN:'a'.repeat(43),LAB_ACCESS:'b'.repeat(43),LAB_UNTIL:String(Date.now()+60000),
  DB:{prepare(sql){assert.match(sql,/used<1200 RETURNING used/);return {first:async()=>null};}}};
 for(const p of ['/api/records','/__lab/tick/7']){
  const req=new Request('https://'+host+p,{method:'POST',headers:{cookie:'__Host-radar-lab='+env.LAB_ACCESS,Authorization:'Bearer '+env.LAB_ADMIN}});
  const res=await lab.fetch(req,env);
  assert.equal(res.status,429);assert.equal(res.headers.get('cache-control'),'no-store');
 }
});
