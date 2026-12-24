/* Only appearance preference is persisted; no credentials or application content. */
(()=>{
 const root=document.documentElement, key='overseas-radar-theme', media=matchMedia('(prefers-color-scheme: dark)');
 let preference='system';
 try{const saved=localStorage.getItem(key);if(['light','dark','system'].includes(saved))preference=saved;}catch{}
 const button=document.getElementById('theme-toggle'), label=document.getElementById('theme-label');
 function apply(){const effective=preference==='system'?(media.matches?'dark':'light'):preference;root.dataset.theme=effective;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',effective==='dark'?'#212121':'#ffffff');if(label)label.textContent=({system:'跟随系统',light:'浅色',dark:'深色'})[preference];if(button)button.setAttribute('aria-label','外观：'+({system:'跟随系统',light:'浅色',dark:'深色'})[preference]+'，点击切换');}
 apply();button?.addEventListener('click',()=>{preference=({system:'light',light:'dark',dark:'system'})[preference];try{localStorage.setItem(key,preference);}catch{}apply();});media.addEventListener?.('change',apply);
 const menu=document.getElementById('workspace-menu'),nav=document.getElementById('workspace-nav');
 function setOpen(open){nav.dataset.open=String(open);menu.setAttribute('aria-expanded',String(open));}
 if(menu&&nav){menu.addEventListener('click',()=>setOpen(nav.dataset.open!=='true'));nav.addEventListener('click',e=>{if(e.target.closest('a'))setOpen(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&nav.dataset.open==='true'){setOpen(false);menu.focus();}});matchMedia('(min-width:861px)').addEventListener?.('change',()=>setOpen(false));}
 document.getElementById('workspace-search')?.addEventListener('submit',e=>{e.preventDefault();document.getElementById('offers')?.scrollIntoView({block:'start'});});
 // Jump links are only exposed after the existing authenticated panel is shown.
 const panel=document.getElementById('panel'),jumps=document.getElementById('workspace-jumps');
 if(panel&&jumps){const sync=()=>{jumps.hidden=panel.hidden;document.querySelector('.workspace-auth')?.classList.toggle('is-connected',!panel.hidden);};sync();new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['hidden']});}
})();

