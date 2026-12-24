// Tab-scoped draft only. No network submission or private API calls.
const $=id=>document.getElementById(id);
const storageKey='radar-lab-checklist-v1';
const devices=['iPhone','iPad'];
const steps=[...$('steps').rows];
const fields=[
 ['问题标题','text','wide'],
 ['设备型号','text'],['系统版本','text'],
 ['打开方式',['Safari','主屏幕','其他']],['显示模式',['竖屏','横屏','iPad 分屏']],
 ['页面','text'],['网络','text'],['出现时间','text','wide'],
 ['复现步骤','textarea','wide'],['预期结果','textarea','wide'],['实际结果','textarea','wide'],
 ['出现频率',['每次','偶发','仅一次']],['影响',['无法继续','有替代办法','仅显示异常']],
 ['补充说明或附件名','textarea','wide']
];
function addReport(values={},open=true){
 const item=document.createElement('details');
 const summary=document.createElement('summary');
 const grid=document.createElement('div');
 grid.className='fields';
 item.open=open;
 item.append(summary,grid);
 for(const [name,type,style] of fields){
  const label=document.createElement('label');
  label.textContent=name;
  if(style)label.className=style;
  const input=document.createElement(Array.isArray(type)?'select':type==='textarea'?'textarea':'input');
  if(Array.isArray(type)){
   input.add(new Option('请选择',''));
   for(const option of type)input.add(new Option(option,option));
  }else{
   input.maxLength=type==='textarea'?3000:120;
   input.autocomplete='off';
  }
  input.name=name;
  input.value=typeof values?.[name]==='string'?values[name]:'';
  label.append(input);grid.append(label);
 }
 const remove=document.createElement('button');
 remove.className='remove wide';remove.textContent='移除这条问题';
 remove.onclick=()=>{
  if(hasText(readReport(item))&&!confirm('移除这条问题？其他记录将保留。'))return;
  item.remove();
  if(!$('reports').childElementCount)addReport();
  update();
 };
 grid.append(remove);
 $('reports').append(item);
 return item;
}
function readReport(item){
 return Object.fromEntries([...item.querySelectorAll('[name]')].map(el=>[el.name,el.value]));
}
const hasText=record=>Object.values(record).some(v=>v.trim());
const boxes=[];
for(const row of steps){
 for(const device of devices){
  const label=document.createElement('label'),box=document.createElement('input');
  box.type='checkbox';
  box.setAttribute('aria-label',device+' '+row.querySelector('b').textContent);
  label.append(box);row.insertCell().append(label);boxes.push(box);
 }
}
const snapshot=()=>({checks:boxes.map(b=>b.checked),reports:[...$('reports').children].map(readReport)});
function result(){
 const {checks,reports}=snapshot();
 const lines=['海外雷达 · RC1 实机验收',new Date().toLocaleString('zh-CN'),'', '验收清单'];
 for(const [i,device] of devices.entries()){
  const count=steps.filter((_,n)=>checks[n*2+i]).length;
  lines.push('',device+' · 已通过 '+count+' / '+steps.length);
  steps.forEach((row,n)=>lines.push((checks[n*2+i]?'[通过] ':'[未勾选] ')+row.querySelector('b').textContent));
 }
 const filled=reports.filter(hasText);
 lines.push('','问题反馈 · '+filled.length+' 条');
 filled.forEach((report,i)=>{
  lines.push('','问题 '+(i+1));
  for(const [name,value] of Object.entries(report))lines.push(name+'：'+(value.trim()||'未填'));
 });
 return lines.join('\r\n');
}
function update(persist=true){
 const data=snapshot(),count=data.checks.filter(Boolean).length;
 $('progress').textContent='已通过 '+count+' / '+boxes.length;
 $('meter').value=count;
 $('message').textContent='';
 [...$('reports').children].forEach((item,i)=>{
  const title=data.reports[i]['问题标题'].trim();
  item.querySelector('summary').textContent='问题 '+(i+1)+(title?' · '+title:'');
 });
 $('result').value=$('preview').open?result():'';
 if(!persist)return;
 try{sessionStorage.setItem(storageKey,JSON.stringify(data));}
 catch{$('storage').textContent='此浏览器无法暂存。请在离开或刷新前先导出。';}
}
let draft;
try{draft=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
boxes.forEach((box,i)=>box.checked=draft?.checks?.[i]===true);
if(Array.isArray(draft?.reports)&&draft.reports.length){
 draft.reports.forEach((entry,i)=>addReport(entry,i===draft.reports.length-1));
}else addReport();
update(false);
$('steps').addEventListener('change',()=>update());
$('reports').addEventListener('input',()=>update());
$('reports').addEventListener('change',()=>update());
$('preview').ontoggle=()=>{$('result').value=$('preview').open?result():'';};
$('add').onclick=()=>{
 for(const old of $('reports').children)old.open=false;
 const item=addReport();
 update();
 item.querySelector('input').focus();
};
$('clear').onclick=()=>{
 if(!confirm('清空当前标签页中的所有勾选与反馈？已导出的文件会保留。'))return;
 for(const box of boxes)box.checked=false;
 $('reports').replaceChildren();addReport();update(false);
 try{sessionStorage.removeItem(storageKey);}catch{}
 $('message').textContent='已清空本页记录';
};
function fallback(){
 $('preview').open=true;
 $('result').value=result();
 $('result').focus();$('result').select();
 $('message').textContent='请长按选中文本并复制';
}
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(result());$('message').textContent='已复制验收结果';}
 catch{fallback();}
};
function makeFile(){
 return new File(['\ufeff',result()],'海外雷达-实机验收-'+Date.now()+'.txt',{type:'text/plain;charset=utf-8'});
}
$('save').onclick=()=>{
 try{
  const file=makeFile(),link=document.createElement('a');
  link.href=URL.createObjectURL(file);link.download=file.name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  $('message').textContent='已请求下载。若打开预览，请选择“存储到文件”。';
 }catch{fallback();}
};
if(navigator.share&&navigator.canShare?.({files:[makeFile()]})){
 $('share').hidden=false;
 $('share').onclick=async()=>{
  try{await navigator.share({files:[makeFile()]});}
  catch(err){if(err.name!=='AbortError')fallback();}
 };
}
// Re-check the access cookie when navigating back to this page.
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
