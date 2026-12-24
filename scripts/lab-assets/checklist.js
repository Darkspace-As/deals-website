import {fields,empty,merge,changes} from './checklist-model.js';
const $=id=>document.getElementById(id);
const storageKey='radar-lab-checklist-v1';
const devices=['iPhone','iPad'];
const steps=[...$('steps').rows];
function addReport(values={},open=true,id=crypto.randomUUID()){
 const item=document.createElement('details');
 const summary=document.createElement('summary');
 const grid=document.createElement('div');
 grid.className='fields';
 item.dataset.id=id;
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
  if(hasText(readReport(item))&&!confirm('移除这条问题？开启同步时，两台设备都会移除。'))return;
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
 const lines=['海外雷达 · RC1 实机验收',exportLabel(),new Date().toLocaleString('zh-CN'),'', '验收清单'];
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
 if(base){
  remember();
  schedule();
  if($('preview').open)$('result').value=result();
  return;
 }
 try{sessionStorage.setItem(storageKey,JSON.stringify({...data,ids:[...$('reports').children].map(r=>r.dataset.id)}));}
 catch{$('storage').textContent='此浏览器无法暂存。请在离开或刷新前先导出。';}
}
const pendingKey='radar-lab-unsaved-v2';
let draft,pending,base,token='',busy,timer,revision=0;
try{pending=JSON.parse(sessionStorage.getItem(pendingKey));}catch{}
try{draft=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
boxes.forEach((box,i)=>box.checked=draft?.checks?.[i]===true);
if(Array.isArray(draft?.reports)&&draft.reports.length){
 draft.reports.forEach((entry,i)=>addReport(entry,i===draft.reports.length-1,draft.ids?.[i]));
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
 if(!await ready())return;
 try{await navigator.clipboard.writeText(result());$('message').textContent='已复制验收结果';}
 catch{fallback();}
};
function makeFile(){
 return new File(['\ufeff',result()],'海外雷达-实机验收-'+Date.now()+'.txt',{type:'text/plain;charset=utf-8'});
}
$('save').onclick=async()=>{
 if(!await ready())return;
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
  if(!await ready())return;
  try{await navigator.share({files:[makeFile()]});}
  catch(err){if(err.name!=='AbortError')fallback();}
 };
}
// Re-check the access cookie when navigating back to this page.
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});

