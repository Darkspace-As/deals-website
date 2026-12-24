import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import lab from '../scripts/staging-worker.mjs';
import {schema} from '../scripts/lab-checklist.mjs';
import {fields,empty,merge,changes} from '../scripts/lab-assets/checklist-model.js';

const origin='https://radar-lab-123456789abc.example.workers.dev';
const env={LAB_HOST:new URL(origin).host,LAB_ADMIN:'a'.repeat(43),LAB_ACCESS:'b'.repeat(43),LAB_UNTIL:'device-acceptance'};
const cookie='__Host-radar-lab='+env.LAB_ACCESS;
const headers={cookie,origin,authorization:'Bearer '+env.LAB_ADMIN,'content-type':'application/json'};
const call=(db,body,h={},method=body?'PUT':'GET')=>lab.fetch(new Request(origin+'/__lab/checklist',{
 method,body,headers:{...headers,'content-length':String(Buffer.byteLength(body||'')),...h}
}),{...env,PRIVATE_DB:db});
function database(){
 const sql=new DatabaseSync(':memory:');
 for(const s of schema)sql.exec(s);
 return {sql,prepare(q){
  const stmt=sql.prepare(q);
  return {first:()=>stmt.get(),bind:(...args)=>({first:()=>stmt.get(...args)})};
 }};
}
const report=(title,id=crypto.randomUUID())=>({id,values:Object.fromEntries(fields.map(([k])=>[k,k==='问题标题'?title:'']))});
test('checklist denies missing gate, wrong administrator, foreign origin and malformed data before DB',async()=>{
 for(const [h,status] of [[{cookie:''},403],[{authorization:''},401],[{authorization:'Bearer wrong'},401],
  [{origin:'https://example.com'},403],[{origin:''},403],[{'content-type':'text/plain'},415],[{'content-length':'65537'},413]]){
  const res=await call(null,'{}',h);
  assert.equal(res.status,status);assert.equal(res.headers.get('cache-control'),'no-store');
 }
 assert.equal((await call(null,null,{authorization:''})).status,401);
 for(const data of [{...empty(),checks:[true]},{...empty(),checks:Array(12).fill(1)},
  {...empty(),reports:[report('a'.repeat(121))]},{...empty(),reports:Array(2).fill(report('a'))},
  {...empty(),reports:[report('test','invalid')]},{...empty(),token:'x'}]){
  assert.equal((await call(null,JSON.stringify({revision:0,data}))).status,400);
 }
 assert.equal((await call(null)).status,503);
});
test('private-only atomic save, stale write, schema re-run and export at cap',async()=>{
 const db=database(),data=empty();
 assert.deepEqual(await (await call(db)).json(),{revision:0,data});
 data.checks[0]=true;data.reports.push(report("中文 ' <b>"));
 const a=await call(db,JSON.stringify({revision:0,data}));
 assert.deepEqual(await a.json(),{revision:1});
 for(const s of schema)db.sql.exec(s);
 const b=await call(db,JSON.stringify({revision:0,data:empty()}));
 assert.equal(b.status,409);assert.deepEqual(await b.json(),{revision:1,data});
 db.sql.exec('UPDATE lab_checklist SET revision=1200');
 assert.equal((await call(db,JSON.stringify({revision:1200,data}))).status,429);
 assert.deepEqual(await (await call(db)).json(),{revision:1200,data});
 db.sql.close();
});
test('three-way merge preserves both columns, independent edits, removals and competing feedback',()=>{
 const base=empty();base.reports.push(report('原'),report('待删除'),report('其他'));
 const local=structuredClone(base),remote=structuredClone(base);
 local.checks[0]=true;remote.checks[3]=true;
 local.reports[0].values['设备型号']='iPhone';remote.reports[0].values['出现时间']='今天';
 local.reports.splice(1,1);
 remote.reports.push(report('另一台'));local.reports.push(report('本台'));
 const pending=changes(base,local);
 assert.equal(pending.base.reports.length,2);
 const {data,conflict}=merge(pending.base,pending.local,remote);
 assert.equal(conflict,false);assert.ok(data.checks[0]&&data.checks[3]);
 assert.equal(data.reports.length,4);
 assert.equal(data.reports[0].values['设备型号'],'iPhone');
 assert.equal(data.reports[0].values['出现时间'],'今天');
 assert.deepEqual(merge(base,local,data).data,data);
 remote.reports[0].values['设备型号']='iPad';
 remote.reports[1].values['问题标题']='保留';
 const both=merge(base,local,remote);
 assert.ok(both.conflict);
 assert.equal(both.data.reports.length,6);
 assert.equal(new Set(both.data.reports.map(r=>r.id)).size,6);
 for(const v of ['iPhone','iPad'])assert.ok(both.data.reports.some(r=>r.values['设备型号']===v));
});
