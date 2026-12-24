import {devices,statuses,tasks,counts} from './checklist-model.js';

const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function reportModel(data,meta,verified){
 const confirmed=verified&&meta.devices.every(d=>d?.confirmed);
 const label=verified?'合并结果 · 版本 '+meta.revision+(confirmed?' · 双端已确认':' · 尚未双端确认'):'本页副本 · 未核对另一台设备';
 const summary=devices.map((device,i)=>{
  const last=meta?.devices[i],count=counts(data,i);
  return {device,completed:tasks.length-count.todo,total:tasks.length,...count,
   lastUpload:last?.at??null,confirmed:!!(verified&&last?.confirmed),
   items:tasks.map(([name],n)=>({name,status:statuses[data.checks[n*2+i]]}))};
 });
 const issues=data.reports.map(r=>r.values);
 const impact={};
 for(const v of issues){
  const k=v['影响']||'未分级';
  impact[k]=(impact[k]||0)+1;
 }
 return {title:'海外雷达 · RC1 实机验收',schema:2,createdAt:new Date().toISOString(),label,
  revision:meta?.revision??null,summary,impact,issues};
}
const stats=s=>s.device+' · 完成 '+s.completed+' / '+s.total+' · 通过 '+s.pass+' · 失败 '+s.fail+' · 待验证 '+s.todo+' · 不适用 '+s.na;
const upload=s=>'最近上传 '+(s.lastUpload||'暂无')+' · '+(s.confirmed?'已确认':'未确认');
const headline=r=>'问题反馈 · '+r.issues.length+' 条 '+Object.entries(r.impact).map(([key,value])=>key+' '+value).join(' / ');
export function plain(r){
 const lines=[r.title,r.label,r.createdAt];
 for(const s of r.summary)lines.push('',stats(s),upload(s),...s.items.map(t=>'['+t.status+'] '+t.name));
 lines.push('',headline(r));
 r.issues.forEach((v,i)=>lines.push('','问题 '+(i+1),...Object.entries(v).map(([k,v])=>k+'：'+(v.trim()||'未填'))));
 return lines.join('\r\n');
}
export function html(r){
 const heading=s=>'<h2>'+escape(s)+'</h2>';
 const info=s=>'<p>'+escape(s)+'</p>';
 const row=(a,b)=>'<tr><th>'+escape(a)+'</th><td>'+escape(b)+'</td></tr>';
 return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
  '<title>'+escape(r.title)+'</title><style>body{max-width:54rem;padding:1rem;margin:auto;font:16px/1.6 system-ui;color:#222;overflow-wrap:anywhere}h1{font-size:1.6rem}h2{margin-top:2rem;font-size:1.1rem}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;border-bottom:1px solid #ccc;padding:.5rem;white-space:pre-wrap}th{width:32%}tr{break-inside:avoid}</style>'+
  '<h1>'+escape(r.title)+'</h1>'+info(r.label)+info(r.createdAt)+
  r.summary.map(s=>heading(stats(s))+info(upload(s))+'<table>'+s.items.map(t=>row(t.name,t.status)).join('')+'</table>').join('')+
  heading(headline(r))+r.issues.map((v,i)=>heading('问题 '+(i+1))+'<table>'+Object.entries(v).map(([k,v])=>row(k,v||'未填')).join('')+'</table>').join('')+'</html>';
}
export function download(report,format){
 const options={TXT:['text/plain',plain],HTML:['text/html',html],JSON:['application/json',r=>JSON.stringify(r,null,2)]};
 const [mime,render]=options[format];
 return new File([format==='JSON'?'':'\ufeff',render(report)],'海外雷达-实机验收-'+Date.now()+'.'+format.toLowerCase(),{type:mime+';charset=utf-8'});
}
