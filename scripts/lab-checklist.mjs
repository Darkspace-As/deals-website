// Test-only schema. Never part of the application migrations or exports.
import {empty,fields} from './lab-assets/checklist-model.js';

export const schema=[
 'CREATE TABLE IF NOT EXISTS lab_checklist(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, payload TEXT NOT NULL)',
 "INSERT OR IGNORE INTO lab_checklist VALUES(1,0,'"+JSON.stringify(empty())+"')"
];
const keys=(item,n)=>item&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).length===n;
function valid(data){
 if(!keys(data,2)||!Array.isArray(data.checks)||data.checks.length!==12||
    !data.checks.every(v=>typeof v==='boolean')||!Array.isArray(data.reports)||data.reports.length>40)return false;
 const ids=new Set();
 for(const r of data.reports){
  if(!keys(r,2)||typeof r.id!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(r.id)||
     ids.has(r.id)||!keys(r.values,fields.length))return false;
  ids.add(r.id);
  for(const [name,type] of fields){
   const value=r.values[name];
   if(typeof value!=='string'||value.length>(type==='textarea'?3000:120)||
      (Array.isArray(type)&&value!==''&&!type.includes(value)))return false;
  }
 }
 return true;
}

export async function checklist(request,db,headers){
 const reject=status=>new Response(null,{status,headers});
 if(!['GET','PUT'].includes(request.method))return reject(405);
 let conflict=false;
 if(request.method==='PUT'){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reject(415);
  // Require a known, bounded body even for streaming clients.
  const length=Number(request.headers.get('content-length'));
  if(!Number.isInteger(length)||length<1||length>65536)return reject(413);
  let body;
  try{body=await request.json();}catch{return reject(400);}
  if(!keys(body,2)||!Number.isSafeInteger(body.revision)||body.revision<0||!valid(body.data))return reject(400);
  const payload=JSON.stringify(body.data);
  if(new TextEncoder().encode(payload).length>65000)return reject(413);
  // One atomic update. Keep reads and final export available at the write cap.
  const saved=await db.prepare('UPDATE lab_checklist SET revision=revision+1,payload=? WHERE id=1 AND revision=? AND revision<1200 RETURNING revision')
   .bind(payload,body.revision).first();
  if(saved)return Response.json(saved,{headers});
  conflict=true;
 }
 const row=await db.prepare('SELECT revision,payload FROM lab_checklist WHERE id=1').first();
 if(!row)return reject(503);
 if(conflict&&row.revision>=1200)return reject(429);
 return Response.json({revision:row.revision,data:JSON.parse(row.payload)},{status:conflict?409:200,headers});
}
