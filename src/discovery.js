import {lists} from './pages.js';
const ORIGIN='https://www.federalregister.gov', MAX_BYTES=1024*1024, INTERVAL=12*3600;
const CATEGORIES=['税务 / ITIN','手机 / 通信','金融 / 银行','移民 / 签证','其他'];
export function validTerm(term){
 return typeof term==='string'&&term.length>=2&&term.length<=100&&/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(term)&&!/\d{4,}/.test(term);
}
export function searchUrl(term,now=Date.now(),page=1,size=20){
 if(!validTerm(term))throw Error('invalid_term');
 const u=new URL('/api/v1/documents.json',ORIGIN);
 u.searchParams.set('conditions[term]',term);
 u.searchParams.set('conditions[publication_date][gte]',new Date(now-30*86400000).toISOString().slice(0,10));
 u.searchParams.set('conditions[publication_date][lte]',new Date(now).toISOString().slice(0,10));
 u.searchParams.set('page',String(page));
 u.searchParams.set('per_page',String(size));u.searchParams.set('order','newest');
 for(const field of ['document_number','title','html_url','publication_date','type'])u.searchParams.append('fields[]',field);
 return u.href;
}
export function parseDocuments(data,size=20){
 if(!data||!Array.isArray(data.results))throw Error('invalid_response');
 const seen=new Set(),out=[];
 for(const x of data.results.slice(0,size)){
  if(!x||typeof x.document_number!=='string'||!/^[A-Z0-9][A-Z0-9-]{3,39}$/i.test(x.document_number)||typeof x.title!=='string'||!x.title.trim())continue;
  let url;try{url=new URL(x.html_url);}catch{continue;}
  if(url.origin!==ORIGIN||url.username||url.password||!url.pathname.startsWith('/documents/'))continue;
  url.search='';url.hash='';if(url.href.length>2048||seen.has(x.document_number))continue;
  seen.add(x.document_number);
  out.push({id:x.document_number,title:x.title.trim().slice(0,240),url:url.href,published:/^\d{4}-\d{2}-\d{2}$/.test(x.publication_date||'')?x.publication_date:null,kind:typeof x.type==='string'?x.type.slice(0,80):'Document'});
 }
 return out;
}
async function requestDocs(term,fetcher,now,page,size,remaining){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.min(12000,remaining));
 try{
  const r=await fetcher(searchUrl(term,now*1000,page,size),{redirect:'manual',signal:controller.signal,headers:{Accept:'application/json','User-Agent':'OverseasRadar/0.5 public regulatory search'}});
  if(!r.ok)throw Error('http_'+r.status);
  if(!/application\/json/i.test(r.headers.get('content-type')||'')||!r.body)throw Error('invalid_response');
  if(Number(r.headers.get('content-length'))>MAX_BYTES)throw Error('response_too_large');
  const reader=r.body.getReader(),decoder=new TextDecoder();let bytes=0,body='';
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BYTES){await reader.cancel();throw Error('response_too_large');}body+=decoder.decode(value,{stream:true});}
  const data=JSON.parse(body+decoder.decode());
  const docs=parseDocuments(data,size),length=data.results.length;
  const total=Number.isSafeInteger(data.count)&&data.count>=0?data.count:null;
  const scanned=(page-1)*size+length;
  const more=total!==null?scanned<total:
   Number.isSafeInteger(data.total_pages)?page<data.total_pages:
   Object.hasOwn(data,'next_page_url')?Boolean(data.next_page_url):length===size;
  if(length>size||(more&&length<size)||(length&&!docs.length))throw Error('invalid_response');
  return {docs,total,scanned,more,skipped:length-docs.length};
 }finally{clearTimeout(timer);}
}
function cap(value,fallback,max){
 const n=Number(value);
 return Number.isSafeInteger(n)&&n>0?Math.min(n,max):fallback;
}
export async function runDiscovery(db,fetcher=fetch,now=Math.floor(Date.now()/1000),options={},owns=()=>true){
 const deadline=Date.now()+cap(options.DISCOVERY_TIMEOUT_MS,15000,30000);
 const batch=cap(options.DISCOVERY_BATCH,2,4);
 const {results}=await db.prepare('SELECT * FROM discovery_keywords WHERE enabled=1 AND next_check<=? ORDER BY next_check,id LIMIT ?').bind(now,batch).all();
 const report=[];
 for(const k of results){
  if(Date.now()>=deadline)break;
  const claim=await db.prepare('UPDATE discovery_keywords SET next_check=? WHERE id=? AND enabled=1 AND next_check<=?').bind(now+600,k.id,now).run();
  if(!claim.meta?.changes)continue;
  try{
   const size=k.page_size??cap(options.DISCOVERY_PAGE_SIZE,20,40);
   const end=k.page===1?now:k.window_end;
   const {docs,total,scanned,more,skipped}=await requestDocs(k.term,fetcher,end,k.page,size,deadline-Date.now());
   if(!await owns())break;
   // Two statements per page, including cross-keyword matches on shared URLs.
   let count=0;
   if(docs.length){
    const payload=JSON.stringify(docs);
    const [added]=await db.batch([
     db.prepare(`INSERT OR IGNORE INTO discovery_documents(id,title,url,published,kind)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.title'),json_extract(value,'$.url'),
       json_extract(value,'$.published'),json_extract(value,'$.kind') FROM json_each(?)`).bind(payload),
     db.prepare(`INSERT OR IGNORE INTO discovery_matches(keyword_id,document_id)
      SELECT ?,coalesce((SELECT id FROM discovery_documents WHERE id=json_extract(value,'$.id')),
       (SELECT id FROM discovery_documents WHERE url=json_extract(value,'$.url'))) FROM json_each(?)`).bind(k.id,payload)
    ]);
    count=added.meta?.changes||0;
   }
   const outcome=skipped?'partial':'ok';
   await db.batch([
    db.prepare(`UPDATE discovery_keywords SET failures=0,last_checked=CURRENT_TIMESTAMP,last_success=CURRENT_TIMESTAMP,
     next_check=?,page=?,page_size=?,window_end=?,available=?,scanned=?,skipped=? WHERE id=? AND next_check=?`)
     .bind(now+(more?60:INTERVAL),more?k.page+1:1,more?size:null,end,total,scanned,(k.page===1?0:k.skipped)+skipped,k.id,now+600),
    db.prepare('INSERT INTO discovery_runs(keyword_id,outcome,item_count) VALUES (?,?,?)').bind(k.id,outcome,count)
   ]);
   report.push({id:k.id,outcome,count,page:k.page,more,scanned,total,skipped});
  }catch(e){
   if(!await owns())break;
   const code=/^(http_\d{3}|invalid_term|invalid_response|response_too_large)$/.test(e.message)?e.message:'request_failed';
   await db.batch([db.prepare('UPDATE discovery_keywords SET failures=failures+1,last_checked=CURRENT_TIMESTAMP,next_check=? WHERE id=? AND next_check=?').bind(now+Math.min(86400,3600*2**Math.min(k.failures||0,5)),k.id,now+600),db.prepare('INSERT INTO discovery_runs(keyword_id,outcome) VALUES (?,?)').bind(k.id,code)]);
   report.push({id:k.id,outcome:code,count:0});
  }
 }
 return report;
}
export async function discoveryApi(request,env,{run,authorized,json,error,readBody,containsSensitiveData}){
 if(!await authorized(request,env))return error(env.ADMIN_TOKEN?401:403,env.ADMIN_TOKEN?'unauthorized':'admin_not_configured');
 if(!env.DB)return error(503,'database_unavailable');
 const db=env.DB,p=new URL(request.url).pathname,m=request.method;
 const {page,pages,params}=lists(request,db);
 if(m==='GET'&&p==='/api/admin/discovery'){
  const [keywords,documents,runs]=await Promise.all([
   db.prepare('SELECT k.*,(SELECT count(*) FROM discovery_matches m JOIN discovery_documents d ON d.id=m.document_id WHERE m.keyword_id=k.id AND d.status=\'pending\') AS pending FROM discovery_keywords k ORDER BY term').all(),
   page('documents',"SELECT d.*, (SELECT group_concat(k.term, ' | ') FROM discovery_matches x JOIN discovery_keywords k ON k.id=x.keyword_id WHERE x.document_id=d.id) AS keywords,(SELECT group_concat(DISTINCT k.category) FROM discovery_matches x JOIN discovery_keywords k ON k.id=x.keyword_id WHERE x.document_id=d.id) AS categories FROM discovery_documents d","status='pending' DESC,published DESC,detected_at DESC,id",['title', 'keywords', 'categories', 'status']),
   page('runs','SELECT r.*,k.term FROM discovery_runs r JOIN discovery_keywords k ON k.id=r.keyword_id','id DESC',['term', 'outcome'])]);
  return json({pages,keywords:keywords.results,documents:documents.results,runs:runs.results,categories:CATEGORIES});
 }
 if(m==='POST'&&p==='/api/admin/discovery/run')return run('discovery');
 let body;try{body=await readBody(request);}catch{return error(400,'invalid_body');}
 if(!body||typeof body!=='object'||Array.isArray(body))return error(400,'invalid_body');
 if(m==='POST'&&p==='/api/admin/discovery/keywords'){
  const term=typeof body.term==='string'?body.term.trim().replace(/\s+/g,' '):'';
  if(Object.keys(body).length!==2||!validTerm(term)||containsSensitiveData(term)||!CATEGORIES.includes(body.category))return error(400,'invalid_term');
  const result=await db.prepare('INSERT OR IGNORE INTO discovery_keywords(id,term,category) SELECT ?,?,? WHERE (SELECT count(*) FROM discovery_keywords)<30').bind(crypto.randomUUID(),term,body.category).run();
  return result.meta?.changes?json({ok:true},201):error(409,'duplicate_or_limit');
 }
 const keyword=p.match(/^\/api\/admin\/discovery\/keywords\/([a-z0-9-]{1,64})$/),doc=p.match(/^\/api\/admin\/discovery\/documents\/([a-zA-Z0-9-]{4,40})$/);
 if(m==='PUT'&&Object.keys(body).length===1){
  let r;
  if(keyword&&typeof body.enabled==='boolean')r=await db.prepare('UPDATE discovery_keywords SET enabled=? WHERE id=?').bind(Number(body.enabled),keyword[1]).run();
  else if(doc&&['pending','reviewed','dismissed'].includes(body.status))r=await db.prepare('UPDATE discovery_documents SET status=? WHERE id=?').bind(body.status,doc[1]).run();
  else return error(400,'invalid_field');
  return r.meta?.changes?json({ok:true}):error(404,'not_found');
 }
 return error(404,'not_found');
}
