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
  if(!r.ok)return 'http_'+r.status;
  const v=await r.json();return (telegram?v.ok===true:typeof v.id==='string')?'accepted':'unconfirmed';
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
export async function runNotifications(env,now=Date.now(),fetcher=fetch,jobResults=[]){
 const db=env.PRIVATE_DB,pub=env.DB;if(!db||!pub)throw Error('database_unavailable');
 const s=await db.prepare('SELECT * FROM notification_settings WHERE id=1').first(),p=periods(now),since=sqlTime(now-7*DAY);
 let count=0;const pending=[];
 const add=async(key,kind,title,body)=>{pending.push([key,kind,title,body]);};
 try{
  if(s.new_items){
   const q=await pub.prepare("SELECT 'radar:'||id AS key,title,url,'' AS category FROM radar_items WHERE detected_at>=? AND status<>'dismissed' UNION ALL SELECT 'discovery:'||d.id,d.title,d.url,coalesce((SELECT group_concat(k.category) FROM discovery_matches m JOIN discovery_keywords k ON k.id=m.keyword_id WHERE m.document_id=d.id),'') FROM discovery_documents d WHERE d.detected_at>=? AND d.status<>'dismissed' ORDER BY key LIMIT 300").bind(since,since).all();
   for(const row of q.results)if(matches(s,row.title,row.category))await add(row.key,'new',row.title,'发现候选情报，待人工核验。\n来源：'+row.url);
  }
  if(s.changes){
   const q=await pub.prepare("SELECT v.id,r.title,c.name AS category FROM record_versions v JOIN records r ON r.id=v.record_id JOIN categories c ON c.id=r.category_id WHERE v.event='updated' AND v.created_at>=? ORDER BY v.id DESC LIMIT 100").bind(since).all();
   for(const row of q.results)if(matches(s,row.title,row.category))await add('version:'+row.id,'change',row.title,'正式资源发生修改，请到信息质量中心查看历史对比。');
  }
  if(s.expiry){
   const until=fmt(Date.parse(p.today+'T00:00:00Z')+s.expiry_days*DAY);
   const q=await pub.prepare("SELECT id,title,expires_at FROM records WHERE archived_at IS NULL AND expires_at IS NOT NULL AND expires_at BETWEEN ? AND ? ORDER BY expires_at LIMIT 100").bind(p.today,until).all();
   for(const r of q.results)await add('expiry:'+r.id+':'+r.expires_at,'expiry',r.title,'有效期至 '+r.expires_at+'（请核实官方条款）。');
  }
  if(s.health){
   const q=await pub.prepare("SELECT 'radar:'||id AS key,name AS label,failures,last_checked FROM radar_sources WHERE enabled=1 AND failures>0 UNION ALL SELECT 'discovery:'||id,term,failures,last_checked FROM discovery_keywords WHERE enabled=1 AND failures>0").all();
   for(const r of q.results)await add('health:'+r.key+':'+p.today,'health',r.label,'采集连续失败 '+r.failures+' 次，请查看运行日志。');
   const links=await pub.prepare("SELECT q.record_id,r.title,q.status FROM quality_checks q JOIN records r ON r.id=q.record_id WHERE q.url=r.source_url AND r.archived_at IS NULL AND q.status IN ('missing','error','restricted','redirect') LIMIT 100").all();
   for(const r of links.results)await add('link:'+r.record_id+':'+r.status+':'+p.today,'health',r.title,'来源链接检查：'+r.status+'。不代表优惠已经失效。');
   for(let i=0;i<jobResults.length;i++)if(jobResults[i].status==='rejected')await add('job:'+i+':'+p.today,'health',['监控任务','搜索任务','链接检查'][i]||'定时任务','定时任务异常退出，请查看运行日志。');
  }
  if(s.daily&&p.hour>=8){const key='daily:'+p.daily.key;if(!await db.prepare('SELECT id FROM notifications WHERE event_key=?').bind(key).first())await add(key,'daily',p.daily.key+' 情报日报',await report(pub,p.daily));}
  if(s.weekly&&p.weekday===1&&p.hour>=8){const key='weekly:'+p.weekly.key;if(!await db.prepare('SELECT id FROM notifications WHERE event_key=?').bind(key).first())await add(key,'weekly',p.weekly.key+' 起一周情报周报',await report(pub,p.weekly));}
  // Each row has four parameters; 25 rows fit D1's 100-parameter limit.
  for(let i=0;i<pending.length;i+=25){
   const part=pending.slice(i,i+25);
   const r=await db.prepare('INSERT OR IGNORE INTO notifications(event_key,kind,title,body) VALUES '+part.map(()=>'(?,?,?,?)').join(',')).bind(...part.flat()).run();
   count+=r.meta?.changes||0;
  }
  // At most one external notice per local day/channel. Explicit opt-in, no historical replay or automatic duplicate retry.
  if(count>0)for(const channel of channels)if(s[channel]&&configured(env,channel)){
   const key='push:'+p.today;
   const claim=await db.prepare("INSERT OR IGNORE INTO notification_deliveries(event_key,channel,status) VALUES (?,?,'sending')").bind(key,channel).run();
   if(claim.meta?.changes){const status=await deliver(env,channel,fetcher);await db.prepare('UPDATE notification_deliveries SET status=? WHERE event_key=? AND channel=?').bind(status,key,channel).run();}
  }
  await db.prepare("INSERT INTO notification_runs(outcome,new_count) VALUES ('ok',?)").bind(count).run();
  return {count};
 }catch{await db.prepare("INSERT INTO notification_runs(outcome,new_count) VALUES ('error',?)").bind(count).run();throw Error('notification_run_failed');}
}
export async function recordScheduledFailure(env,job,now=Date.now()){
 if(!env.PRIVATE_DB)return;
 const s=await env.PRIVATE_DB.prepare('SELECT health FROM notification_settings WHERE id=1').first();
 if(s?.health)await insert(env.PRIVATE_DB,'job:'+job+':'+periods(now).today,'health',({radar:'监控任务',discovery:'搜索任务',quality:'链接检查',notifications:'通知任务',intelligence:'正文与 AI 日报'})[job]||'定时任务','定时任务异常退出，请查看 Cloudflare 日志。');
}
export async function notificationApi(request,env,{authorized,json,error,readBody,containsSensitiveData}){
 if(!await authorized(request,env))return error(env.ADMIN_TOKEN?401:403,env.ADMIN_TOKEN?'unauthorized':'admin_not_configured');
 if(!env.PRIVATE_DB||!env.DB)return error(503,'database_unavailable');
 const db=env.PRIVATE_DB,path=new URL(request.url).pathname,method=request.method,base='/api/admin/notifications';
 if(method==='GET'&&path===base){
  const [settings,messages,runs,deliveries,unread]=await Promise.all([db.prepare('SELECT * FROM notification_settings WHERE id=1').first(),db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 200').all(),db.prepare('SELECT * FROM notification_runs ORDER BY id DESC LIMIT 30').all(),db.prepare('SELECT * FROM notification_deliveries ORDER BY id DESC LIMIT 30').all(),db.prepare('SELECT count(*) AS n FROM notifications WHERE read_at IS NULL').first()]);
  return json({settings,messages:messages.results,runs:runs.results,deliveries:deliveries.results,unread:unread.n,configured:Object.fromEntries(channels.map(c=>[c,configured(env,c)]))});
 }
 if(method==='POST'&&path===base+'/run')return json(await runNotifications(env));
 if(method==='POST'&&path===base+'/read-all'){await db.prepare('UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE read_at IS NULL').run();return json({ok:true});}
 const item=path.match(/^\/api\/admin\/notifications\/(\d{1,12})\/read$/);
 if(method==='POST'&&item){const r=await db.prepare('UPDATE notifications SET read_at=coalesce(read_at,CURRENT_TIMESTAMP) WHERE id=?').bind(Number(item[1])).run();return r.meta?.changes?json({ok:true}):error(404,'not_found');}
 if(method==='PUT'&&path===base+'/settings'){
  let b;try{b=await readBody(request);}catch{return error(400,'invalid_body');}
  const fields=[...switches,'keyword','category','expiry_days'];
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==fields.length||!switches.every(k=>typeof b[k]==='boolean')||!['keyword','category'].every(k=>typeof b[k]==='string'&&b[k].length<=100&&!containsSensitiveData(b[k]))||!Number.isInteger(b.expiry_days)||b.expiry_days<1||b.expiry_days>30)return error(400,'invalid_field');
  if(channels.some(c=>b[c]&&!configured(env,c)))return error(400,'channel_not_configured');
  await db.prepare('UPDATE notification_settings SET '+fields.map(k=>k+'=?').join(',')+' WHERE id=1').bind(...switches.map(k=>Number(b[k])),b.keyword.trim(),b.category.trim(),b.expiry_days).run();
  return json({ok:true});
 }
 return error(404,'not_found');
}
