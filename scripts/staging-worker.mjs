// Only used by the isolated test configuration. No scheduled export or live integrations.
import worker,{tokenMatches,scheduledJobName} from '../src/index.js';
import {checklist} from './lab-checklist.mjs';
import {bindings} from './sandbox.mjs';

const cookie='__Host-radar-lab';
const headers={'cache-control':'no-store','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer'};
// Explicit opt-in for an existing lab. The owner closes it after both devices
// have been tested. Unknown settings and expired timestamps must fail closed.
function withinTestWindow(until){
 if(until==='device-acceptance')return true;
 if(typeof until!=='string'||!/^\d+$/.test(until))return false;
 const deadline=Number(until);
 return Number.isSafeInteger(deadline)&&deadline>Date.now();
}
// Advisory snapshot from an existing API response, never an authorization
// or quota input. Avoid a second query (and any public DB access on sync).
const usageCookie=used=>'__Host-lab-usage='+used+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800';
const reject=status=>new Response(null,{status,headers});
const login=checklist=>new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>海外雷达 · 隔离测试</title>
<style>body{font:16px/1.6 system-ui;max-width:26rem;margin:12vh auto;padding:1.25rem;color:#222}
input,button{display:block;font:inherit;width:100%;box-sizing:border-box;border:1px solid #888;border-radius:12px;padding:12px;margin:8px 0 20px}
button{background:#222;color:white}p{color:#555}</style>
<h1>海外雷达 · 隔离测试</h1><p>仅使用虚构资料。外部服务均为模拟，切勿输入真实个人信息。</p>
<form method="post" action="/__lab/access${checklist?'?next=checklist':''}"><label>测试访问码<input name="code" type="password" autocomplete="off" maxlength="80" required></label><button>进入测试站</button></form></html>`,
 {headers:{...headers,'referrer-policy':'same-origin','content-type':'text/html;charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});

export async function replay(minute,env){
 const event={cron:'7,17,27,37,47 * * * *',scheduledTime:Date.UTC(2026,0,1,0,minute)};
 const job=scheduledJobName(event);
 if(!job)return reject(400);
 const tasks=[];
 await worker.scheduled(event,env,{waitUntil:p=>tasks.push(p)});
 await Promise.all(tasks);
 const run=await env.DB.prepare('SELECT executions,outcome FROM system_jobs WHERE job=?').bind(job).first();
 return Response.json({job,...run},{headers});
}
function labBindings(env){
 const mock=bindings(env);
 mock.ADMIN_TOKEN=env.LAB_ADMIN;
 return mock;
}
export default {
 async fetch(request,env){
  const u=new URL(request.url),p=u.pathname;
  if(!env.LAB_HOST||u.host!==env.LAB_HOST||u.protocol!=='https:'||
    ![env.LAB_ACCESS,env.LAB_ADMIN].every(s=>/^[a-zA-Z0-9_-]{40,64}$/.test(s))||
    env.LAB_ACCESS===env.LAB_ADMIN||!withinTestWindow(env.LAB_UNTIL))return reject(403);
  if(request.method!=='GET'&&request.method!=='HEAD'&&request.headers.get('origin')&&
   request.headers.get('origin')!==u.origin)return reject(403);
  if(p==='/__lab/access'&&request.method==='POST'){
   if(request.headers.get('origin')!==u.origin||!/^application\/x-www-form-urlencoded\b/.test(request.headers.get('content-type')||'')||
    !(Number(request.headers.get('content-length'))>0&&Number(request.headers.get('content-length'))<200))return reject(403);
   const code=new URLSearchParams(await request.text()).get('code');
   if(!await tokenMatches(code,env.LAB_ACCESS))return reject(403);
   return new Response(null,{status:303,headers:{...headers,location:u.searchParams.get('next')==='checklist'?'/checklist':'/',
    'set-cookie':cookie+'='+code+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'}});
  }
  const manifest=['/manifest.webmanifest','/icon-192.png','/icon-512.png','/radar-icon.svg'].includes(p)&&request.method==='GET';
  const pass=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1);
  if(!manifest&&!await tokenMatches(pass,env.LAB_ACCESS)){
   if(request.method==='GET'&&request.headers.get('accept')?.includes('text/html')&&!p.startsWith('/api/'))return login(['/checklist','/checklist/','/checklist.html'].includes(p));
   return reject(403);
  }
  if(p==='/__lab/checklist'){
   if(!await tokenMatches(request.headers.get('authorization'),'Bearer '+env.LAB_ADMIN))return reject(401);
   if(request.method==='PUT'&&request.headers.get('origin')!==u.origin)return reject(403);
   const used=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-lab-usage=(\d{1,4})(?:;|$)/)?.[1];
   const syncHeaders=used&&Number(used)<=1200?{...headers,'x-lab-last-used':used}:headers;
   try{return await checklist(request,env.PRIVATE_DB,syncHeaders);}
   catch{return reject(503);}
  }
  if(p.startsWith('/api/')||p.startsWith('/__lab/')){
   if(p.startsWith('/__lab/')&&(!await tokenMatches(request.headers.get('authorization'),'Bearer '+env.LAB_ADMIN)||
     request.method!=='POST'||!/^\/__lab\/tick\/(7|17|27|37|47)$/.test(p)))return reject(403);
   const slot=await env.DB.prepare('UPDATE lab_budget SET used=used+1 WHERE id=1 AND used<1200 RETURNING used').first();
   if(!slot)return new Response(null,{status:429,headers:{...headers,'set-cookie':usageCookie(1200)}});
   const mock=labBindings(env);
   const result=p.startsWith('/__lab/')?await replay(Number(p.split('/').pop()),mock):await worker.fetch(request,mock);
   const h=new Headers(result.headers);
   for(const [k,v] of Object.entries(headers))h.set(k,v);
   h.set('x-lab-used',String(slot.used));
   h.append('set-cookie',usageCookie(slot.used));
   return new Response(result.body,{status:result.status,headers:h});
  }
  const asset=await env.ASSETS.fetch(request);
  const h=new Headers(asset.headers);
  h.set('x-robots-tag','noindex, nofollow');
  if(p.startsWith('/checklist'))h.set('cache-control','no-store');
  if(h.get('content-type')?.includes('text/html')){
   h.set('cache-control','no-store');h.delete('etag');h.delete('content-length');
   const html=(await asset.text()).replace(/<span class="workspace-title">[^<]*/,'<span class="workspace-title">隔离测试')
    .replace(/<title>/,'<title>【模拟】')
    .replace('<div class="hero-actions">','<div class="hero-actions"><a class="button" href="/checklist">实机验收与反馈</a> ');
   return new Response(html,{status:asset.status,headers:h});
  }
  return new Response(asset.body,{status:asset.status,headers:h});
 }
};
