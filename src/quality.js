import {lists} from './pages.js';
import {SOURCES} from './radar.js';
const CHECK_URLS=new Set([
 ...Object.values(SOURCES).filter(s=>s.kind==='page').map(s=>s.url),
'https://www.lifelinesupport.org/','https://airtalkwireless.com/','https://www.t-mobile.com/offers/free-trial','https://www.visible.com/plans','https://www.visible.com/free-trial','https://www.chase.com/personal/offers/chase-total-checking-account-offer','https://www.irs.gov/tin/itin/volunteer-income-tax-assistance-vita-sites-with-itin-services',
'https://www.irs.gov/newsroom','https://www.consumerfinance.gov/about-us/newsroom/'
]);
export function checkable(url){return CHECK_URLS.has(url);}
export function effectiveStatus(record,today=new Date().toISOString().slice(0,10)){
 return record.review_status==='expired'||(record.expires_at&&record.expires_at<today)?'expired':record.review_status||'unverified';
}
export function canonicalUrl(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;u.search='';u.hash='';return u.href.replace(/\/$/,'');}catch{return null;}
}
export async function probeLink(url,fetcher=fetch){
 if(!checkable(url))return {status:'unsupported',http_status:null};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const r=await fetcher(url,{method:'HEAD',redirect:'manual',signal:controller.signal,headers:{'User-Agent':'OverseasRadar/0.6 public link check'}});
  const code=r.status,status=code>=200&&code<300?'reachable':code===404||code===410?'missing':code>=300&&code<400?'redirect':code===401||code===403||code===405||code===429?'restricted':'error';
  return {status,http_status:code};
 }catch{return {status:'error',http_status:null};}finally{clearTimeout(timer);}
}
export async function runQuality(db,fetcher=fetch,now=Math.floor(Date.now()/1000),owns=()=>true){
 const {results}=await db.prepare("SELECT r.id,r.source_url FROM records r LEFT JOIN quality_checks q ON q.record_id=r.id WHERE r.archived_at IS NULL AND (q.record_id IS NULL OR q.url<>r.source_url OR q.next_check<=?) ORDER BY coalesce(q.next_check,0),r.id LIMIT 1").bind(now).all();
 const report=[];
 for(const r of results){
  const claim=await db.prepare("INSERT INTO quality_checks(record_id,url,status,next_check) VALUES (?,?,'checking',?) ON CONFLICT(record_id) DO UPDATE SET url=excluded.url,status='checking',http_status=NULL,next_check=excluded.next_check WHERE quality_checks.url<>excluded.url OR quality_checks.next_check<=?").bind(r.id,r.source_url,now+600,now).run();
  if(!claim.meta?.changes)continue;
  const result=await probeLink(r.source_url,fetcher);
  if(!await owns())break;
  await db.prepare('UPDATE quality_checks SET status=?,http_status=?,checked_at=CURRENT_TIMESTAMP,next_check=? WHERE record_id=? AND url=? AND next_check=?').bind(result.status,result.http_status,now+86400,r.id,r.source_url,now+600).run();
  report.push({id:r.id,...result});
 }
 return report;
}
export async function qualityApi(request,env,h){
 const {run,authorized,json,error,readBody,publicUrl,requireString,containsSensitiveData,normalizeDate,recordInput,validateRecordRelations,tagStatements,newId}=h;
 if(!await authorized(request,env))return error(env.ADMIN_TOKEN?401:403,env.ADMIN_TOKEN?'unauthorized':'admin_not_configured');
 if(!env.DB)return error(503,'database_unavailable');
 const db=env.DB,path=new URL(request.url).pathname,method=request.method;
 const {page,pages,params}=lists(request,db);
 if(method==='GET'&&path==='/api/admin/quality'){
  const [records,candidates,health]=await Promise.all([
   page('records',"SELECT r.id,r.sort_order,r.title,r.amount,r.details,r.source_url,r.verified_at,r.review_status,r.expires_at,r.archived_at,CASE WHEN q.url=r.source_url THEN q.status ELSE 'unchecked' END AS link_status,CASE WHEN q.url=r.source_url THEN q.http_status END AS http_status,CASE WHEN q.url=r.source_url THEN q.checked_at END AS checked_at,(SELECT count(*) FROM record_versions v WHERE v.record_id=r.id) AS versions FROM records r LEFT JOIN quality_checks q ON q.record_id=r.id",'archived_at IS NOT NULL,sort_order,id',['title', 'review_status', 'link_status']),
   page('candidates',"WITH candidates AS (SELECT 'radar:'||id AS key,title,url,detected_at,status FROM radar_items UNION ALL SELECT 'discovery:'||id,title,url,detected_at,status FROM discovery_documents), ranked AS (SELECT *,row_number() OVER(PARTITION BY rtrim(url,'/') ORDER BY status='reviewed' DESC,detected_at DESC,key) AS rank FROM candidates WHERE status<>'dismissed') SELECT key,title,url,detected_at,status FROM ranked WHERE rank=1 AND NOT EXISTS(SELECT 1 FROM quality_promotions p WHERE p.source_url=rtrim(ranked.url,'/'))",'detected_at DESC,key',['key', 'title', 'status'],[],'ranked'),

   db.prepare("SELECT 'radar' AS kind,id,name AS label,enabled,last_checked,failures FROM radar_sources UNION ALL SELECT 'discovery',id,term,enabled,last_checked,failures FROM discovery_keywords").all()]);
  const evidence=await db.prepare("SELECT * FROM quality_evidence WHERE record_id IN (SELECT value FROM json_each(?)) ORDER BY checked_at DESC,id").bind(JSON.stringify(records.results.map(r=>r.id))).all();
  return json({pages,records:records.results.map(r=>({...r,effective_status:effectiveStatus(r)})),candidates:candidates.results,evidence:evidence.results,health:health.results});
 }
 const history=path.match(/^\/api\/admin\/quality\/history\/([a-z0-9_-]{1,64})$/);
 if(method==='GET'&&history){
  const {results,next}=await page('versions','SELECT id,event,snapshot,created_at FROM record_versions WHERE record_id=?','id DESC',['event','created_at'],[history[1]],'next');
  return json({pages,previous:next?JSON.parse(next.snapshot):null,versions:results.map(v=>({...v,snapshot:JSON.parse(v.snapshot)}))});
 }
 if(method==='POST'&&path==='/api/admin/quality/run')return run('quality');
 let b;try{b=await readBody(request);}catch{return error(400,'invalid_body');}
 if(!b||typeof b!=='object'||Array.isArray(b))return error(400,'invalid_body');
 const record=path.match(/^\/api\/admin\/quality\/records\/([a-z0-9_-]{1,64})$/);
 try{
  if(method==='PUT'&&record){
   if(Object.keys(b).length!==2||!['unverified','verified','expired','needs_review'].includes(b.review_status)||!(b.expires_at===null||typeof b.expires_at==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(b.expires_at)))return error(400,'invalid_field');
   const expiry=b.expires_at===null?null:normalizeDate(b.expires_at);
   const r=await db.prepare("UPDATE records SET review_status=?,expires_at=?,verified_at=CASE WHEN ?='verified' THEN date('now') ELSE verified_at END,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(b.review_status,expiry,b.review_status,record[1]).run();
   return r.meta?.changes?json({ok:true}):error(404,'not_found');
  }
  if(method==='POST'&&path==='/api/admin/quality/evidence'){
   if(Object.keys(b).length!==4||typeof b.record_id!=='string'||!publicUrl(b.url)||!canonicalUrl(b.url)||typeof b.checked_at!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.checked_at))return error(400,'invalid_field');
   const description=requireString(b,'description',1000),date=normalizeDate(b.checked_at);
   const r=await db.prepare('INSERT INTO quality_evidence(id,record_id,url,description,checked_at) VALUES (?,?,?,?,?) ON CONFLICT(record_id,url) DO UPDATE SET description=excluded.description,checked_at=excluded.checked_at').bind(newId(),b.record_id,b.url,description,date).run();
   return json({ok:true},201);
  }
  if(method==='POST'&&path==='/api/admin/quality/promote'){
   if(Object.keys(b).length!==3||b.confirm_reviewed!==true||typeof b.candidate_key!=='string')return error(400,'invalid_field');
   const match=b.candidate_key.match(/^(radar|discovery):([a-zA-Z0-9-]{4,64})$/);if(!match)return error(400,'invalid_field');
   const table=match[1]==='radar'?'radar_items':'discovery_documents';
   const candidate=await db.prepare('SELECT id,url,status FROM '+table+' WHERE id=?').bind(match[2]).first();
   if(!candidate||candidate.status==='dismissed')return error(404,'not_found');
   const input=recordInput({...b.record,source_url:candidate.url});
   const url=canonicalUrl(candidate.url);if(!url||containsSensitiveData(url))return error(400,'invalid_field');
   const duplicate=await db.prepare("SELECT id FROM records WHERE rtrim(source_url,'/')=? LIMIT 1").bind(url).first();
   if(duplicate)return error(409,'duplicate_source');
   await validateRecordRelations(db,input);
   const id=newId();
   await db.batch([
    db.prepare("INSERT INTO records(id,title,provider,category_id,summary,amount,details,source_url,tags,verified_at,review_status) VALUES (?,?,?,?,?,?,?,?,?,?, 'verified')").bind(id,input.title,input.provider,input.category_id,input.summary,input.amount,input.details,input.source_url,JSON.stringify(input.tags),input.verified_at),
    ...tagStatements(db,id,input.tags),
    db.prepare('INSERT INTO quality_promotions(candidate_key,record_id,source_url) VALUES (?,?,?)').bind(b.candidate_key,id,url),
    db.prepare("UPDATE "+table+" SET status='reviewed' WHERE id=?").bind(match[2])
   ]);
   return json({id},201);
  }
 }catch(e){return error(['invalid_field','invalid_body'].includes(e.message)?400:409,['invalid_field','invalid_body'].includes(e.message)?e.message:'write_failed');}
 return error(404,'not_found');
}
