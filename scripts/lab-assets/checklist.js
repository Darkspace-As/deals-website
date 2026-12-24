import {fields,devices,tasks,statuses,empty,merge,changes,complete,identify,upgrade,counts,level} from './checklist-model.js';
import {reportModel,plain,download} from './checklist-export.js';
const $=id=>document.getElementById(id);
const storageKey='radar-lab-checklist-v1',pendingKey='radar-lab-unsaved-v2';
const detected=identify(navigator.userAgent,navigator.platform,navigator.maxTouchPoints);
let token='',base,meta,pending,draft,busy,timer,removed,retries=0,lastRead=0,fresh=false;
let device=detected.device;
const state=text=>$('state').textContent=text;
const warn=text=>$('warning').textContent=text;
const element=(tag,value,parent)=>{
 const item=document.createElement(tag);item.textContent=value;
 parent.append(item);return item;
};
const displayTime=iso=>iso?new Date(iso).toLocaleString('zh-CN',{hour12:false}):'暂无';
const tabs=() => [...$('reports').children];
const boxes=[];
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
  if(hasText(readReport(item))){
   removed={id:item.dataset.id,values:readReport(item)};
   $('undo').hidden=false;
  }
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

function startIssue(column,task){
 const related=tabs().find(el=>{
  const v=readReport(el);
  return task&&v['关联项目']===task&&v['验收设备']===column;
 });
 const values={'验收设备':column,'关联项目':task,'出现时间':displayTime(new Date().toISOString()),
  '问题标题':task?task+'异常':'','设备型号':column};
 if(column===detected.device){
  values['系统版本']=detected.os;
  values['浏览器']=detected.browser;
  values['打开方式']=navigator.standalone||matchMedia('(display-mode: standalone)').matches?'主屏幕':detected.browser==='Safari'?'Safari':'其他';
  values['显示模式']=innerWidth>innerHeight?'横屏':'竖屏';
 }
 for(const old of tabs()){
  if(!hasText(readReport(old)))old.remove();
  else old.open=false;
 }
 const item=related||addReport(values);
 item.open=true;
 update();
 item.querySelector('input').focus();
 item.scrollIntoView({block:'start'});
}
$('add').onclick=()=>startIssue(device,'');
$('undo').onclick=()=>{
 if(!removed)return;
 const existing=tabs().find(el=>el.dataset.id===removed.id);
 if(!existing||JSON.stringify(readReport(existing))!==JSON.stringify(removed.values))
  addReport(removed.values,true,existing?crypto.randomUUID():removed.id);
 removed=null;$('undo').hidden=true;update();
};
for(const [name,detail] of tasks){
 const row=$('steps').insertRow(),th=element('th','',row);th.scope='row';
 element('b',name,th);element('span',detail,th);
 for(const column of devices){
  const box=element('select','',row.insertCell());
  box.setAttribute('aria-label',column+' '+name);
  for(const [key,value] of Object.entries(statuses))box.add(new Option(value,key));
  box.onchange=()=>{
   if(box.value==='fail')startIssue(column,name);
   else update();
  };
  boxes.push(box);
 }
}
function snapshot(){
 return {checks:boxes.map(box=>box.value),reports:tabs().map(el=>({id:el.dataset.id,values:readReport(el)}))};
}
function current(){
 const data=snapshot();
 return {...data,reports:data.reports.filter(r=>hasText(r.values))};
}
const model=()=>reportModel(current(),meta,!!(base&&fresh&&!pending));
const result=()=>plain(model());
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function progress(data){
 $('cards').replaceChildren();
 boxes.forEach(box=>box.dataset.value=box.value);
 const total=data.checks.filter(s=>s!=='todo').length;
 $('progress').textContent='已核对 '+total+' / '+boxes.length;
 for(const [i,name] of devices.entries()){
  const card=element('div','',$('cards')),c=counts(data,i);
  const done=tasks.length-c.todo;
  card.classList.toggle('active',name===device);
  $('steps').parentElement.tHead.rows[0].cells[i+1].classList.toggle('current',name===device);
  element('strong',name+' · '+Math.round(100*done/tasks.length)+'%',card);
  const meter=element('progress','',card);meter.max=tasks.length;meter.value=done;
  meter.setAttribute('aria-label',name+'完成度');
  element('span','通过 '+c.pass+' · 失败 '+c.fail,card);
  element('div','待验 '+c.todo+' · 跳过 '+c.na,card);
 }
}
function update(persist=true){
 const data=snapshot();
 progress(data);
 $('message').textContent='';
 tabs().forEach((item,i)=>{
  const v=data.reports[i].values;
  item.querySelector('summary').textContent=['问题 '+(i+1),v['验收设备'],v['关联项目'],v['问题标题'].trim()].filter(Boolean).join(' · ');
 });
 if(persist){
  if(base){remember();schedule();}
  else try{sessionStorage.setItem(storageKey,JSON.stringify(data));}
  catch{$('storage').textContent='此浏览器无法暂存，离开前请先导出。';}
 }
 $('result').value=$('preview').open?result():'';
}
function render(data){
 boxes.forEach((box,i)=>box.value=data.checks[i]);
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
function pendingCount(){
 if(!pending)return 0;
 return pending.local.checks.filter((v,i)=>pending.base.checks[i]!==v).length+
  new Set([...pending.local.reports,...pending.base.reports].map(r=>r.id)).size;
}
function remember(){
 const data=current(),delta=changes(base,data);
 pending=equal(base.checks,data.checks)&&!delta.local.reports.length&&!delta.base.reports.length?null:delta;
 try{
  if(pending)sessionStorage.setItem(pendingKey,JSON.stringify(pending));
  else sessionStorage.removeItem(pendingKey);
  sessionStorage.removeItem(storageKey);
 }catch{warn('无法暂存未同步的修改。请保持页面打开，先导出副本。');}
 indicators();
}
function editable(on){
 for(const el of document.querySelectorAll('.panels,footer .buttons,#preview,#undo'))el.inert=!on;
 $('clear').hidden=!on||!!base;
}
function indicators(){
 if(!meta)return;
 const {limit,revision,history}=meta;
 $('stamps').replaceChildren();
 for(const [i,name] of devices.entries()){
  const slot=meta.devices[i],card=element('div','',$('stamps'));
  element('strong',name+' · '+(pending?'待上传后确认':slot?.confirmed?'已确认':'未确认'),card);
  element('span',slot?'上次上传 '+displayTime(slot.at):'还没有上传记录',card).className='stamp';
 }
 $('pending').textContent=pending?'本页待上传 '+pendingCount()+' 项':'本页无待上传修改';
 $('ack').disabled=!fresh||!!pending||!device||!!meta.devices[devices.indexOf(device)]?.confirmed||revision>=limit;
 const selected=$('history').value;
 $('history').replaceChildren(new Option('选择历史版本',''));
 for(const item of history)$('history').add(new Option('版本 '+item.revision+' · '+(displayTime(item.savedAt)||''),String(item.revision)));
 if(history.some(h=>String(h.revision)===selected))$('history').value=selected;
 $('restore').disabled=!fresh||!!pending||!device||!history.length||revision>=limit;
 const label=level(revision,limit);
 $('budget').textContent='清单写入剩余 '+(limit-revision)+' / '+limit+' · '+label+(label==='正常'?'':'。请先导出，减少改动。');
 $('budget').classList.toggle('attention',label!=='正常');
 const used=meta.business;
 $('business').hidden=used===null;
 $('business').textContent=used===null?'':'业务接口上次记录 '+used+' / 1200 · '+level(used,1200);
 $('business').classList.toggle('attention',used!==null&&level(used,1200)!=='正常');
}
function showDevice(){
 $('device').value=device;
 $('detected').textContent=device?(detected.device===device?'自动识别，可更改':'手动选择'):'无法自动识别，请选择测试设备';
 progress(snapshot());indicators();
}
$('device').onchange=()=>{
 device=$('device').value;
 showDevice();
 if(pending&&device&&base)schedule();
};
const limits=[['Workers 今日请求',100000],['D1 今日读取行',5000000],['D1 今日写入行',100000],['D1 存储 GB',5]];
for(const [name,max] of limits){
 const label=element('label',name,$('usage'));
 const input=element('input','',label);
 input.type='number';input.min=0;input.step='any';input.placeholder='上限 '+max.toLocaleString();
}
$('usage').oninput=()=>{
 const notes=[];let alert=false;
 [...$('usage').querySelectorAll('input')].forEach((el,i)=>{
  const [name,max]=limits[i],value=el.valueAsNumber;
  if(!(value>=0))return;
  const status=level(value,max);alert||=status!=='正常';
  notes.push(name+' '+Math.floor(100*value/max)+'% · '+status);
 });
 $('limits').textContent=notes.join(' / ');$('limits').classList.toggle('attention',alert);
};
function schedule(){
 clearTimeout(timer);fresh=false;retries=0;
 if(pending&&!device){state('请选择当前设备后同步');return;}
 state(pending?'待上传 '+pendingCount()+' 项，请勿关闭':'本页无待上传修改');
 timer=setTimeout(sync,1400);
}
async function request(body){
 const response=await fetch('/__lab/checklist',{
  method:body?'PUT':'GET',referrerPolicy:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Checklist-Version':'2'},
  body:body?JSON.stringify({...body,device}):undefined,signal:AbortSignal.timeout(12000)
 });
 if(!response.ok&&response.status!==409)throw response.status;
 const data=await response.json();
 if(!data.devices||!data.history)throw 426;
 const used=response.headers.get('x-lab-last-used');
 return {...data,stale:response.status===409,business:used===null?null:Number(used)};
}
function reconcile(from,local,remote){
 const merged=merge(from,local,remote.data);
 for(const {index,local:here,remote:there} of merged.collisions){
  const key=devices[index%2]+' · '+tasks[Math.floor(index/2)][0];
  if(!confirm(key+' 有冲突。确定保留本机“'+statuses[here]+'”？取消则保留云端“'+statuses[there]+'”。'))
   merged.data.checks[index]=there;
 }
 if(merged.conflict)warn('两端修改了同一条问题，已保留不同内容。请核对后移除多余记录。');
 base=remote.data;meta=remote;
 render(merged.data);remember();
}
function lock(){
 clearTimeout(timer);
 token='';$('token').value='';
 editable(false);
 for(const id of ['syncbar','lock','remote','undo'])$(id).hidden=true;
 $('connect').hidden=false;$('intro').hidden=false;$('business').textContent='';
 $('storage').textContent=pending?'仍有待同步修改，请在本标签页重新登录。':'同步已锁定。请重新输入测试管理员令牌。';
 $('message').textContent='';
 $('preview').open=false;
 $('result').value='';
 $('reports').replaceChildren();$('pending').textContent='';$('stamps').replaceChildren();$('history').replaceChildren();
 for(const el of $('usage').querySelectorAll('input'))el.value='';
 $('limits').textContent='';$('budget').textContent='';
 warn('');state('');
 meta=null;base=null;removed=null;fresh=false;
 render(empty());
}
function success(){
 clearTimeout(timer);fresh=true;lastRead=Date.now();retries=0;
 state('已同步 · 版本 '+meta.revision+(meta.devices.every(d=>d?.confirmed)?' · 双端已确认':' · 待确认'));
 indicators();update(false);
 return true;
}
function failure(code){
 if(!token)return false;
 if(base)indicators();
 const message=({
  401:'令牌错误，请重新输入',403:'访问已失效，请刷新并重新登录',426:'清单已升级，请刷新后重试',
  400:'请核对格式，最多 40 条反馈',413:'清单超过容量，请先导出并精简',
  409:'两端正在编辑，请重试',429:'已达保存上限，请导出副本'
 })[code]||'未同步，请联网后重试';
 if(!base||code===401||code===403){
  if(base)lock();
  token='';
  $('storage').textContent=message;
 }else{
  state(message);
  if(code===429)warn('清单写入已用尽。仍可读取云端并导出本页副本。');
  if(pending&&navigator.onLine&&retries<3&&(typeof code!=='number'||code>=500||code===408)){
   const delay=[2500,6000,15000][retries++];
   clearTimeout(timer);timer=setTimeout(sync,delay);
   state('未同步 · 自动重试 '+retries+' / 3');
  }
 }
 return false;
}
async function exchange(){
 clearTimeout(timer);fresh=false;state('正在同步…');
 try{
  if(!base||!pending){
   const remote=await request();
   if(!token)return false;
   if(!base&&pending)reconcile(pending.base,pending.local,remote);
   else reconcile(base||empty(),current(),remote);
   $('connect').hidden=true;$('intro').hidden=true;
   for(const id of ['lock','syncbar','remote'])$(id).hidden=false;
   $('storage').textContent='自动保存。核对后两台设备分别确认，修改会取消确认。未同步时请勿关闭。';
   editable(true);
  }
  if(pending&&!device){state('请选择当前设备后同步');return false;}
  for(let attempt=0;pending&&attempt<4;attempt++){
   const sent=current();
   const remote=await request({revision:meta.revision,data:sent});
   if(!token)return false;
   if(remote.stale)reconcile(base,current(),remote);
   else{
    base=sent;meta=remote;
    remember();
    if(pending){schedule();return false;}
   }
  }
  if(pending)throw 409;
  return success();
 }catch(code){return failure(code);}
}
function sync(){
 if(!token)return Promise.resolve(false);
 if(!busy)busy=exchange().finally(()=>{busy=null;});
 return busy;
}
// Confirm/restore exactly the visible revision. Do not silently retry a
// destructive choice against a more recent snapshot.
async function action(patch){
 if(!token||!base||!device||!fresh||pending||busy)return;
 const version=meta.revision;
 if(!confirm(patch.confirm?'确认本机验收结果已核对并上传？':'恢复版本 '+patch.restore+' 将替换两台设备的当前清单。继续？'))return;
 editable(false);$('remote').inert=true;fresh=false;state('正在核对版本…');
 try{
  busy=request({revision:version,...patch});
  const remote=await busy;
  if(!token)return;
  base=remote.data;meta=remote;
  removed=null;$('undo').hidden=true;
  render(base);remember();success();
  warn(remote.stale?'云端内容有变化，本次操作未执行。请重新核对。':'');
 }catch(code){failure(code);}
 finally{
  busy=null;$('remote').inert=false;
  if(base)editable(true);
 }
}
$('ack').onclick=()=>action({confirm:true});
$('restore').onclick=()=>{
 if(!$('history').value){warn('请先选择要恢复的版本。');return;}
 action({restore:Number($('history').value)});
};
$('connect').onsubmit=async e=>{
 e.preventDefault();
 if(busy)return;
 token=$('token').value.trim();$('token').value='';
 if(!token){$('storage').textContent='请输入测试管理员令牌';return;}
 $('storage').textContent='正在连接测试私库…';
 editable(false);
 const ok=await sync();
 if(!ok&&!base&&!pending)editable(true);
};
$('lock').onclick=async()=>{
 if(busy)await busy.catch(()=>{});
 if(pending&&!await sync()&&!confirm('仍有未保存的修改。退出后请在本标签页重新登录同步。'))return;
 lock();
};
$('refresh').onclick=()=>{retries=0;sync();};
window.addEventListener('offline',()=>{
 if(!base)return;
 fresh=false;indicators();
 state(pending?'离线 · 未同步 '+pendingCount()+' 项，请保留本页':'离线 · 等待联网核对');
});
window.addEventListener('online',()=>{retries=0;sync();});
document.addEventListener('visibilitychange',()=>{
 if(pending||(!document.hidden&&Date.now()-lastRead>3000))sync();
});
window.addEventListener('pagehide',()=>{
 token='';$('token').value='';
 if(base)lock();
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
async function ready(){
 if(!base)return !pending;
 if(busy)await busy.catch(()=>{});
 if(!base)return false;
 if(await sync()){
  if(!meta.devices.every(d=>d?.confirmed))$('message').textContent='尚未双端确认，报告仅含已上传内容。';
  return true;
 }
 return !!base&&confirm('未能确认两端最新进度。仅导出本页副本？');
}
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
const file=()=>download(model(),$('format').value);
$('save').onclick=async()=>{
 if(!await ready())return;
 try{
  const data=file(),link=document.createElement('a');
  link.href=URL.createObjectURL(data);link.download=data.name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  $('message').textContent=model().label+' · 若打开预览，请选“存储到文件”。';
 }catch{fallback();}
};
if(navigator.share&&navigator.canShare){
 $('share').hidden=false;
 $('share').onclick=async()=>{
  if(!await ready())return;
  try{
   const files=[file()];
   if(navigator.canShare({files}))await navigator.share({files});
   else fallback();
  }catch(err){if(err.name!=='AbortError')fallback();}
 };
}
$('reports').addEventListener('input',()=>update());
$('reports').addEventListener('change',()=>update());
$('preview').ontoggle=()=>{$('result').value=$('preview').open?result():'';};
$('clear').onclick=()=>{
 if(base||pending||!confirm('清空当前标签页中的勾选与反馈？已导出的文件会保留。'))return;
 $('reports').replaceChildren();removed=null;$('undo').hidden=true;
 render(empty());
 try{sessionStorage.removeItem(storageKey);}catch{}
 $('message').textContent='已清空本页记录';
};
try{
 const saved=JSON.parse(sessionStorage.getItem(pendingKey));
 if(saved)pending={base:upgrade(saved.base),local:upgrade(saved.local)};
 const stored=JSON.parse(sessionStorage.getItem(storageKey));
 if(stored&&!pending){
  if(stored.checks.length!==16)stored.reports=stored.reports.map((values,i)=>({
   id:stored.ids?.[i]||crypto.randomUUID(),values:complete(values)
  }));
  draft=upgrade(stored);
 }
}catch{warn('无法读取标签页草稿，请检查浏览器的存储权限。');}
render(draft||empty());
if(draft&&tabs().length)tabs().at(-1).open=true;
if(pending){
 editable(false);
 $('storage').textContent='有待同步修改。请重新输入测试管理员令牌以恢复。';
}
showDevice();
