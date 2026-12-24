import {lists} from './pages.js';
const ROOT='https://us-offer-radar-1128.abyssinian-pulsar.workers.dev/notifications.html';
const DAY=86400000, OFFSET=8*3600000;
const channels=['telegram','email'], switches=['new_items','changes','expiry','health','daily','weekly','telegram','email'];
const allowedKinds=['new','change','expiry','health','daily','weekly'];
const fmt=ms=>new Date(ms).toISOString().slice(0,10);
const sqlTime=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
export function periods(now=Date.now()){
 const local=new Date(now+OFFSET), midnight=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate());
 const monday=midnight-((local.getUTCDay()+6)%7)*DAY;
 return {today:fmt(midnight),hour:local.getUTCHours(),weekday:local.getUTCDay(),daily:{key:fmt(midnight-DAY),start:sqlTime(midnight-DAY-OFFSET),end:sqlTime(midnight-OFFSET)},weekly:{key:fmt(monday-7*DAY),start:sqlTime(monday-7*DAY-OFFSET),end:sqlTime(monday-OFFSET)}};
}
export function matches(settings,title,category=''){
 return (!settings.keyword||String(title).toLowerCase().includes(settings.keyword.toLowerCase()))&&(!settings.category||String(category).toLowerCase().includes(settings.category.toLowerCase()));
}
function configured(env,channel){
 if(channel==='telegram')return typeof env.TELEGRAM_BOT_TOKEN==='string'&&/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(env.TELEGRAM_BOT_TOKEN)&&typeof env.TELEGRAM_CHAT_ID==='string'&&/^-?\d{5,20}$/.test(env.TELEGRAM_CHAT_ID);
 const mail=v=>typeof v==='string'&&v.length<=254&&/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(v);
 return typeof env.RESEND_API_KEY==='string'&&/^re_[A-Za-z0-9_-]{10,200}$/.test(env.RESEND_API_KEY)&&mail(env.NOTIFY_EMAIL_FROM)&&mail(env.NOTIFY_EMAIL_TO);
}
export async function deliver(env,channel,fetcher=fetch){
 if(!channels.includes(channel)||!configured(env,channel))return 'not_configured';
 // External channels receive a fixed notice, never candidate titles, keywords, notes, bookmarks or search history.
 const text='海外雷达：新消息或情报汇总已生成。请登录工作区查看：'+ROOT;
 const telegram=channel==='telegram';
 const url=telegram?'https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage':'https://api.resend.com/emails';
 const body=telegram?{chat_id:env.TELEGRAM_CHAT_ID,text,link_preview_options:{is_disabled:true}}:{from:env.NOTIFY_EMAIL_FROM,to:[env.NOTIFY_EMAIL_TO],subject:'海外雷达 · 消息提醒',text};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const r=await fetcher(url,{method:'POST',redirect:'manual',signal:controller.signal,headers:{'Content-Type':'application/json',...(!telegram?{Authorization:'Bearer '+env.RESEND_API_KEY}:{})},body:JSON.stringify(body)});
  if(!r.ok)return r.status>=400&&r.status<500&&r.status!==408?'rejected_'+r.status:'unconfirmed';
  const v=await r.json();
  if(telegram&&v.ok===false&&Number.isInteger(v.error_code)&&v.error_code>=400&&v.error_code<500&&v.error_code!==408)return 'rejected_'+v.error_code;
  return (telegram?v.ok===true:typeof v.id==='string'&&v.id.length>0)?'accepted':'unconfirmed';
 }catch{return 'unconfirmed';}finally{clearTimeout(timer);}
}
async function insert(db,key,kind,title,body){
 const r=await db.prepare('INSERT OR IGNORE INTO notifications(event_key,kind,title,body) VALUES (?,?,?,?)').bind(key,kind,title,body).run();return r.meta?.changes||0;
}
async function report(db,p){
 const queries=[
 ["SELECT count(*) AS n FROM radar_items WHERE detected_at>=? AND detected_at<?", '监控情报'],
 ["SELECT count(*) AS n FROM discovery_documents WHERE detected_at>=? AND detected_at<?",'搜索情报'],
 ["SELECT count(*) AS n FROM record_versions WHERE event='updated' AND created_at>=? AND created_at<?",'资源修改'],
 ["SELECT count(*) AS n FROM radar_runs WHERE outcome<>'ok' AND created_at>=? AND created_at<?",'监控失败'],
 ["SELECT count(*) AS n FROM discovery_runs WHERE outcome<>'ok' AND created_at>=? AND created_at<?",'搜索失败']
 ];
 const out=await Promise.all(queries.map(async ([q,l])=>l+'：'+(await db.prepare(q).bind(p.start,p.end).first()).n));
 return out.join('\n')+'\n统计区间：'+p.start+' 至 '+p.end+' UTC（对应北京时间自然日/周）。候选信息不等于已核验。';
}
export async function runNotifications(env,now=Date.now(),fetcher=fetch,jobResults=[],owns=()=>true){
 const db=env.PRIVATE_DB,pub=env.DB;if(!db||!pub)throw Error('database_unavailable');
 const s=await db.prepare('SELECT * FROM notification_settings WHERE id=1').first(),p=periods(now),since=sqlTime(now-7*DAY);
 let count=0,backlog=false;
 const pending=[],cursors=[],delivery=[];
 const add=(...row)=>pending.push(row);
 // Each stream has an independent frozen interval. Commit its continuation
 // only after all event inserts, so replay after interruption is safe.
 async function scan(stream,query,start,end,consume){
  const old=await db.prepare('SELECT * FROM notification_cursors WHERE stream=?').bind(stream).first();
  const from=old?.start_at??start,to=old?.end_at??end;
  const {results}=await pub.prepare(query+' ORDER BY stamp,k LIMIT 401')
   .bind(from,to,old?.last_time??'',old?.last_key??'').all();
  for(const row of results.slice(0,400))consume(row);
  if(results.length>400){
   backlog=true;
   const last=results[399];
   cursors.push(db.prepare('INSERT OR REPLACE INTO notification_cursors VALUES(?,?,?,?,?)').bind(stream,from,to,last.stamp,String(last.k)));
  }else if(old)cursors.push(db.prepare('DELETE FROM notification_cursors WHERE stream=?').bind(stream));
 }
 try{
  if(s.new_items){
   for(const stream of ['radar','discovery']){
    const radar=stream==='radar';
    const category=radar?"''":"coalesce((SELECT group_concat(k.category) FROM discovery_matches m JOIN discovery_keywords k ON k.id=m.keyword_id WHERE m.document_id=d.id),'')";
    await scan(stream,`SELECT d.id k,detected_at stamp,title,url,${category} category
     FROM ${radar?'radar_items':'discovery_documents'} d
     WHERE detected_at BETWEEN ? AND ? AND (detected_at,d.id)>(?,?) AND status<>'dismissed'`,
     since,sqlTime(now),r=>{
      if(matches(s,r.title,r.category))add(stream+':'+r.k,'new',r.title,'发现候选情报，待人工核验。\n来源：'+r.url);
     });
   }
  }
  if(s.changes)await scan('changes',`SELECT v.id k,v.created_at stamp,r.title,c.name category
   FROM record_versions v JOIN records r ON r.id=v.record_id JOIN categories c ON c.id=r.category_id
   WHERE v.event='updated' AND v.created_at BETWEEN ? AND ? AND (v.created_at,v.id)>(?,CAST(? AS INTEGER))`,
   since,sqlTime(now),r=>{
    if(matches(s,r.title,r.category))add('version:'+r.k,'change',r.title,'正式资源发生修改，请到信息质量中心查看历史对比。');
   });
  if(s.expiry){
   const until=fmt(Date.parse(p.today+'T00:00:00Z')+s.expiry_days*DAY);
   await scan('expiry',`SELECT id k,title,expires_at stamp FROM records WHERE archived_at IS NULL
    AND expires_at BETWEEN ? AND ? AND (expires_at,id)>(?,?)`,p.today,until,r=>{
    if(r.stamp>=p.today)add('expiry:'+r.k+':'+r.stamp,'expiry',r.title,'有效期至 '+r.stamp+'（请核实官方条款）。');
   });
  }
  if(s.health){
   const q=await pub.prepare("SELECT 'radar:'||id AS key,name AS label,failures,last_checked FROM radar_sources WHERE enabled=1 AND failures>0 UNION ALL SELECT 'discovery:'||id,term,failures,last_checked FROM discovery_keywords WHERE enabled=1 AND failures>0").all();
   for(const r of q.results)add('health:'+r.key+':'+p.today,'health',r.label,'采集连续失败 '+r.failures+' 次，请查看运行日志。');
   await scan('links',`SELECT q.record_id k,r.title,q.status,'link' stamp FROM quality_checks q JOIN records r ON r.id=q.record_id
    WHERE q.url=r.source_url AND r.archived_at IS NULL AND q.status IN ('missing','error','restricted','redirect')
    AND 'link' BETWEEN ? AND ? AND ('link',q.record_id)>(?,?)`,'link','link',r=>
    add('link:'+r.k+':'+r.status+':'+p.today,'health',r.title,'来源链接检查：'+r.status+'。不代表优惠已经失效。'));
   for(let i=0;i<jobResults.length;i++)if(jobResults[i].status==='rejected')add('job:'+i+':'+p.today,'health',['监控任务','搜索任务','链接检查'][i]||'定时任务','定时任务异常退出，请查看运行日志。');
  }
  if(s.daily&&p.hour>=8){const key='daily:'+p.daily.key;if(!await db.prepare('SELECT id FROM notifications WHERE event_key=?').bind(key).first())add(key,'daily',p.daily.key+' 情报日报',await report(pub,p.daily));}
  if(s.weekly&&p.weekday===1&&p.hour>=8){const key='weekly:'+p.weekly.key;if(!await db.prepare('SELECT id FROM notifications WHERE event_key=?').bind(key).first())add(key,'weekly',p.weekly.key+' 起一周情报周报',await report(pub,p.weekly));}
  // Queue at most one reminder per enabled channel *before* inserting the
  // events, in the same PRIVATE_DB transaction. A crash can leave queued
  // work, but never an inserted event with a lost reminder or cursor.
  const key='push:'+p.today;
  const enabled=channels.filter(channel=>s[channel]&&configured(env,channel));
  const keys=JSON.stringify(pending.map(row=>row[0]));
  const queue=pending.length?enabled.map(channel=>db.prepare(`
    INSERT INTO notification_deliveries(event_key,channel,status)
    SELECT ?,?,'queued' FROM notification_settings
    WHERE id=1 AND ${channel}=1
      AND NOT EXISTS(SELECT 1 FROM notification_deliveries WHERE event_key=? AND channel=?)
      AND EXISTS(SELECT 1 FROM json_each(?) e WHERE NOT EXISTS(
       SELECT 1 FROM notifications WHERE event_key=e.value))
    ON CONFLICT(event_key,channel) DO NOTHING`).bind(key,channel,key,channel,keys)):[];
  const inserts=[];
  for(let i=0;i<pending.length;i+=100){
   const part=JSON.stringify(pending.slice(i,i+100));
   inserts.push(db.prepare(`INSERT OR IGNORE INTO notifications(event_key,kind,title,body)
    SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),
     json_extract(value,'$[2]'),json_extract(value,'$[3]') FROM json_each(?)
    WHERE NOT EXISTS(SELECT 1 FROM notifications WHERE event_key=json_extract(value,'$[0]'))`).bind(part));
  }
  const statements=[...queue,...inserts,...cursors];
  if(!await owns())return {count,backlog,delivery,warning:true};
  if(statements.length){
   const results=await db.batch(statements);
   for(const r of results.slice(queue.length,queue.length+inserts.length))count+=r.meta?.changes||0;
  }
  for(const channel of enabled){
   if(!await owns())return {count,backlog,delivery,warning:true};
   // Claim only unsent work or a single known rejection. Never replay an
   // interrupted send: the provider may already have accepted it.
   const claim=await db.prepare(`UPDATE notification_deliveries
    SET status='sending',created_at=CASE WHEN status='queued' THEN ? ELSE created_at END,
        attempts=attempts+(status='rejected_429')
    WHERE event_key=? AND channel=? AND attempts=1
      AND (status='queued' OR (status='rejected_429' AND created_at<=datetime(?,'-1 hour')))
      AND EXISTS(SELECT 1 FROM notification_settings WHERE id=1 AND ${channel}=1)`)
     .bind(sqlTime(now),key,channel,sqlTime(now)).run();
   if(!claim.meta?.changes)continue;
   const status=await deliver(env,channel,fetcher);
   await db.prepare("UPDATE notification_deliveries SET status=? WHERE event_key=? AND channel=? AND status='sending'").bind(status,key,channel).run();
   delivery.push({channel,status});
  }
  const warning=channels.some(c=>s[c]&&!configured(env,c))||delivery.some(d=>d.status!=='accepted');
  await db.prepare("INSERT INTO notification_runs(outcome,new_count) VALUES (?,?)").bind(warning?'check_delivery':backlog?'backlog':'ok',count).run();
  return {count,backlog,delivery,warning};
 }catch{await db.prepare("INSERT INTO notification_runs(outcome,new_count) VALUES ('error',?)").bind(count).run();throw Error('notification_run_failed');}
}
export async function recordScheduledFailure(env,job,now=Date.now()){
 if(!env.PRIVATE_DB)return;
 const s=await env.PRIVATE_DB.prepare('SELECT health FROM notification_settings WHERE id=1').first();
 if(s?.health)await insert(env.PRIVATE_DB,'job:'+job+':'+periods(now).today,'health',({radar:'监控任务',discovery:'搜索任务',quality:'链接检查',notifications:'通知任务',intelligence:'正文与 AI 日报'})[job]||'定时任务','定时任务异常退出，请查看 Cloudflare 日志。');
}
export async function notificationApi(request,env,{run,authorized,json,error,readBody,containsSensitiveData}){
 if(!await authorized(request,env))return error(env.ADMIN_TOKEN?401:403,env.ADMIN_TOKEN?'unauthorized':'admin_not_configured');
 if(!env.PRIVATE_DB||!env.DB)return error(503,'database_unavailable');
 const db=env.PRIVATE_DB,path=new URL(request.url).pathname,method=request.method,base='/api/admin/notifications';
 const {page,pages,params}=lists(request,db);
 if(method==='GET'&&path===base){
  const filters=['1'],args=[],kind=params.get('kind');
  if(kind){
   if(!allowedKinds.includes(kind))return error(400,'invalid_kind');
   filters.push('kind=?');args.push(kind);
  }
  if(params.get('unread')==='1')filters.push('read_at IS NULL');
  const [settings,messages,runs,deliveries,unread]=await Promise.all([db.prepare('SELECT * FROM notification_settings WHERE id=1').first(),page('messages','SELECT * FROM notifications WHERE '+filters.join(' AND '),'id DESC',['title','body'],args),page('runs','SELECT * FROM notification_runs','id DESC',['outcome', 'created_at']),page('deliveries',"SELECT d.*,(SELECT group_concat(status,' → ') FROM (SELECT status FROM delivery_attempts WHERE delivery_id=d.id ORDER BY attempt)) history FROM notification_deliveries d",'id DESC',['channel', 'status', 'event_key']),db.prepare('SELECT count(*) AS n FROM notifications WHERE read_at IS NULL').first()]);
  return json({pages,settings,messages:messages.results,runs:runs.results,deliveries:deliveries.results,unread:unread.n,configured:Object.fromEntries(channels.map(c=>[c,configured(env,c)]))});
 }
 if(method==='POST'&&path===base+'/run')return run('notifications');
 if(method==='POST'&&path===base+'/read-all'){await db.prepare('UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE read_at IS NULL').run();return json({ok:true});}
 const item=path.match(/^\/api\/admin\/notifications\/(\d{1,12})\/read$/);
 if(method==='POST'&&item){const r=await db.prepare('UPDATE notifications SET read_at=coalesce(read_at,CURRENT_TIMESTAMP) WHERE id=?').bind(Number(item[1])).run();return r.meta?.changes?json({ok:true}):error(404,'not_found');}
 if(method==='PUT'&&path===base+'/settings'){
  let b;try{b=await readBody(request);}catch{return error(400,'invalid_body');}
  const fields=[...switches,'keyword','category','expiry_days'];
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==fields.length||!switches.every(k=>typeof b[k]==='boolean')||!['keyword','category'].every(k=>typeof b[k]==='string'&&b[k].length<=100&&!containsSensitiveData(b[k]))||!Number.isInteger(b.expiry_days)||b.expiry_days<1||b.expiry_days>30)return error(400,'invalid_field');
  if(channels.some(c=>b[c]&&!configured(env,c)))return error(400,'channel_not_configured');
  const values=[...switches.map(k=>Number(b[k])),b.keyword.trim(),b.category.trim(),b.expiry_days];
  const changes=fields.map(k=>k+'<>?').join(' OR ');
  await db.batch([
   db.prepare('DELETE FROM notification_cursors WHERE EXISTS(SELECT 1 FROM notification_settings WHERE id=1 AND ('+changes+'))').bind(...values),
   ...channels.filter(c=>!b[c]).map(c=>db.prepare(
    "UPDATE notification_deliveries SET status='cancelled' WHERE channel=? AND status='queued' AND attempts=1 AND event_key=?"
   ).bind(c,'push:'+periods().today)),
   db.prepare('UPDATE notification_settings SET '+fields.map(k=>k+'=?').join(',')+' WHERE id=1').bind(...values)
  ]);
  return json({ok:true});
 }
 return error(404,'not_found');
}
