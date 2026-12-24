import {lists} from './pages.js';
// Fixed, reviewed origins only; no arbitrary outbound user URLs, redirects, or credentials.
export const SOURCES = Object.freeze({
 'chase-checking': {url:'https://www.chase.com/personal/checking/total-checking',kind:'page',marker:'Total Checking'},
 'visible-esim': {url:'https://www.visible.com/m/unbox/new-member/esim',kind:'page',marker:'eSIM'},
 'irs-itin': {url:'https://www.irs.gov/taxtopics/tc857',kind:'page',marker:'ITIN'},

 'fed-banking': {url:'https://www.federalreserve.gov/feeds/press_bcreg.xml',kind:'rss'},
 'irs-news': {url:'https://www.irs.gov/newsroom',kind:'page'},
 'fed-all': {url:'https://www.federalreserve.gov/feeds/press_all.xml',kind:'rss'},
 'cfpb-news': {url:'https://www.consumerfinance.gov/about-us/newsroom/',kind:'page'},
 'chase-offer': {url:'https://www.chase.com/personal/offers/chase-total-checking-account-offer',kind:'page'},
 'visible-deals': {url:'https://www.visible.com/m/deals',kind:'page'},
 'visible-trial': {url:'https://www.visible.com/m/legal/free-trial-terms',kind:'page'},
 'chase-secure': {url:'https://account.chase.com/consumer/banking/secure',kind:'page'}
});
const MAX_BYTES=1024*1024, INTERVAL=6*3600, RETRY=3600;
export function allowedSource(source) {
 const known=Object.hasOwn(SOURCES,source.id)?SOURCES[source.id]:null;
 return !!known && known.url===source.url && known.kind===source.kind;
}
export function safeLink(value, base) {
 try {
  const u=new URL(value,base), origin=new URL(base).origin;
  if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.port) return null;
  u.hash=''; u.search='';
  return u.href.length<=2048?u.href:null;
 } catch {return null;}
}
function clean(s) {
 return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ')
 .replace(/&(?:amp|lt|gt|quot|apos|#39|#160);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&#160;':' '})[x])
 .replace(/\s+/g,' ').trim();
}
export function parseFeed(xml,base) {
 if(/<!DOCTYPE|<!ENTITY/i.test(xml)||!/<rss[\s>]/i.test(xml)) throw new Error('invalid_feed');
 const result=[], seen=new Set();
 for(const match of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
  const item=match[1], title=clean(item.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i)?.[1]||'').slice(0,240);
  const url=safeLink(clean(item.match(/<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i)?.[1]||''),base);
  if(!title||!url||url===base||seen.has(url)) continue;
  seen.add(url);result.push({title,url});if(result.length>=20)break;
 }
 return result;
}
export function pageText(html) {
 return clean(html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' '));
}
async function digest(value) {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
}
async function fetchLimited(source,fetcher) {
 if(!allowedSource(source)) throw new Error('source_not_allowed');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try {
  const response=await fetcher(source.url,{redirect:'manual',signal:controller.signal,headers:{'User-Agent':'OverseasRadar/1.0 (public feed and page change monitor)','Accept':source.kind==='rss'?'application/rss+xml, application/xml, text/xml':'text/html'}});
  if(!response.ok) throw new Error('http_'+response.status);
  const type=response.headers.get('content-type')||'';
  if(source.kind==='rss'?!/xml|rss/i.test(type):!/text\/html/i.test(type)) throw new Error('unexpected_content_type');
  if(Number(response.headers.get('content-length'))>MAX_BYTES||!response.body) throw new Error('response_too_large');
  const reader=response.body.getReader(),decoder=new TextDecoder();let total=0,body='';
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BYTES){await reader.cancel();throw new Error('response_too_large');}body+=decoder.decode(value,{stream:true});}
  return body+decoder.decode();
 } finally {clearTimeout(timer);}
}
export async function runRadar(db,fetcher=fetch,now=Math.floor(Date.now()/1000),owns=()=>true) {
 const {results}=await db.prepare('SELECT * FROM radar_sources WHERE enabled=1 AND next_check<=? ORDER BY next_check,id LIMIT 3').bind(now).all();
 const report=[];
 for(const source of results){
  const claim=await db.prepare('UPDATE radar_sources SET next_check=? WHERE id=? AND enabled=1 AND next_check<=?').bind(now+600,source.id,now).run();
  if(!claim.meta?.changes)continue;
  try {
   const body=await fetchLimited(source,fetcher);let hash=source.last_hash,items=[];
   if(source.kind==='rss')items=await Promise.all(parseFeed(body,source.url).map(async x=>({...x,fingerprint:await digest(x.url)})));
   else {
    const content=pageText(body);if(content.length<100)throw new Error('page_too_short');
    const marker=SOURCES[source.id].marker;
    if(marker&&!content.toLowerCase().includes(marker.toLowerCase()))throw Error('missing_marker');
    hash=await digest(content);
    if((source.last_hash&&source.last_hash!==hash)||(!source.last_hash&&/^(chase|visible)-/.test(source.id)))items=[{title:source.name+(source.last_hash?'：页面内容发生变化，待人工核验':'：首次监控，待人工核验'),url:source.url,fingerprint:hash}];
   }
   if(!await owns())break;
   let count=0;
   if(items.length){
    const r=await db.prepare('INSERT OR IGNORE INTO radar_items(id,source_id,title,url,fingerprint) VALUES '+items.map(()=>'(?,?,?,?,?)').join(',')).bind(...items.flatMap(item=>[crypto.randomUUID(),source.id,item.title,item.url,item.fingerprint])).run();
    count=r.meta?.changes||0;
   }
   await db.batch([db.prepare('UPDATE radar_sources SET last_hash=?,last_checked=CURRENT_TIMESTAMP,failures=0,next_check=? WHERE id=? AND next_check=?').bind(hash,now+INTERVAL,source.id,now+600),db.prepare("INSERT INTO radar_runs(source_id,outcome,item_count) VALUES (?,'ok',?)").bind(source.id,count)]);
   report.push({id:source.id,outcome:'ok',count});
  } catch(e) {
   if(!await owns())break;
   const code=/^(http_\d{3}|source_not_allowed|invalid_feed|unexpected_content_type|response_too_large|missing_marker|page_too_short)$/.test(e.message)?e.message:'fetch_or_processing_failed';
   await db.batch([db.prepare('UPDATE radar_sources SET next_check=?,last_checked=CURRENT_TIMESTAMP,failures=failures+1 WHERE id=? AND next_check=?').bind(now+Math.min(86400,RETRY*2**Math.min(source.failures||0,5)),source.id,now+600),db.prepare('INSERT INTO radar_runs(source_id,outcome) VALUES (?,?)').bind(source.id,code)]);
   report.push({id:source.id,outcome:code,count:0});
  }
 }
 return report;
}
export async function radarApi(request,env,{run,authorized,json,error,readBody}) {
 if(!await authorized(request,env))return error(env.ADMIN_TOKEN?401:403,env.ADMIN_TOKEN?'unauthorized':'admin_not_configured');
 if(!env.DB)return error(503,'database_unavailable');
 const path=new URL(request.url).pathname,method=request.method,db=env.DB;
 const {page,pages,params}=lists(request,db);
 if(method==='GET'&&path==='/api/admin/radar'){
  const [sources,items,runs]=await Promise.all([
   db.prepare('SELECT id,name,url,kind,enabled,next_check,last_checked,failures,(SELECT created_at FROM radar_runs WHERE source_id=s.id AND outcome=\'ok\' ORDER BY id DESC LIMIT 1) last_success,(SELECT count(*) FROM radar_items WHERE source_id=s.id AND status=\'pending\') pending FROM radar_sources s ORDER BY id').all(),
   page('items',"SELECT * FROM radar_items","status='pending' DESC,detected_at DESC,id",['title', 'source_id', 'status']),
   page('runs','SELECT * FROM radar_runs','id DESC',['source_id', 'outcome'])]);
  return json({pages,sources:sources.results,items:items.results,runs:runs.results});
 }
 if(method==='POST'&&path==='/api/admin/radar/run')return run('radar');
 const source=path.match(/^\/api\/admin\/radar\/sources\/([a-z-]+)$/),item=path.match(/^\/api\/admin\/radar\/items\/([a-f0-9-]{36})$/);
 if(method==='PUT'&&(source||item)){
  let body;try{body=await readBody(request);}catch{return error(400,'invalid_body');}
  if(!body||typeof body!=='object'||Object.keys(body).length!==1)return error(400,'invalid_body');
  let r;
  if(source&&typeof body.enabled==='boolean'&&Object.hasOwn(SOURCES,source[1]))r=await db.prepare('UPDATE radar_sources SET enabled=? WHERE id=?').bind(Number(body.enabled),source[1]).run();
  else if(item&&['reviewed','dismissed','pending'].includes(body.status))r=await db.prepare("UPDATE radar_items SET status=?,reviewed_at=CASE WHEN ?='pending' THEN NULL ELSE CURRENT_TIMESTAMP END WHERE id=?").bind(body.status,body.status,item[1]).run();
  else return error(400,'invalid_field');
  return r.meta?.changes?json({ok:true}):error(404,'not_found');
 }
 return error(404,'not_found');
}
