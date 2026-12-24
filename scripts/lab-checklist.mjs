// Test-only schema. Never part of the application migrations or exports.
import {empty,fields,devices,cap,statuses,upgrade} from './lab-assets/checklist-model.js';

export const schema=[
 'CREATE TABLE IF NOT EXISTS lab_checklist(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, payload TEXT NOT NULL)',
 "INSERT OR IGNORE INTO lab_checklist VALUES(1,0,'"+JSON.stringify(empty())+"')"
];
const keys=(item,n)=>item&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).length===n;
function valid(data){
 if(!keys(data,2)||!Array.isArray(data.checks)||data.checks.length!==16||
    !data.checks.every(v=>typeof v==='string'&&Object.hasOwn(statuses,v))||!Array.isArray(data.reports)||data.reports.length>40)return false;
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

// A single bounded envelope keeps the revision, previous snapshots and
// confirmations in one compare-and-swap. GET never upgrades the stored row.
export function unpack(raw){
 const source=JSON.parse(raw);
 const state=source.version===2?source:{
  version:2,data:upgrade(source),previous:[],savedAt:null,devices:[null,null]
 };
 if(!valid(state.data))throw Error('Invalid stored checklist');
 return state;
}
const view=(revision,s)=>({
 revision,data:s.data,devices:s.devices,savedAt:s.savedAt,limit:cap,
 history:s.previous.map(({revision,savedAt})=>({revision,savedAt}))
});
export async function checklist(request,db,headers){
 const reject=status=>new Response(null,{status,headers});
 if(!['GET','PUT'].includes(request.method))return reject(405);
 // A v1 tab must not apply boolean conversions to newer statuses.
 if(request.headers.get('x-checklist-version')!=='2')return reject(426);
 let body;
 if(request.method==='PUT'){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reject(415);
  const length=Number(request.headers.get('content-length'));
  if(!Number.isInteger(length)||length<1||length>65536)return reject(413);
  try{body=await request.json();}catch{return reject(400);}
  if(!keys(body,3)||!Number.isSafeInteger(body.revision)||body.revision<0||!devices.includes(body.device)||
     !(valid(body.data)||body.confirm===true||(Number.isSafeInteger(body.restore)&&body.restore>=0)))return reject(400);
  if(body.data&&new TextEncoder().encode(JSON.stringify(body.data)).length>65000)return reject(413);
 }
 const load=()=>db.prepare('SELECT revision,payload FROM lab_checklist WHERE id=1').first();
 const row=await load();
 if(!row)return reject(503);
 const {revision}=row,state=unpack(row.payload);
 const reply=(status=200)=>Response.json(view(revision,state),{status,headers});
 if(!body)return reply();
 if(body.revision!==revision)return reply(409);
 const index=devices.indexOf(body.device);
 if(body.confirm&&state.devices[index]?.confirmed)return reply();
 if(revision>=cap)return reject(429);
 const now=new Date().toISOString();
 if(!body.confirm){
  const data=body.data??state.previous.find(item=>item.revision===body.restore)?.data;
  if(!valid(data))return reject(400);
  if(JSON.stringify(data)===JSON.stringify(state.data))return reply();
  state.previous=[{revision,data:state.data,savedAt:state.savedAt},...state.previous.slice(0,2)];
  state.data=data;
  state.savedAt=now;
  state.devices=state.devices.map(d=>d&&{...d,confirmed:false});
 }
 state.devices[index]={at:now,confirmed:body.confirm===true};
 const saved=await db.prepare('UPDATE lab_checklist SET revision=revision+1,payload=? WHERE id=1 AND revision=? AND revision<? RETURNING revision')
  .bind(JSON.stringify(state),revision,cap).first();
 if(saved)return Response.json(view(saved.revision,state),{headers});
 const latest=await load();
 return Response.json(view(latest.revision,unpack(latest.payload)),{status:409,headers});
}