if(typeof navigator!== "undefined" && "serviceWorker" in navigator && window.isSecureContext){navigator.serviceWorker.register("/sw.js").catch(()=>{});}
// All admin credentials are page-local. Never restore an unlocked page from bfcache.
;(()=>{
 if(typeof window==='undefined')return;
 const byId=id=>document.getElementById(id);
 const query=new URLSearchParams();
 const messages={
  unauthorized:'授权失败或已失效，请重新输入管理员令牌',
  admin_not_configured:'管理入口未配置',database_unavailable:'数据库暂不可用',
  already_running:'任务正在执行，请稍后刷新',superseded:'任务已由新执行接管',
  job_failed:'任务失败，请检查系统日志',invalid_field:'请检查输入格式和敏感信息',
  daily_limit:'今日额度已用完',duplicate_or_limit:'记录重复或数量已达上限',
  invalid_term:'关键词格式不正确',channel_not_configured:'渠道尚未配置',
  ai_failed:'模型调用失败',ai_unavailable:'AI 尚未绑定',search_failed:'外部检索失败',
  network:'网络连接中断，请检查网络后重试'
 };
 function error(e){
  return (Object.hasOwn(messages,e.message)?messages[e.message]:null)||(e instanceof TypeError?'请求失败，请检查网络连接':'操作未完成，请检查输入并刷新重试');
 }
 function button(text,fn,disabled=false){
  const b=document.createElement('button');
  b.type='button';b.textContent=text;b.disabled=disabled;b.onclick=fn;return b;
 }
 function pager(target,p,go,withFilter=true,footer=false){
  const bar=document.createElement('div'),label=document.createElement('span');
  bar.className=footer?'list-footer':'list-pages';
  label.textContent='共 '+p.total+' 条 · 本页 '+p.count+' 条 · '+p.number+' / '+Math.max(1,Math.ceil(p.total/p.size));
  bar.append(label,button('上一页',()=>go(p.number-1,p.term),p.number<=1),
   button('下一页',()=>go(p.number+1,p.term),p.number*p.size>=p.total));
  if(withFilter){
   const input=document.createElement('input');
   input.type='search';input.maxLength=100;input.placeholder='筛选全部记录';input.value=p.term;
   input.setAttribute('aria-label','筛选全部记录');
   input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();go(1,input.value);}};
   bar.append(input,button('筛选',()=>go(1,input.value)));
  }
  if(footer)target.append(bar);else target.prepend(bar);
 }
 function render(pages,reload){
  for(const [key,p] of Object.entries(pages)){
   const target=byId(key);
   if(!target)continue;
   const go=(page,term)=>{
    query.set(key+'Page',page);query.set(key+'Filter',term);
    reload(target);
   };
   if(key==='documents'){
    const input=byId('filter');
    byId('apply-filter').onclick=()=>go(1,input.value);
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();input.blur();go(1,input.value);}};
   }
   pager(target,p,go,key!=='documents');
   if(p.total>p.size)pager(target,p,go,false,true);
  }
 }
 function coverage(s){
  const next=!s.enabled?'暂停':!s.next_check||s.next_check*1000<=Date.now()?'已到期':new Date(s.next_check*1000).toLocaleString('zh-CN');
  const range=s.window_end?new Date(s.window_end*1000).toISOString().slice(0,10):null;
  const progress=s.term?(range?' · 截至 '+range+' 的 30 日窗口 · 已扫描 '+s.scanned+' / '+(s.available??'未知')+' · 跳过 '+s.skipped+(s.page>1?' · 待续第 '+s.page+' 页 · 剩余 '+(s.available===null?'未知':Math.max(0,s.available-s.scanned))+' 项':' · 已到末页'):' · 暂无覆盖记录'):(s.kind==='rss'?' · 每次至多 20 项':' · 页面指纹');
  return '上次成功 '+(s.last_success?s.last_success+' UTC':'暂无')+' · 下次检查 '+next+' · 连续失败 '+s.failures+' · 待审核 '+s.pending+progress;
 }
 function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
 }
 window.RadarUI={query,render,pager,error,coverage,download};
 if(location.hostname==='127.0.0.1'||location.hostname==='localhost'){
  const label=document.querySelector('.workspace-kicker,.hero .eyebrow');
  if(label)label.textContent='海外雷达 / 本地测试 · 模拟服务';
 }
 const panel=byId('panel'),auth=document.querySelector('.workspace-auth');
 if(panel&&auth){
  const sync=()=>{
   auth.classList.toggle('is-connected',!panel.hidden);
   byId('login').hidden=!panel.hidden;
   auth.querySelector('h2').textContent=panel.hidden?'登录工作区':'已连接管理后台';
   if(panel.hidden)for(const key of [...query.keys()])query.delete(key);
  };
  sync();new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['hidden']});
 }
 window.addEventListener('pagehide',()=>{
  if(byId('token'))byId('token').value='';
  if(panel)panel.hidden=true;
  if(byId('admin-panel'))byId('admin-panel').hidden=true;
 });
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
 const nav=byId('workspace-nav'),menu=byId('workspace-menu');
 document.addEventListener('click',e=>{
  if(nav?.dataset.open==='true'&&!nav.contains(e.target)&&!menu?.contains(e.target))menu?.click();
 });
 const notice=document.createElement('div');
 notice.className='network-notice';notice.setAttribute('role','status');notice.hidden=true;
 document.body.append(notice);
 function network(){
  notice.hidden=navigator.onLine;
  notice.textContent='网络已断开，未保存的输入请暂时保留。';
 }
 window.addEventListener('online',network);window.addEventListener('offline',network);network();
})();
