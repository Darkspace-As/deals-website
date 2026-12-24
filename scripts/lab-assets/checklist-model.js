export const fields=[
 ['问题标题','text','wide'],
 ['设备型号','text'],['系统版本','text'],
 ['打开方式',['Safari','主屏幕','其他']],['显示模式',['竖屏','横屏','iPad 分屏']],
 ['页面','text'],['网络','text'],['出现时间','text','wide'],
 ['复现步骤','textarea','wide'],['预期结果','textarea','wide'],['实际结果','textarea','wide'],
 ['出现频率',['每次','偶发','仅一次']],['影响',['无法继续','有替代办法','仅显示异常']],
 ['补充说明或附件名','textarea','wide']
];

export const empty=()=>({checks:Array(12).fill(false),reports:[]});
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
 const checks=remote.checks.map((v,i)=>local.checks[i]===base.checks[i]?v:local.checks[i]);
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
 return {data:{checks,reports:[...out.values()]},conflict};
}
