const TRACKING=['interested','research','preparing','done','paused'];
const tables={record:'records',radar:'radar_items',discovery:'discovery_documents'};
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v);
const owns=(o,k)=>Object.hasOwn(o,k);
function safeText(value,max,blocked,empty=false){
 return typeof value==='string'&&new TextEncoder().encode(value).length<=max&&(empty||value.trim().length>0)&&!/\u0000/.test(value)&&!blocked(value);
}
export function markdownText(value){
 return String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\\x60*_[\]~|!#]/g,'\\$&').replace(/\r\n?/g,'\n');
}
export function makeMarkdown(data){
 const lines=['# Overseas Radar 私人资源导出','','> 私人文件，请勿公开分享。',''];
 for(const f of data.folders){
  lines.push('## '+markdownText(f.name).replace(/\n/g,' '),'');
  for(const b of data.bookmarks.filter(b=>b.folder_id===f.id)){
   lines.push('### '+markdownText(b.title).replace(/\n/g,' '),'','- 追踪状态：'+b.tracking,'- 原始来源：'+markdownText(b.url),'- 收藏时金额：'+markdownText(b.amount||'未知'),'- 收藏时条件：'+markdownText(b.details||'未知'),'','个人备注：','',markdownText(b.note),'');
  }
 }
 lines.push('## 私人笔记','');
 for(const n of data.notes)lines.push('### '+markdownText(n.title).replace(/\n/g,' '),'',markdownText(n.body),'');
 return lines.join('\n');
}
async function lookup(db,kind,id){
 if(!owns(tables,kind)||!validId(id))return null;
 if(kind==='record')return db.prepare('SELECT id,title,source_url AS url,amount,details FROM records WHERE id=? AND archived_at IS NULL').bind(id).first();
 return db.prepare('SELECT id,title,url,NULL AS amount,NULL AS details FROM '+tables[kind]+" WHERE id=? AND status<>'dismissed'").bind(id).first();
}
async function readAll(db){
 const [folders,bookmarks,notes,searches]=await Promise.all([
  db.prepare('SELECT * FROM private_folders ORDER BY name').all(),
  db.prepare('SELECT * FROM private_bookmarks ORDER BY updated_at DESC,id').all(),
  db.prepare('SELECT * FROM private_notes ORDER BY updated_at DESC,id').all(),
  db.prepare('SELECT * FROM private_searches ORDER BY created_at DESC,id LIMIT 100').all()]);
 return {folders:folders.results,bookmarks:bookmarks.results,notes:notes.results,searches:searches.results};
}
export async function personalApi(request,env,h){
 const {authorized,json,error,readBody,containsSensitiveData}=h;
 // No private DB access, including reads or existence checks, until authorization succeeds.
 if(!await authorized(request,env))return error(env.ADMIN_TOKEN?401:403,env.ADMIN_TOKEN?'unauthorized':'admin_not_configured');
 if(!env.PRIVATE_DB||!env.DB)return error(503,'database_unavailable');
 const db=env.PRIVATE_DB,path=new URL(request.url).pathname,method=request.method;
 const text=(v,max,empty=false)=>safeText(v,max,containsSensitiveData,empty);
 const ok=async(stmt,status=200)=>{const r=await stmt.run();return r.meta?.changes?json({ok:true},status):error(404,'not_found');};
 const folder=path.match(/^\/api\/admin\/personal\/folders\/([a-zA-Z0-9_-]{1,64})$/),bookmark=path.match(/^\/api\/admin\/personal\/bookmarks\/([a-zA-Z0-9_-]{1,64})$/),note=path.match(/^\/api\/admin\/personal\/notes\/([a-zA-Z0-9_-]{1,64})$/),search=path.match(/^\/api\/admin\/personal\/searches\/([a-zA-Z0-9_-]{1,64})$/);
 try{
  if(method==='GET'&&path==='/api/admin/personal')return json(await readAll(db));
  if(method==='GET'&&path==='/api/admin/personal/export'){
   const data=await readAll(db);
   return new Response(makeMarkdown(data),{headers:{'content-type':'text/markdown; charset=utf-8','content-disposition':'attachment; filename="overseas-radar-private.md"','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"}});
  }
  if(method==='GET'&&path==='/api/admin/personal/catalog'){
   const [r,a,d]=await Promise.all([
    env.DB.prepare('SELECT id,title,source_url AS url,amount,details FROM records WHERE archived_at IS NULL ORDER BY sort_order,id LIMIT 300').all(),
    env.DB.prepare("SELECT id,title,url FROM radar_items WHERE status<>'dismissed' ORDER BY detected_at DESC LIMIT 100").all(),
    env.DB.prepare("SELECT id,title,url FROM discovery_documents WHERE status<>'dismissed' ORDER BY detected_at DESC LIMIT 100").all()]);
   return json({items:[...r.results.map(v=>({...v,kind:'record'})),...a.results.map(v=>({...v,kind:'radar'})),...d.results.map(v=>({...v,kind:'discovery'}))]});
  }
  if(method==='DELETE'){
   if(folder){if(folder[1]==='inbox')return error(400,'default_folder');const found=await db.prepare('SELECT id FROM private_folders WHERE id=?').bind(folder[1]).first();if(!found)return error(404,'not_found');await db.batch([db.prepare("UPDATE private_bookmarks SET folder_id='inbox' WHERE folder_id=?").bind(folder[1]),db.prepare('DELETE FROM private_folders WHERE id=?').bind(folder[1])]);return json({ok:true});}
   if(bookmark)return await ok(db.prepare('DELETE FROM private_bookmarks WHERE id=?').bind(bookmark[1]));
   if(note)return await ok(db.prepare('DELETE FROM private_notes WHERE id=?').bind(note[1]));
   if(search)return await ok(db.prepare('DELETE FROM private_searches WHERE id=?').bind(search[1]));
   if(path==='/api/admin/personal/searches'){await db.prepare('DELETE FROM private_searches').run();return json({ok:true});}
   return error(404,'not_found');
  }
  if(!['POST','PUT'].includes(method))return error(404,'not_found');
  let b;try{b=await readBody(request);}catch{return error(400,'invalid_body');}
  if(!b||typeof b!=='object'||Array.isArray(b))return error(400,'invalid_body');
  const keys=(...fields)=>Object.keys(b).length===fields.length&&fields.every(k=>owns(b,k));
  if(method==='POST'&&path==='/api/admin/personal/folders'&&keys('name')&&text(b.name,160)){
   const r=await db.prepare('INSERT OR IGNORE INTO private_folders(id,name) SELECT ?,? WHERE (SELECT count(*) FROM private_folders)<100').bind(crypto.randomUUID(),b.name.trim()).run();return r.meta?.changes?json({ok:true},201):error(409,'duplicate_or_limit');
  }
  if(method==='PUT'&&folder&&keys('name')&&text(b.name,160))return await ok(db.prepare('UPDATE private_folders SET name=? WHERE id=?').bind(b.name.trim(),folder[1]));
  if(method==='POST'&&path==='/api/admin/personal/bookmarks'&&keys('kind','ref_id','folder_id')&&validId(b.folder_id)){
   const item=await lookup(env.DB,b.kind,b.ref_id);if(!item)return error(404,'not_found');
   const r=await db.prepare('INSERT OR IGNORE INTO private_bookmarks(id,kind,ref_id,folder_id,title,url,amount,details) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM private_bookmarks)<1000 AND EXISTS(SELECT 1 FROM private_folders WHERE id=?)').bind(crypto.randomUUID(),b.kind,b.ref_id,b.folder_id,item.title,item.url,item.amount??null,item.details??null,b.folder_id).run();
   return r.meta?.changes?json({ok:true},201):error(409,'duplicate_or_limit');
  }
  if(method==='PUT'&&bookmark&&keys('folder_id','note','tracking')&&validId(b.folder_id)&&TRACKING.includes(b.tracking)&&text(b.note,8000,true)){
   return await ok(db.prepare('UPDATE private_bookmarks SET folder_id=?,note=?,tracking=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND EXISTS(SELECT 1 FROM private_folders WHERE id=?)').bind(b.folder_id,b.note,b.tracking,bookmark[1],b.folder_id));
  }
  if(method==='POST'&&path==='/api/admin/personal/notes'&&keys('title','body')&&text(b.title,240)&&text(b.body,16000,true)){
   const r=await db.prepare('INSERT INTO private_notes(id,title,body) SELECT ?,?,? WHERE (SELECT count(*) FROM private_notes)<300').bind(crypto.randomUUID(),b.title.trim(),b.body).run();return r.meta?.changes?json({ok:true},201):error(409,'limit');
  }
  if(method==='PUT'&&note&&keys('title','body')&&text(b.title,240)&&text(b.body,16000,true))return await ok(db.prepare('UPDATE private_notes SET title=?,body=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(b.title.trim(),b.body,note[1]));
  if(method==='POST'&&path==='/api/admin/personal/searches'&&keys('term')&&text(b.term,240)){
   await db.batch([db.prepare('INSERT INTO private_searches(id,term) VALUES (?,?)').bind(crypto.randomUUID(),b.term.trim()),db.prepare('DELETE FROM private_searches WHERE id NOT IN (SELECT id FROM private_searches ORDER BY created_at DESC,rowid DESC LIMIT 100)')]);return json({ok:true},201);
  }
  return error(400,'invalid_field');
 }catch{return error(409,'write_failed');}
}
