import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import lab from '../scripts/staging-worker.mjs';
import {schema} from '../scripts/lab-checklist.mjs';
import {fields,empty,merge,changes,identify,upgrade,level,counts} from '../scripts/lab-assets/checklist-model.js';

const origin='https://radar-lab-123456789abc.example.workers.dev';
const env={LAB_HOST:new URL(origin).host,LAB_ADMIN:'a'.repeat(43),LAB_ACCESS:'b'.repeat(43),LAB_UNTIL:'device-acceptance'};
const cookie='__Host-radar-lab='+env.LAB_ACCESS;
const headers={'x-checklist-version':'2',cookie,origin,authorization:'Bearer '+env.LAB_ADMIN,'content-type':'application/json'};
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
  assert.equal((await call(null,JSON.stringify({device:"iPhone",revision:0,data}))).status,400);
 }
 assert.equal((await call(null)).status,503);
});
test('private-only atomic save, stale write, schema re-run and export at cap',async()=>{
 const db=database(),data=empty();
 assert.deepEqual((await (await call(db)).json()).data,data);
 data.checks[0]='pass';data.reports.push(report("中文 ' <b>"));
 const a=await call(db,JSON.stringify({device:"iPhone",revision:0,data}));
 assert.equal((await a.json()).revision,1);
 for(const s of schema)db.sql.exec(s);
 const b=await call(db,JSON.stringify({device:"iPhone",revision:0,data:empty()}));
 assert.equal(b.status,409);assert.deepEqual((await b.json()).data,data);
 db.sql.exec('UPDATE lab_checklist SET revision=1200');
 assert.equal((await call(db,JSON.stringify({device:"iPhone",revision:1200,data}))).status,429);
 assert.deepEqual((await (await call(db)).json()).data,data);
 db.sql.close();
});
test('three-way merge preserves both columns, independent edits, removals and competing feedback',()=>{
 const base=empty();base.reports.push(report('原'),report('待删除'),report('其他'));
 const local=structuredClone(base),remote=structuredClone(base);
 local.checks[0]='pass';remote.checks[3]='na';
 local.reports[0].values['设备型号']='iPhone';remote.reports[0].values['出现时间']='今天';
 local.reports.splice(1,1);
 remote.reports.push(report('另一台'));local.reports.push(report('本台'));
 const pending=changes(base,local);
 assert.equal(pending.base.reports.length,2);
 const {data,conflict}=merge(pending.base,pending.local,remote);
 assert.equal(conflict,false);assert.equal(data.checks[0],'pass');assert.equal(data.checks[3],'na');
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

test('desktop iPad detection, unknown desktop, OS fallback and capacity thresholds',()=>{
 assert.equal(identify('Mozilla Mac Safari','MacIntel',5).device,'iPad');
 assert.equal(identify('Mozilla Mac Safari','MacIntel',0).device,'');
 assert.equal(identify('iPhone CPU iPhone OS 18_1 Safari','iPhone',5).os,'iOS 18.1');
 assert.equal(identify('iPad CriOS Safari','iPad',5).browser,'Chrome');
 assert.deepEqual([959,960,1140,1200].map(n=>level(n,1200)),['正常','用量偏高','即将耗尽','已达上限']);
});
test('v1 boolean pairs and original reports migrate on read only, legacy writes blocked',async()=>{
 const db=database(),old=report('原记录');
 for(const field of ['验收设备','关联项目','浏览器'])delete old.values[field];
 const v1={checks:Array(12).fill(false),reports:[old]};
 for(const n of [0,6,9,11])v1.checks[n]=true;
 const raw=JSON.stringify(v1);
 db.sql.prepare('UPDATE lab_checklist SET revision=12,payload=?').run(raw);
 const {data,revision}=await (await call(db)).json();
 assert.equal(revision,12);
 assert.deepEqual(data.checks.flatMap((v,i)=>v==='pass'?[i]:[]),[0,7,8,11,13]);
 assert.equal(data.reports[0].id,old.id);assert.equal(data.reports[0].values['问题标题'],'原记录');
 assert.equal(db.sql.prepare('SELECT payload FROM lab_checklist').get().payload,raw);
 assert.equal((await call(db,raw,{'x-checklist-version':'1'})).status,426);
 assert.deepEqual(counts(upgrade(v1),0),{todo:6,pass:2,fail:0,na:0});
 db.sql.close();
});
test('a changed result revokes both confirmations; snapshots are bounded and restore refuses a stale revision',async()=>{
 const db=database(),data=empty();
 const put=(revision,patch,device='iPhone')=>call(db,JSON.stringify({revision,device,...patch}));
 data.checks[0]='fail';data.reports.push(report('列表异常'));
 const first=await (await put(0,{data})).json();
 assert.equal(first.revision,1);
 assert.equal((await put(1,{confirm:true})).status,200);
 const both=await (await put(2,{confirm:true},'iPad')).json();
 assert.ok(both.devices.every(d=>d.confirmed));
 assert.equal((await (await put(3,{confirm:true})).json()).revision,3);
 data.reports=[];data.checks[0]='pass';
 const next=await (await put(3,{data})).json();
 assert.ok(next.devices.every(d=>!d.confirmed));
 assert.equal((await put(3,{restore:0})).status,409);
 const restored=await (await put(4,{restore:3})).json();
 assert.deepEqual(restored.data,first.data);
 assert.equal((await put(5,{restore:999})).status,400);
 const latest=await (await put(5,{data})).json();
 assert.equal(latest.history.length,3);
 assert.equal((await put(6,{restore:0})).status,400);
 assert.equal((await put(6,{data},'bogus')).status,400);
 assert.equal((await put(6,{data:{...data,checks:Array(16).fill('unknown')}})).status,400);
 db.sql.close();
});
test('concurrent multi-state conflict is explicit',()=>{
 const a=empty(),b=empty(),c=empty();
 b.checks[1]='na';c.checks[1]='fail';
 assert.deepEqual(merge(a,b,c).collisions,[{index:1,local:'na',remote:'fail'}]);
});

test('advisory business usage does not change authorization, save limit or touch public DB',async()=>{
 const db=database(),h={cookie:cookie+'; __Host-lab-usage=1150'};
 const res=await call(db,null,h);
 assert.equal(res.headers.get('x-lab-last-used'),'1150');
 assert.equal((await res.json()).revision,0);
 assert.equal((await call(db,null,{cookie:'__Host-lab-usage=12'})).status,403);
 assert.equal((await call(db,null,{cookie:cookie+'; __Host-lab-usage=3000'})).headers.get('x-lab-last-used'),null);
 db.sql.close();
});
test('exports distinguish unsent changes, include both device results and escape report HTML',async()=>{
 const {reportModel,html,plain,download}=await import('../scripts/lab-assets/checklist-export.js');
 const data=empty(),issue=report('<script>alert(1)</script>');
 Object.assign(issue.values,{'验收设备':'iPad','关联项目':'输入与翻页','影响':'无法继续'});
 data.reports.push(issue);
 data.checks[5]='fail';data.checks[2]='na';
 const meta={revision:10,devices:[{confirmed:true},null],admin:'never-export'};
 const draft=reportModel(data,meta,false);
 assert.match(plain(draft),/本页副本/);
 const partial=reportModel(data,meta,true);
 assert.match(plain(partial),/尚未双端确认/);
 assert.equal(partial.summary[1].fail,1);assert.equal(partial.summary[0].na,1);
 assert.equal(partial.impact['无法继续'],1);
 assert.ok(!html(partial).includes('<script>'));
 meta.devices[1]={confirmed:true};
 const full=reportModel(data,meta,true);
 assert.match(full.label,/版本 10 · 双端已确认/);
 assert.equal(JSON.parse(await download(full,'JSON').text()).issues[0]['关联项目'],'输入与翻页');
 for(const format of ['TXT','JSON','HTML'])assert.ok(!(await download(full,format).text()).includes('never-export'));
});
test('legacy pending delta keeps per-device edits when a second device has already upgraded',()=>{
 const old={checks:Array(12).fill(false),reports:[]};
 const local=structuredClone(old);local.checks[7]=true;
 const remote=empty();remote.checks[8]='na';
 const merged=merge(upgrade(old),upgrade(local),remote).data;
 assert.equal(merged.checks[9],'pass');assert.equal(merged.checks[8],'na');
});
