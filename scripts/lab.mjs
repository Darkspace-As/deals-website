// Provision a *new* isolated pair. No automatic reuse, paid upgrades or production lifecycle calls.
import {randomBytes,randomUUID} from 'node:crypto';
import {cpSync,mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {schema as checklistSchema} from './lab-checklist.mjs';
import {ACCOUNT,WORKER} from './cloud-lifecycle.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const bin=join(root,'node_modules/wrangler/bin/wrangler.js');
const prefix=/^radar-lab-[a-f0-9]{12}$/;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const prod=readFileSync(join(root,'wrangler.toml'),'utf8').toLowerCase();
export function validateLab(name,dbs){
 assert.ok(prefix.test(name)&&name!==WORKER);
 assert.equal(dbs.length,2);
 assert.notEqual(dbs[0].database_id,dbs[1].database_id);
 for(const [i,d] of dbs.entries()){
  assert.equal(d.binding,i?'PRIVATE_DB':'DB');
  assert.equal(d.database_name,name+(i?'-private':'-public'));
  assert.equal(d.migrations_dir,i?'private-migrations':'migrations');
  assert.ok(uuid.test(d.database_id)&&!prod.includes(d.database_id));
 }
}
export function labConfig(name,host,dbs,until){
 validateLab(name,dbs);
 assert.ok(host==='127.0.0.1:8793'||(host.startsWith(name+'.')&&/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(host)));
 return {name,main:'scripts/staging-worker.mjs',compatibility_date:'2026-11-28',
  workers_dev:host!=='127.0.0.1:8793',preview_urls:false,
  assets:{directory:'./public',binding:'ASSETS',run_worker_first:true},
  d1_databases:dbs,triggers:{crons:[]},observability:{enabled:false},
  vars:{LAB_HOST:host,LAB_UNTIL:String(until),DISCOVERY_PAGE_SIZE:'30',DISCOVERY_BATCH:'2',DISCOVERY_TIMEOUT_MS:'5000'}};
}
async function create(mode){
 assert.ok(['local','cloud'].includes(mode),'choose local or cloud');
 const cloud=mode==='cloud',name='radar-lab-'+randomBytes(6).toString('hex');
 const dir=join(root,'.wrangler',name);
 const env={...process.env,WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',WRANGLER_LOG_PATH:join(dir,'logs')};
 for(const key of ['CLOUDFLARE_API_KEY','CLOUDFLARE_EMAIL','CF_API_KEY','CF_EMAIL','CLOUDFLARE_API_BASE_URL','CF_API_BASE_URL','CLOUDFLARE_ENV'])assert.ok(!env[key]);
 mkdirSync(dir,{recursive:true,mode:0o700});
 const save=(file,obj)=>writeFileSync(join(dir,file),JSON.stringify(obj,null,2),{mode:0o600});
 const cli=(...args)=>{
  const p=spawnSync(process.execPath,[bin,...args],{env,cwd:dir,encoding:'utf8',timeout:180000,maxBuffer:8388608});
  if(p.status!==0){
   if(args[0]!=='auth')console.error((p.stderr||p.stdout).replace(/\S{32,}/g,'[redacted]').slice(-900));
   throw Error('Wrangler failed: '+args.slice(0,2).join(' '));
  }
  return p.stdout;
 };
 console.log('New lab directory',name);
 let host='127.0.0.1:8793',api;
 if(cloud){
  if(env.CLOUDFLARE_ACCOUNT_ID)assert.equal(env.CLOUDFLARE_ACCOUNT_ID,ACCOUNT);
  env.CLOUDFLARE_ACCOUNT_ID=ACCOUNT;
  const token=env.CLOUDFLARE_API_TOKEN||JSON.parse(cli('auth','token','--json')).token;
  if(!token)throw Error('Cloudflare login required');
  const call=async(path,data,missing=false)=>{
   const res=await fetch('https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+path,{
    method:data?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+token,'content-type':'application/json'},body:data?JSON.stringify(data):undefined});
   const body=await res.json();
   if(missing&&res.status===404&&body.errors?.some(e=>e.code===10007))return null;
   if(!res.ok||!body.success)throw Error('Cloudflare '+res.status+' '+path+' '+body.errors?.map(e=>e.code).join());
   return body.result;
  };
  // A transient network failure during a read is safe to retry. Never
  // reissue a POST automatically: the resource may already exist.
  api=async(path,data,missing=false)=>{
   for(let attempt=0;;attempt++){
    try{return await call(path,data,missing);}
    catch(e){
     if(data||attempt>=2||!(e instanceof TypeError||e.name==='TimeoutError'))throw e;
     await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
    }
   }
  };
  const plan=await api('/workers/account-settings');
  // The account API can return 'standard' on Free. Require independent
  // confirmation of this account's subscription before any resource creation.
  if(!['standard','free'].includes(plan.default_usage_model)||process.env.RADAR_LAB_FREE_ACCOUNT!==ACCOUNT)
   throw Error('Verify Workers Free for the project account before provisioning.');
  const {subdomain}=await api('/workers/subdomain');
  assert.match(subdomain,/^[a-z0-9-]+$/);
  host=name+'.'+subdomain+'.workers.dev';
  assert.equal(await api('/workers/scripts/'+name+'/settings',null,true),null);
  console.log('Free plan confirmed by owner, dedicated hostname, no existing script');
 }
 const dbs=[];
 for(const binding of ['DB','PRIVATE_DB']){
  const pri=binding==='PRIVATE_DB',database_name=name+(pri?'-private':'-public');
  const db=cloud?await api('/d1/database',{name:database_name}):{uuid:randomUUID(),name:database_name};
  assert.equal(db.name,database_name);
  assert.ok(uuid.test(db.uuid)&&!prod.includes(db.uuid));
  dbs.push({binding,database_name,database_id:db.uuid,migrations_dir:pri?'private-migrations':'migrations'});
  save('created.json',dbs);
 }
 const until=Date.now()+7*86400000;
 const config=labConfig(name,host,dbs,until);
 if(cloud)config.account_id=ACCOUNT;
 const secret=()=>randomBytes(32).toString('base64url');
 save('lab.keys.json',{LAB_ADMIN:secret(),LAB_ACCESS:secret()});
 save('wrangler.json',config);
 for(const f of ['src','public','scripts/staging-worker.mjs','scripts/lab-checklist.mjs','scripts/lab-assets/checklist-model.js','scripts/sandbox.mjs'])
  cpSync(join(root,f),join(dir,f),{recursive:true});
 // Keep these files out of the production assets directory.
 cpSync(join(root,'scripts/lab-assets'),join(dir,'public'),{recursive:true});
 const schema=(...command)=>cli('d1',...command,cloud?'--remote':'--local','-c','wrangler.json');
 for(const [i,d] of dbs.entries()){
  const folder=d.migrations_dir,files=readdirSync(join(root,folder)).filter(f=>f.endsWith('.sql')).sort();
  const copy=last=>{
   mkdirSync(join(dir,folder),{recursive:true});
   for(const f of files.slice(0,last))cpSync(join(root,folder,f),join(dir,folder,f));
   schema('migrations','apply',d.binding,'-y');
  };
  const query=sql=>JSON.parse(schema('execute',d.binding,'--command',sql,'--json')).flatMap(q=>q.results);
  assert.equal(query("SELECT name FROM sqlite_schema WHERE name IN ('records','private_notes','d1_migrations')").length,0);
  copy(i?2:8);
  query(i?"INSERT INTO private_notes(id,title,body) VALUES('lab','模拟笔记','仅用于测试'); INSERT INTO notification_deliveries(event_key,channel,status) VALUES('fixture','telegram','accepted')":
   "UPDATE records SET title='模拟资源 · 通信' WHERE id='lifeline-communication'; INSERT INTO discovery_runs(keyword_id,outcome) VALUES('bank','ok')");
  copy(files.length);
  assert.deepEqual(query('SELECT name FROM d1_migrations ORDER BY id').map(r=>r.name),files);
  assert.equal(query('PRAGMA foreign_key_check').length,0);
  assert.equal(query("SELECT name FROM sqlite_schema WHERE name='"+(i?'records':'private_notes')+"'").length,0);
  assert.equal(query(i?"SELECT 1 FROM delivery_attempts WHERE status='accepted'":"SELECT 1 FROM discovery_keywords WHERE id='bank' AND last_success IS NOT NULL").length,1);
  if(!i)query('CREATE TABLE lab_budget(id INTEGER PRIMARY KEY,used INTEGER NOT NULL); INSERT INTO lab_budget VALUES(1,0)');
  else for(const sql of checklistSchema)query(sql);
  console.log(d.binding,files.length,'migrations, backfill, foreign keys and isolation OK');
 }
 if(!cloud)writeFileSync(join(dir,'.dev.vars'),Object.entries(JSON.parse(readFileSync(join(dir,'lab.keys.json')))).map(([k,v])=>k+'='+v).join('\n'),{mode:0o600});
 cli('deploy','--dry-run','-c','wrangler.json');
 if(cloud){
  assert.equal(await api('/workers/scripts/'+name+'/settings',null,true),null);
  cli('deploy','--strict','--secrets-file','lab.keys.json','-c','wrangler.json');
  const settings=await api('/workers/scripts/'+name+'/settings');
  for(const d of dbs)assert.ok(settings.bindings.some(b=>b.name===d.binding&&b.type==='d1'&&b.id===d.database_id));
  assert.ok(settings.bindings.every(b=>['DB','PRIVATE_DB','ASSETS','LAB_ACCESS','LAB_ADMIN',...Object.keys(config.vars)].includes(b.name)));
  const domain=await api('/workers/scripts/'+name+'/subdomain');
  assert.equal(domain.enabled,true);
  assert.equal(domain.previews_enabled,false);
  const schedule=await api('/workers/scripts/'+name+'/schedules');
  assert.equal(schedule.schedules.length,0);
  const deployments=await api('/workers/scripts/'+name+'/deployments');
  assert.equal(deployments.deployments[0].versions.length,1);
  console.log('Worker version',deployments.deployments[0].versions[0].version_id);
 }
 console.log('Ready',mode,'https://'+host,'Expires',new Date(until).toISOString());
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 create(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1;});
}
