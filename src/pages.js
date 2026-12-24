// SQL fragments and searchable fields come exclusively from module constants.
// Page, filter text and all business values are bound, including the offset.
export function lists(request,db){
 const params=new URL(request.url).searchParams,pages={};
 async function page(name,query,order,fields,args=[],extra='',size=25){
  const value=params.get(name+'Page')||'1';
  const requested=/^[1-9]\d{0,7}$/.test(value)?Number(value):1;
  const term=(params.get(name+'Filter')||'').trim().slice(0,100);
  const where=term?' WHERE instr(lower('+fields.map(f=>"coalesce("+f+",'')").join("||' '||")+' ),lower(?))>0':'';
  const source=' FROM ('+query+')'+where;
  if(term)args=[...args,term];
  // Counting a ranked union separately would repeat its full deduplication.
  // An empty out-of-range page still needs the normal clamping path below.
  if(extra==='ranked'){
   const rows=await db.prepare('SELECT *,count(*) OVER () AS page_total'+source+' ORDER BY '+order+' LIMIT ? OFFSET ?')
    .bind(...args,size,(requested-1)*size).all();
   if(rows.results.length||requested===1){
    pages[name]={number:requested,size,total:rows.results[0]?.page_total??0,term,count:rows.results.length};
    for(const row of rows.results)delete row.page_total;
    return rows;
   }
  }
  const {n:total}=await db.prepare('SELECT count(*) n'+source).bind(...args).first();
  const number=Math.min(requested,Math.max(1,Math.ceil(total/size)));
  const rows=await db.prepare('SELECT *'+source+' ORDER BY '+order+' LIMIT ? OFFSET ?')
   .bind(...args,size+(extra==='next'?1:0),(number-1)*size).all();
  if(extra==='next'&&rows.results.length>size)rows.next=rows.results.pop();
  pages[name]={number,size,total,term,count:rows.results.length};
  return rows;
 }
 return {page,pages,params};
}
