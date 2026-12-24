import {lists} from './pages.js';
import {runRadar} from './radar.js';
import {runDiscovery} from './discovery.js';
import {runQuality} from './quality.js';
import {runNotifications} from './notifications.js';
import {runIntelligence,boundedFetch} from './intelligence.js';
import {MODEL} from './assistant.js';
const PUB=['categories','tags','sources','records','record_tags','record_versions','radar_sources','radar_items','radar_runs','discovery_keywords','discovery_documents','discovery_matches','discovery_runs','quality_checks','quality_evidence','quality_promotions','ai_usage','system_jobs','system_runs','intel_content','intel_ai_reports','automation_settings','web_search_usage','d1_migrations'];
const PRIV=['private_folders','private_bookmarks','private_notes','private_searches','notification_settings','notifications','notification_deliveries','notification_runs','notification_cursors','delivery_attempts','d1_migrations'];
export class SupersededJob extends Error {}
export function jobs(env,blocked){
 return {
  radar:owns=>runRadar(env.DB,env.fetcher,undefined,owns),
  discovery:owns=>runDiscovery(env.DB,env.fetcher,undefined,env,owns),
  quality:owns=>runQuality(env.DB,env.fetcher,undefined,owns),
  notifications:owns=>runNotifications(env,Date.now(),env.fetcher,[],owns),
  intelligence:owns=>runIntelligence(env,blocked,owns)
 };
}
export async function runLogged(env,name,fn){
 const db=env.DB,lease=crypto.randomUUID();
 const r=await db.prepare(`INSERT INTO system_jobs(job,last_started,outcome,executions,lease)
  VALUES (?,CURRENT_TIMESTAMP,'running',1,?)
  ON CONFLICT(job) DO UPDATE SET last_started=CURRENT_TIMESTAMP,last_finished=NULL,
  outcome='running',executions=executions+1,lease=excluded.lease
  WHERE outcome<>'running' OR last_started<=datetime('now','-10 minutes')`).bind(name,lease).run();
 if(!r.meta?.changes)return {outcome:'already_running'};
 const finish=outcome=>db.prepare(`UPDATE system_jobs SET last_finished=CURRENT_TIMESTAMP,outcome=?,lease=NULL
  WHERE job=? AND lease=? AND outcome='running'`).bind(outcome,name,lease).run();
 let result;
 // Recheck ownership at external I/O boundaries. A delayed response can
 // otherwise mutate business data even if the final status update is fenced.
 const owns=async()=>!!await db.prepare("SELECT 1 AS owned FROM system_jobs WHERE job=? AND lease=? AND outcome='running'").bind(name,lease).first();
 try{result=await fn(owns);}catch(e){
  if(!(await finish('error')).meta?.changes)throw new SupersededJob();
  throw e;
 }
 const partial=Array.isArray(result)
  ?result.some(x=>!['ok','no_due','reachable','unsupported'].includes(x.outcome||x.status||'ok'))
  :result?.content?.outcome==='fetch_failed'||['failed','quota_exhausted'].includes(result?.report?.outcome)||result?.warning||result?.backlog;
 const outcome=partial?'check_results':'ok';
 return (await finish(outcome)).meta?.changes?{outcome,result}:{outcome:'superseded'};
}
export async function moduleRun(env,name,blocked,json,error){
 try{
  const {outcome,result}=await runLogged(env,name,jobs(env,blocked)[name]);
  if(!result)return json({outcome},409);
  if(name==='notifications')return json({...result,outcome});
  return json({outcome,[name==='quality'?'checks':'runs']:result});
 }catch(e){return e instanceof SupersededJob?json({outcome:'superseded'},409):error(502,'job_failed');}
}
export function backupTables(scope){return scope==='public'?PUB:scope==='private'?PRIV:null;}
export async function backupPage(db,scope,table,after){
 if(!backupTables(scope)?.includes(table)||!Number.isSafeInteger(after)||after<0)throw Error('invalid_backup');
 const rows=(await db.prepare('SELECT rowid AS backup_rowid,* FROM "'+table+'" WHERE rowid>? ORDER BY rowid LIMIT '+(table==='intel_content'?11:51)).bind(after).all()).results;
 const limit=table==='intel_content'?10:50,more=rows.length>limit,items=rows.slice(0,limit),cursor=more?items[items.length-1].backup_rowid:null;
 return {table,rows:items.map(({backup_rowid,...r})=>r),next:cursor};
}
function safeResult(x){
 if(typeof x?.title!=='string'||typeof x.url!=='string')return null;
 try{const u=new URL(x.url);if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal')||/^\d+(\.\d+){3}$/.test(u.hostname))return null;u.hash='';u.search='';return {title:x.title.slice(0,240),url:u.href,description:typeof x.description==='string'?x.description.replace(/<[^>]*>/g,' ').slice(0,500):''};}catch{return null;}
}
export async function webSearch(env,query,fetcher=fetch){
 const db=env.DB,day=new Date().toISOString().slice(0,10),r=await db.prepare('INSERT INTO web_search_usage(day,attempts) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET attempts=attempts+1 WHERE attempts<10').bind(day).run();
 if(!r.meta?.changes)throw Error('daily_limit');
 const u=new URL('https://api.search.brave.com/res/v1/web/search');u.searchParams.set('q',query);u.searchParams.set('count','10');u.searchParams.set('safesearch','moderate');u.searchParams.set('text_decorations','false');
 const raw=await boundedFetch(u.href,fetcher,{headers:{Accept:'application/json','X-Subscription-Token':env.BRAVE_SEARCH_API_KEY},max:512*1024});
 if(!/json/i.test(raw.type))throw Error('invalid_response');
 const parsed=JSON.parse(raw.body);return (parsed.web?.results||[]).slice(0,10).map(safeResult).filter(Boolean);
}
export async function systemApi(request,env,{authorized,json,error,readBody,containsSensitiveData}){
 if(!await authorized(request,env))return error(env.ADMIN_TOKEN?401:403,env.ADMIN_TOKEN?'unauthorized':'admin_not_configured');
 if(!env.DB||!env.PRIVATE_DB)return error(503,'database_unavailable');
 const db=env.DB,priv=env.PRIVATE_DB,u=new URL(request.url),p=u.pathname,base='/api/admin/system',method=request.method;
 const {page,pages,params}=lists(request,db);
 if(method==='GET'&&p===base){
  const [pub,pri,jobRows,setting,reportRows,contentRows,history]=await Promise.all([
   db.prepare("SELECT (SELECT count(*) FROM records) records,(SELECT count(*) FROM radar_items) radar,(SELECT count(*) FROM discovery_documents) discovery,(SELECT count(*) FROM quality_checks) checks,(SELECT count(*) FROM intel_content WHERE outcome='ok') content,(SELECT attempts FROM ai_usage WHERE day=date('now')) ai_used,(SELECT attempts FROM web_search_usage WHERE day=date('now')) search_used").first(),
   priv.prepare("SELECT (SELECT count(*) FROM notifications) notifications,(SELECT count(*) FROM notification_runs) notification_runs,(SELECT count(*) FROM private_bookmarks) bookmarks,(SELECT count(*) FROM private_notes) notes").first(),
   db.prepare('SELECT job,last_started,last_finished,outcome,executions FROM system_jobs ORDER BY job').all(),db.prepare('SELECT auto_ai FROM automation_settings WHERE id=1').first(),
   page('reports','SELECT * FROM intel_ai_reports','day DESC',['day', 'status']),
   page('content',"SELECT c.document_id,d.title,d.url,c.content_kind,c.truncated,c.outcome,c.fetched_at,length(c.body) AS chars FROM intel_content c JOIN discovery_documents d ON d.id=c.document_id",'fetched_at DESC,document_id',['title', 'outcome', 'content_kind']),
   page('history','SELECT * FROM system_runs','id DESC',['job','outcome','started'])]);
  return json({pages,history:history.results,version:'1.0-rc1',counts:{...pub,...pri},jobs:jobRows.results,auto_ai:!!setting?.auto_ai,model:MODEL,ai_available:!!env.AI,web_available:typeof env.BRAVE_SEARCH_API_KEY==='string'&&env.BRAVE_SEARCH_API_KEY.length>10,reports:reportRows.results,content:contentRows.results,tables:{public:PUB,private:PRIV}});
 }
 if(method==='GET'&&p===base+'/backup'){
  const scope=u.searchParams.get('scope'),table=u.searchParams.get('table'),after=Number(u.searchParams.get('after')||'0');
  try{return json(await backupPage(scope==='public'?db:priv,scope,table,after));}catch{return error(400,'invalid_backup');}
 }
 if(method==='GET'&&p===base+'/content'){
  const id=u.searchParams.get('id');if(!id||!/^[A-Za-z0-9-]{4,40}$/.test(id))return error(400,'invalid_field');
  const r=await db.prepare('SELECT * FROM intel_content WHERE document_id=?').bind(id).first();return r?json(r):error(404,'not_found');
 }
 let b;try{b=await readBody(request);}catch{return error(400,'invalid_body');}
 if(!b||typeof b!=='object'||Array.isArray(b))return error(400,'invalid_field');
 if(method==='POST'&&p===base+'/run'&&Object.keys(b).length===1){
  const all=jobs(env,containsSensitiveData);if(typeof b.job!=='string'||!Object.hasOwn(all,b.job))return error(400,'invalid_job');
  try{return json(await runLogged(env,b.job,all[b.job]));}catch(e){return e instanceof SupersededJob?json({outcome:'superseded'},409):error(502,'job_failed');}
 }
 if(method==='PUT'&&p===base+'/settings'&&Object.keys(b).length===1&&typeof b.auto_ai==='boolean'){
  await db.prepare('UPDATE automation_settings SET auto_ai=? WHERE id=1').bind(Number(b.auto_ai)).run();return json({ok:true});
 }
 if(method==='POST'&&p===base+'/search'&&Object.keys(b).length===2&&b.consent===true&&typeof b.query==='string'&&b.query.trim().length>=2&&b.query.length<=120&&!containsSensitiveData(b.query)&&!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(b.query)){
  if(!env.BRAVE_SEARCH_API_KEY)return error(503,'search_not_configured');
  try{return json({results:await webSearch(env,b.query.trim(),env.fetcher),provider:'Brave Search'});}catch(e){return error(e.message==='daily_limit'?429:502,e.message==='daily_limit'?'daily_limit':'search_failed');}
 }
 return error(400,'invalid_field');
}
