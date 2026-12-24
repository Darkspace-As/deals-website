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
 const env={LAB_HOST:host,LAB_ADMIN:'a'.repeat(43),LAB_ACCESS:'b'.repeat(43),LAB_UNTIL:'device-acceptance',
  DB:{prepare(sql){assert.match(sql,/used<1200 RETURNING used/);return {first:async()=>null};}}};
 for(const p of ['/api/records','/__lab/tick/7']){
  const req=new Request('https://'+host+p,{method:'POST',headers:{cookie:'__Host-radar-lab='+env.LAB_ACCESS,Authorization:'Bearer '+env.LAB_ADMIN}});
  const res=await lab.fetch(req,env);
  assert.equal(res.status,429);assert.equal(res.headers.get('cache-control'),'no-store');
  assert.match(res.headers.get('set-cookie'),/^__Host-lab-usage=1200; Secure; HttpOnly; SameSite=Strict/);
 }
});

test('explicit device acceptance keeps the gate and the eight-hour session, invalid expiry closes it',async()=>{
 const env={LAB_HOST:host,LAB_ADMIN:'a'.repeat(43),LAB_ACCESS:'b'.repeat(43),LAB_UNTIL:'device-acceptance'};
 const origin='https://'+host;
 const access=code=>{
  const body='code='+code;
  return lab.fetch(new Request(origin+'/__lab/access',{method:'POST',body,headers:{origin,
   'content-length':String(body.length),'content-type':'application/x-www-form-urlencoded'}}),env);
 };
 const valid=await access(env.LAB_ACCESS);
 assert.equal(valid.status,303);
 assert.match(valid.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=28800/);
 assert.equal((await access('wrong')).status,403);
 assert.equal((await lab.fetch(new Request(origin+'/api/records'),env)).status,403);
 for(const value of [undefined,'','Infinity','device-acceptance ','unknown','0',String(Date.now()-1)]){
  env.LAB_UNTIL=value;
  assert.equal((await access(env.LAB_ACCESS)).status,403);
 }
 env.LAB_UNTIL=String(Date.now()+60000);
 assert.equal((await access(env.LAB_ACCESS)).status,303);
});

test('checklist assets require the lab session, deep links use only a fixed return path',async()=>{
 const origin='https://'+host;
 const env={LAB_HOST:host,LAB_ADMIN:'a'.repeat(43),LAB_ACCESS:'b'.repeat(43),LAB_UNTIL:'device-acceptance',
  ASSETS:{fetch:async request=>{
   const html=!request.url.endsWith('.js');
   return new Response(html?'<div class="hero-actions">': '/* script */',
    {headers:{'content-type':html?'text/html':'text/javascript'}});
  }}};
 const get=(path,headers)=>lab.fetch(new Request(origin+path,{headers}),env);
 const cookie='__Host-radar-lab='+env.LAB_ACCESS;
 for(const path of ['/checklist','/checklist.js','/checklist.css']){
  assert.equal((await get(path)).status,403);
  const res=await get(path,{cookie});
  assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
 }
 assert.match(await (await get('/',{cookie})).text(),/实机验收与反馈/);
 assert.match(await (await get('/checklist',{accept:'text/html'})).text(),/access[?]next=checklist/);
 const submit=async next=>{
  const body='code='+env.LAB_ACCESS;
  return lab.fetch(new Request(origin+'/__lab/access?next='+next,{method:'POST',body,
   headers:{origin,'content-type':'application/x-www-form-urlencoded','content-length':String(body.length)}}),env);
 };
 assert.equal((await submit('checklist')).headers.get('location'),'/checklist');
 assert.equal((await submit('https://foreign.invalid')).headers.get('location'),'/');
 env.LAB_UNTIL='0';
 assert.equal((await get('/checklist',{cookie})).status,403);
});
