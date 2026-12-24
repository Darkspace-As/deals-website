import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ACCOUNT,WORKER,TAG,TRIGGER,CRON,change,inspect,state} from '../scripts/cloud-lifecycle.mjs';
function fixture(){
 const urls={enabled:true,previews_enabled:true},schedules=[{cron:CRON}],trigger={trigger_uuid:TRIGGER,branch_includes:['main'],branch_excludes:[],path_includes:['*'],path_excludes:[]};
 const bindings=[{name:'ADMIN_TOKEN',type:'secret_text'},{name:'DB',type:'d1',id:'e23141a6-dd24-449e-abbb-658710e96a72'},{name:'PRIVATE_DB',type:'d1',id:'d971051f-469e-4783-9f36-66f9174982b9'}];
 const calls=[];let custom=[];
 async function request(method,p,body){
  calls.push({method,p,body});assert.ok(p.startsWith('/accounts/'+ACCOUNT+'/'));
  if(p.endsWith('/subdomain')){if(method==='POST')Object.assign(urls,body);return {...urls};}
  if(p.endsWith('/schedules')){if(method==='PUT')schedules.splice(0,schedules.length,...body);return {schedules:structuredClone(schedules)};}
  if(p.endsWith('/triggers/'+TRIGGER)){assert.equal(method,'PATCH');Object.assign(trigger,body);return trigger;}
  if(p.endsWith('/'+TAG+'/triggers'))return [structuredClone(trigger)];
  if(p.endsWith('/settings'))return {bindings};
  if(p.includes('/domains?'))return custom;
  throw Error('unexpected route '+p);
 }
 return {request,calls,bindings,setDomains(v){custom=v;}};
}
test('hibernate is idempotent and restore retains automatic build exclusion',async()=>{
 const f=fixture();let r=await change('hibernate',f.request);assert.equal(r.after.enabled,false);assert.equal(r.after.previews,false);assert.deepEqual(r.after.crons,[]);assert.deepEqual(r.after.buildPaths,['*']);
 await change('hibernate',f.request);r=await change('restore',f.request);assert.equal(r.after.enabled,true);assert.deepEqual(r.after.crons,[CRON]);assert.deepEqual(r.after.buildPaths,['*']);
 assert.ok(f.calls.every(x=>x.method!=='DELETE'));
});
test('status is read-only and mutations fail closed when database or route differs',async()=>{
 const f=fixture();assert.equal(state(await inspect(f.request)).enabled,true);assert.ok(f.calls.every(x=>x.method==='GET'));
 f.bindings[1].id='wrong';await assert.rejects(change('hibernate',f.request),/D1 binding changed/);
 const g=fixture();g.setDomains([{hostname:'example.test'}]);await assert.rejects(change('hibernate',g.request),/Custom domains/);assert.ok(g.calls.every(x=>x.method==='GET'));
});
test('default config differs from active config only by the three hibernation controls',()=>{
 const active=readFileSync(new URL('../wrangler.active.toml',import.meta.url),'utf8'),sleep=readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8');
 // Supports explicitly restored local configuration as well as the committed hibernated default.
 assert.ok([active,active.replace('workers_dev = true','workers_dev = false').replace('preview_urls = true','preview_urls = false').replace('crons = ["'+CRON+'"]','crons = []')].includes(sleep));
 assert.ok(active.includes('keep_vars = true'));assert.ok(active.includes('binding = "PRIVATE_DB"'));
});

import {resumeStage,validateTarget} from '../scripts/cloud-lifecycle.mjs';
test('recovery separates public entry from Cron, keeps previews and Builds off',async()=>{
 const f=fixture();
 await assert.rejects(resumeStage('entry',f.request),/Pause automatic/);
 await change('hibernate',f.request);
 await assert.rejects(resumeStage('cron',f.request),/Verify entry/);
 const entry=await resumeStage('entry',f.request);
 assert.equal(entry.after.enabled,true);
 assert.equal(entry.after.previews,false);
 assert.deepEqual(entry.after.crons,[]);
 const cron=await resumeStage('cron',f.request);
 assert.deepEqual(cron.after.crons,[CRON]);
 assert.deepEqual(cron.after.buildPaths,['*']);
 await assert.rejects(resumeStage('entry',f.request),/Unexpected live/);
});
test('local production target mismatch blocks recovery and backup',()=>{
 const config=readFileSync('wrangler.toml','utf8');
 validateTarget(config);
 for(const value of [WORKER,'PRIVATE_DB','overseas-radar-db','e23141a6'])assert.throws(()=>validateTarget(config.replace(value,'changed')));
 assert.throws(()=>validateTarget(readFileSync('wrangler.sandbox.toml','utf8')));
});

test('production checks reject swapped migration directories and extra account settings',()=>{
 const config=readFileSync('wrangler.toml','utf8');
 assert.throws(()=>validateTarget(config.replace('migrations_dir = "private-migrations"','migrations_dir = "migrations"')));
 assert.throws(()=>validateTarget("  account_id = 'different'\n"+config));
});