function current(){
 return {checks:boxes.map(box=>box.checked),reports:[...$('reports').children]
  .map(el=>({id:el.dataset.id,values:readReport(el)})).filter(r=>hasText(r.values))};
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function render(data){
 boxes.forEach((box,i)=>box.checked=data.checks[i]);
 const items=new Map([...$('reports').children].map(item=>[item.dataset.id,item]));
 for(const item of items.values()){
  if(!data.reports.some(r=>r.id===item.dataset.id)&&hasText(readReport(item)))item.remove();
 }
 for(const {id,values} of data.reports){
  const item=items.get(id);
  if(!item)addReport(values,false,id);
  else for(const el of item.querySelectorAll('[name]'))if(el.value!==values[el.name])el.value=values[el.name];
 }
 // Keep an active blank form, but avoid accumulating empty placeholders.
 if(data.reports.length)for(const item of items.values()){
  if(!hasText(readReport(item))&&!item.contains(document.activeElement))item.remove();
 }
 if(!$('reports').childElementCount)addReport();
 update(false);
}
function remember(){
 const data=current();
 const delta=changes(base,data);
 pending=equal(base.checks,data.checks)&&!delta.local.reports.length&&!delta.base.reports.length?null:delta;
 try{
  if(pending)sessionStorage.setItem(pendingKey,JSON.stringify(pending));
  else sessionStorage.removeItem(pendingKey);
  sessionStorage.removeItem(storageKey);
 }catch{$('warning').textContent='无法暂存未同步的修改。请保持页面打开，先导出副本。';}
}
function editable(on){
 for(const el of document.querySelectorAll('.panels,footer .buttons,#preview'))el.inert=!on;
 $('clear').hidden=!on||!!base;
}
if(pending){
 editable(false);
 $('storage').textContent='有待同步修改。请重新输入测试管理员令牌以恢复。';
}
let fresh=false,lastRead=0;
const state=text=>$('state').textContent=text;
function exportLabel(){
 return base&&fresh&&!pending?'合并结果 · 版本 '+revision:'本页副本 · 未核对另一台设备';
}
function schedule(){
 clearTimeout(timer);
 fresh=false;
 state('待同步，请勿关闭');
 timer=setTimeout(sync,1400);
}
async function request(body){
 const response=await fetch('/__lab/checklist',{
  method:body?'PUT':'GET',referrerPolicy:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)
 });
 if(!response.ok&&response.status!==409)throw response.status;
 return response.json();
}
function reconcile(from,local,remote){
 const merged=merge(from,local,remote.data);
 if(merged.conflict)$('warning').textContent='两端修改了同一条问题，已保留不同内容。请核对后移除多余记录。';
 base=remote.data;
 revision=remote.revision;
 render(merged.data);
 remember();
}
function lock(){
 clearTimeout(timer);
 token='';
 $('token').value='';
 editable(false);
 $('syncbar').hidden=true;
 $('lock').hidden=true;
 $('connect').hidden=false;
 $('storage').textContent='同步已锁定。请重新输入测试管理员令牌。';
 $('message').textContent='';
 $('preview').open=false;
 $('result').value='';
 $('reports').replaceChildren();
 $('warning').textContent='';
 boxes.forEach(b=>b.checked=false);
 addReport();
 base=null;fresh=false;
 update(false);
}
async function exchange(){
 clearTimeout(timer);
 fresh=false;
 state('正在同步…');
 try{
  if(!base||!pending){
   const remote=await request();
   if(!token)return false;
   // Old tab drafts have no cloud baseline. Only import positive checks
   // and filled reports. A recovered delta is unlocked after authentication.
   if(!base&&pending)reconcile(pending.base,pending.local,remote);
   else reconcile(base||empty(),current(),remote);
   $('connect').hidden=true;
   $('lock').hidden=false;
   $('syncbar').hidden=false;
   $('storage').textContent='修改后自动保存。返回页面或导出时更新。刷新后需重新输入令牌。未同步时请勿关闭标签页。';
   editable(true);
  }
  for(let attempt=0;pending&&attempt<4;attempt++){
   const sent=current();
   const remote=await request({revision,data:sent});
   if(!token)return false;
   if(remote.data)reconcile(base,current(),remote);
   else{
    // Input may have changed while the server acknowledged this version.
    base=sent;
    revision=remote.revision;
    remember();
    if(pending){schedule();return false;}
   }
  }
  if(pending)throw 409;
  clearTimeout(timer);
  fresh=true;lastRead=Date.now();
  state('已同步 · 版本 '+revision);
  update(false);
  return true;
 }catch(code){
  if(!token)return false;
  const message=({
   401:'令牌错误，请重新输入',403:'访问已失效，请刷新并重新登录',
   400:'请核对格式，最多 40 条反馈',413:'清单超过容量，请先导出并精简',
   409:'两端正在编辑，请重试',429:'已达保存上限，请导出副本'
  })[code]||'未同步，请联网后重试';
  if(!base||code===401||code===403){
   if(base)lock();
   token='';
   $('storage').textContent=message;
  }else state(message);
  return false;
 }
}
function sync(){
 if(!token)return Promise.resolve(false);
 if(!busy)busy=exchange().finally(()=>{busy=null;});
 return busy;
}
$('connect').onsubmit=async e=>{
 e.preventDefault();
 if(busy)return;
 token=$('token').value.trim();
 $('token').value='';
 if(!token){$('storage').textContent='请输入测试管理员令牌';return;}
 $('storage').textContent='正在连接测试私库…';
 editable(false);
 const ok=await sync();
 if(!ok&&!base&&!pending)editable(true);
};
$('lock').onclick=async()=>{
 if(pending&&!await sync()&&!confirm('仍有未保存的修改。退出后请在本标签页重新登录同步。'))return;
 if(busy)await busy;
 lock();
};
$('refresh').onclick=sync;
window.addEventListener('online',sync);
document.addEventListener('visibilitychange',()=>{
 if(pending||(!document.hidden&&Date.now()-lastRead>3000))sync();
});
window.addEventListener('pagehide',()=>{
 token='';
 $('token').value='';
 if(base)lock();
});
async function ready(){
 if(!base)return !pending;
 if(busy)await busy;
 if(!base)return false;
 if(await sync())return true;
 return !!base&&confirm('未能确认两端最新进度。仅导出本页副本？');
}
