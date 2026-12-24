export const devices=['iPhone','iPad'];
export const statuses={todo:'待验证',pass:'通过',fail:'失败',na:'不适用'};
export const tasks=[
 ['Safari 进入','错误访问码被拒，正确登录后显示隔离测试。'],
 ['布局与分屏','旋转屏幕、开合导航，检查安全区。iPad 另测半屏和窄分屏。'],
 ['输入与翻页','输入长中文，清空搜索。发现页翻到第 2 页，再筛选模拟公告。'],
 ['管理权限','测试错误令牌、登录和退出。返回后不显示私人内容。'],
 ['私人资料','新建虚构笔记，横滑比较收藏，下载并核对中文。'],
 ['主屏幕安装','添加到主屏幕，从图标冷启动，检查独立窗口。'],
 ['离线与重连','断网切页检查提示和隐私，恢复网络后页面可用。'],
 ['收尾清理','清理模拟笔记和下载副本，退出后台。验收结果另行保存。']
];
export const fields=[
 ['问题标题','text','wide'],
 ['验收设备',devices],['关联项目',tasks.map(t=>t[0])],['浏览器','text'],
 ['设备型号','text'],['系统版本','text'],
 ['打开方式',['Safari','主屏幕','其他']],['显示模式',['竖屏','横屏','iPad 分屏']],
 ['页面','text'],['网络','text'],['出现时间','text','wide'],
 ['复现步骤','textarea','wide'],['预期结果','textarea','wide'],['实际结果','textarea','wide'],
 ['出现频率',['每次','偶发','仅一次']],['影响',['无法继续','有替代办法','仅显示异常']],
 ['补充说明或附件名','textarea','wide']
];

export const empty=()=>({checks:Array(tasks.length*2).fill('todo'),reports:[]});

// v1 stored six pairs of booleans. Account for the old order of privacy
// and notes, and split the combined PWA check. Cleanup is a new item.
export function upgrade(data){
 if(!Array.isArray(data?.checks)||!Array.isArray(data?.reports))throw Error('Invalid checklist');
 if(data.checks.length===16)return data;
 if(data.checks.length!==12)throw Error('Unknown checklist version');
 const checks=empty().checks.map((_,i)=>{
  const old=[0,1,2,4,3,5,5,-1][Math.floor(i/2)];
  return old>=0&&data.checks[old*2+i%2]===true?'pass':'todo';
 });
 return {checks,reports:data.reports.map(({id,values})=>({id,values:complete(values)}))};
}
export const complete=(values={})=>Object.fromEntries(fields.map(([k])=>[k,values[k]??'']));

export function identify(ua,platform,touches){
 const tablet=/iPad/.test(ua)||(/Mac/.test(platform)&&touches>1);
 const device=tablet?'iPad':/iPhone/.test(ua)?'iPhone':'';
 const version=ua.match(/(?:CPU (?:iPhone )?OS|iPhone OS) ([0-9_]+)/)?.[1];
 const browser=[['CriOS','Chrome'],['FxiOS','Firefox'],['EdgiOS','Edge'],['Edg/','Edge'],['Chrome','Chrome'],
  ['Firefox','Firefox'],['Safari','Safari']].find(([key])=>ua.includes(key))?.[1]||'';
 return {device,browser,os:device&&version?(tablet?'iPadOS ':'iOS ')+version.replaceAll('_','.') :''};
}

export const cap=1200;
export const level=(used,max)=>used>=max?'已达上限':used>=max*0.95?'即将耗尽':used>=max*0.8?'用量偏高':'正常';
export function counts(data,i){
 const values=data.checks.filter((_,n)=>n%2===i);
 return Object.fromEntries(Object.keys(statuses).map(k=>[k,values.filter(v=>v===k).length]));
}
const same=(a,b)=>a===b||!!(a&&b&&fields.every(([k])=>a.values[k]===b.values[k]));
const byId=list=>new Map(list.map(r=>[r.id,r]));

// Keep only changed items while a tab is waiting for a successful save.
export function changes(base,local){
 const before=byId(base.reports),after=byId(local.reports);
 return {
  base:{checks:base.checks,reports:base.reports.filter(r=>!same(r,after.get(r.id)))},
  local:{checks:local.checks,reports:local.reports.filter(r=>!same(r,before.get(r.id)))}
 };
}

// Three-way merge. Independent fields commute. A conflicting edit survives
// as a separate report, and a deletion never discards a concurrent edit.
export function merge(base,local,remote){
 const collisions=[];
 const checks=remote.checks.map((v,i)=>{
  const a=base.checks[i],b=local.checks[i];
  if(a===b||v===b)return v;
  if(a!==v)collisions.push({index:i,local:b,remote:v});
  return b;
 });
 const before=byId(base.reports),here=byId(local.reports),out=byId(remote.reports);
 let conflict=false;
 for(const id of new Set([...before.keys(),...here.keys()])){
  const a=before.get(id),b=here.get(id),c=out.get(id);
  if(same(a,b)||same(b,c))continue;
  if(same(a,c)){
   if(b)out.set(id,b);else out.delete(id);
   continue;
  }
  if(a&&b&&c){
   const values={...c.values};
   let overlap=false;
   for(const [key] of fields){
    if(a.values[key]===b.values[key])continue;
    if(a.values[key]!==c.values[key]&&b.values[key]!==c.values[key])overlap=true;
    values[key]=b.values[key];
   }
   if(!overlap){out.set(id,{id,values});continue;}
  }
  conflict=true;
  if(b){
   // Keep the local ID on this page so ongoing input stays in its own form.
   if(c){
    const copy=crypto.randomUUID();
    out.set(copy,{id:copy,values:c.values});
   }
   out.set(id,b);
  }
 }
 return {data:{checks,reports:[...out.values()]},conflict,collisions};
}
