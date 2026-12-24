import {readFileSync,writeFileSync,mkdirSync,chmodSync,existsSync} from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
export const ACCOUNT='3513e6198b9b6ee0cd6f6c6400f4c93e',WORKER='us-offer-radar-1128',TAG='c3e8fe186ef3487e831bd7e8ea247cc7',TRIGGER='4fd68798-dbf0-42d1-a711-bb44e91ae248',CRON='7,17,27,37,47 * * * *';
const root='/accounts/'+ACCOUNT,worker=root+'/workers/scripts/'+WORKER,triggers=root+'/builds/workers/'+TAG+'/triggers',trigger=root+'/builds/triggers/'+TRIGGER;
const here=fileURLToPath(new URL('../',import.meta.url));
const expected={DB:'e23141a6-dd24-449e-abbb-658710e96a72',PRIVATE_DB:'d971051f-469e-4783-9f36-66f9174982b9'};
export function state(config){return {enabled:config.urls.enabled,previews:config.urls.previews_enabled,crons:config.schedules.map(x=>x.cron),buildPaths:config.trigger.path_excludes,bindings:config.bindings.map(x=>({name:x.name,type:x.type}))};}
export async function api(method,path,body){
 const token=process.env.CLOUDFLARE_API_TOKEN;if(!token)throw Error('Set CLOUDFLARE_API_TOKEN locally (never commit or paste it into chat).');
 if(process.env.CLOUDFLARE_ACCOUNT_ID&&process.env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT)throw Error('Unexpected account ID');
 const r=await fetch('https://api.cloudflare.com/client/v4'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(30000)});
 const x=await r.json();if(!r.ok||!x.success)throw Error(method+' '+path+' failed HTTP '+r.status);return x.result;
}
export async function inspect(request=api){
 const [urls,schedules,list,settings,domains]=await Promise.all([request('GET',worker+'/subdomain'),request('GET',worker+'/schedules'),request('GET',triggers),request('GET',worker+'/settings'),request('GET',root+'/workers/domains?service='+WORKER)]);
 if(list.length!==1||list[0].trigger_uuid!==TRIGGER||JSON.stringify(list[0].branch_includes)!=='["main"]'||JSON.stringify(list[0].path_includes)!=='["*"]'||list[0].branch_excludes?.length)throw Error('Build trigger changed; inspect manually');
 if(domains.length)throw Error('Custom domains exist; inspect manually');
 for(const [name,id] of Object.entries(expected)){const b=settings.bindings.find(x=>x.name===name&&x.type==='d1');if(!b||(b.id||b.database_id)!==id)throw Error('D1 binding changed: '+name);}
 if(!settings.bindings.some(x=>x.name==='ADMIN_TOKEN'&&x.type==='secret_text'))throw Error('ADMIN_TOKEN is missing');
 return {urls,schedules:schedules.schedules,trigger:list[0],bindings:settings.bindings};
}
// Entry and Cron are deliberately separate. Neither stage edits Builds or files.
export async function resumeStage(stage,request=api){
 const before=state(await inspect(request));
 if(!before.buildPaths.includes('*'))throw Error('Pause automatic builds before recovery');
 if(before.crons.length)throw Error('Unexpected live schedules');
 if(stage==='entry'){
  await request('POST',worker+'/subdomain',{enabled:true,previews_enabled:false});
 }else if(stage==='cron'){
  if(!before.enabled)throw Error('Verify entry before starting Cron');
  await request('PUT',worker+'/schedules',[{cron:CRON}]);
 }else throw Error('Unknown stage');
 const after=state(await inspect(request));
 if(!after.enabled||!after.buildPaths.includes('*')||
    (stage==='entry'?(after.previews||after.crons.length):after.crons.join()!==CRON))
  throw Error('Stage verification failed');
 return {before,after};
}
export async function change(mode,request=api,{resumeBuilds=false}={}){
 const before=await inspect(request);
 if(mode==='hibernate'){
  await request('PATCH',trigger,{path_excludes:['*']});
  await request('PUT',worker+'/schedules',[]);
  await request('POST',worker+'/subdomain',{enabled:false,previews_enabled:false});
 }else if(mode==='restore'){
  // Never redeploy, migrate, import, rotate secrets or delete resources.
  await request('POST',worker+'/subdomain',{enabled:true,previews_enabled:true});
  await request('PUT',worker+'/schedules',[{cron:CRON}]);
  if(resumeBuilds)await request('PATCH',trigger,{path_excludes:[]});
 }else throw Error('Unknown mode');
 const after=await inspect(request),s=state(after);
 if(mode==='hibernate'&&(s.enabled||s.previews||s.crons.length||!s.buildPaths.includes('*')))throw Error('Hibernate verification failed');
 if(mode==='restore'&&(!s.enabled||!s.previews||s.crons.join()!==CRON||resumeBuilds&&s.buildPaths.length))throw Error('Restore verification failed');
 return {before:state(before),after:s};
}
export function validateTarget(config){
 // Accept only the small, reviewed configuration grammar used here.
 // A new TOML section, multiline value or extra binding requires review.
 const lines=config.split(/\r?\n/).map(v=>v.trim()).filter(v=>v&&!v.startsWith('#'));
 const expectedDBs=Object.entries(expected).flatMap(([binding,id],index)=>[
  '[[d1_databases]]','binding = "'+binding+'"',
  'database_name = "overseas-radar-'+(index?'private':'db')+'"',
  'database_id = "'+id+'"','migrations_dir = "'+(index?'private-':'')+'migrations"'
 ]);
 const allowed=[
  'name = "'+WORKER+'"','main = "src/index.js"',/^compatibility_date = "\d{4}-\d{2}-\d{2}"$/,
  /^workers_dev = (true|false)$/,/^preview_urls = (true|false)$/,'keep_vars = true',
  '[assets]','directory = "./public"','binding = "ASSETS"','run_worker_first = ["/api/*"]',
  ...expectedDBs,'[triggers]',/^crons = \[(?:"7,17,27,37,47 \* \* \* \*")?\]$/,'[ai]','binding = "AI"'
 ];
 if(lines.length!==allowed.length||allowed.some((rule,i)=>typeof rule==='string'?rule!==lines[i]:!rule.test(lines[i])))
  throw Error('Unexpected production target');
}
function localMode(mode,write=true){
 const path=join(here,'wrangler.toml'),active=readFileSync(join(here,'wrangler.active.toml'),'utf8');
 validateTarget(active);
 const sleep=active.replace(/^workers_dev = true$/m,'workers_dev = false').replace(/^preview_urls = true$/m,'preview_urls = false').replace(/^crons = \["7,17,27,37,47 \* \* \* \*"\]$/m,'crons = []');
 if(!sleep.includes('workers_dev = false')||!sleep.includes('preview_urls = false')||!sleep.includes('crons = []'))throw Error('Active config changed; inspect manually');
 const current=readFileSync(path,'utf8');if(current!==active&&current!==sleep)throw Error('Local config has changes; refusing overwrite');
 if(write)writeFileSync(path,mode==='restore'?active:sleep);
}
function run(args){const r=spawnSync(process.execPath,[join(here,'node_modules/wrangler/bin/wrangler.js'),...args],{stdio:'inherit',cwd:here,env:{...process.env,CLOUDFLARE_ACCOUNT_ID:ACCOUNT}});if(r.error||r.status!==0)throw Error('Wrangler failed');}
async function backup(){
 localMode('hibernate',false);await inspect();const dir=resolve(homedir(),'.overseas-radar-backups',new Date().toISOString().replace(/[:.]/g,'-'));
 if(existsSync(dir))throw Error('Backup directory already exists');
 mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700);
 const manifest={created_at:new Date().toISOString(),worker:WORKER,files:[]};
 for(const [binding,id] of Object.entries(expected)){
  const path=join(dir,binding==='DB'?'public.sql':'private.sql');
  // Account and actual production bindings were verified above. No import or mutation.
  run(['d1','export',binding,'--remote','-c',join(here,'wrangler.toml'),'--output',path]);
  chmodSync(path,0o600);const bytes=readFileSync(path);
  if(!bytes.length||!bytes.toString('utf8').includes('CREATE TABLE'))throw Error('Export missing schema: '+binding);
  manifest.files.push({binding,database_id:id,file:basename(path),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 }
 writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600});console.log('Saved SQL exports and SHA-256 manifest in '+dir+'; copy into encrypted private storage and verify restore separately.');
}
async function main(){
 const [mode,...args]=process.argv.slice(2);
 if(mode==='status'){console.log(JSON.stringify(state(await inspect()),null,2));return;}
 if(mode==='backup'){await backup();return;}
 if(['entry','cron'].includes(mode)){
  if(args.length!==1||args[0]!=='--apply')throw Error('Explicit --apply required for each stage');
  localMode('hibernate',false);
  console.log(JSON.stringify(await resumeStage(mode),null,2));
  return;
 }
 if(!['hibernate','restore'].includes(mode))throw Error('Use status, backup, hibernate or restore');
 if(args.includes('--config-only')){localMode(mode);console.log('Local Wrangler configuration updated; cloud unchanged. Commit it to main only when intended.');return;}
 if(!args.includes('--apply'))throw Error('No changes made. Add --apply to explicitly change production.');
 if(args.includes('--resume-builds'))throw Error('Restore automatic builds separately in Cloudflare after committing the active config to main.');
 localMode(mode,false);const result=await change(mode);localMode(mode);console.log(JSON.stringify(result,null,2));console.log('Commit local Wrangler config to main to keep desired state on future deploys. Build filter remains unchanged on restore; remove * from excludes manually after active config is committed.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
