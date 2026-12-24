import worker from '../src/index.js';

// Closed fixture transport. A missing case must never fall back to network.
async function fixture(url,{method}={}){
 const {hostname,pathname,searchParams:q}=new URL(url);
 if(method==='HEAD')return new Response(null);
 if(hostname==='api.telegram.org')return Response.json({ok:true});
 if(hostname==='api.resend.com')return Response.json({id:'mock'});
 if(hostname==='api.search.brave.com')return Response.json({web:{results:[{title:'本地检索示例',url:'https://example.org/resource'}]}});
 if(hostname==='www.federalregister.gov'){
  if(pathname.endsWith('/documents.json')){
   const size=Number(q.get('per_page')),start=(Number(q.get('page'))-1)*size;
   const results=Array.from({length:26},(_,i)=>({
    document_number:'2026-'+(10000+i),title:'模拟公告 · 银行账户与消费者保护 '+(i+1),
    html_url:'https://www.federalregister.gov/documents/example/'+i,publication_date:q.get('conditions[publication_date][lte]'),type:'Rule'
   }));
   return Response.json({count:26,results:results.slice(start,start+size)});
  }
  return Response.json({document_number:pathname.split('/').pop().split('.')[0],abstract:'合成摘要，仅用于验证正文缺失时的显示。'});
 }
 if(pathname.endsWith('.xml'))return new Response('<rss><channel><item><title>本地模拟监管公告</title><link>/sample</link></item></channel></rss>',{headers:{'content-type':'text/xml'}});
 return new Response('<main>'+('Total Checking · eSIM · ITIN · 本地页面样例 '.repeat(6))+'</main>',{headers:{'content-type':'text/html'}});
}
export function bindings(env){
 return {DB:env.DB,PRIVATE_DB:env.PRIVATE_DB,ASSETS:env.ASSETS,
  ADMIN_TOKEN:'synthetic-only-administrator-token-0000',fetcher:fixture,
  BRAVE_SEARCH_API_KEY:'mock-search-only',TELEGRAM_BOT_TOKEN:'123456:'+('x'.repeat(24)),TELEGRAM_CHAT_ID:'123456',
  RESEND_API_KEY:'re_'+'x'.repeat(24),NOTIFY_EMAIL_FROM:'from@example.test',NOTIFY_EMAIL_TO:'to@example.test',
  AI:{async run(){return {response:'[1] 本地模拟结果，未核实原文和时效。'};}},
  DISCOVERY_BATCH:env.DISCOVERY_BATCH,DISCOVERY_TIMEOUT_MS:env.DISCOVERY_TIMEOUT_MS,DISCOVERY_PAGE_SIZE:env.DISCOVERY_PAGE_SIZE};
}
export default {
 fetch(request,env){
  if(!['127.0.0.1','localhost'].includes(new URL(request.url).hostname))return new Response(null,{status:403});
  return worker.fetch(request,bindings(env));
 },
 scheduled(event,env,ctx){return worker.scheduled(event,bindings(env),ctx);}
};
