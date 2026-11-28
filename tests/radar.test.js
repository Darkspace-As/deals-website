import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedSource,safeLink,parseFeed,pageText,runRadar,radarApi} from '../src/radar.js';
const base='https://www.federalreserve.gov/feeds/press_bcreg.xml';
test('only reviewed fixed sources can be fetched',()=>{
 assert.equal(allowedSource({id:'fed-banking',url:base,kind:'rss'}),true);
 for(const url of ['https://evil.test/',base+'?x=1','https://127.0.0.1/'])assert.equal(allowedSource({id:'fed-banking',url,kind:'rss'}),false);
});
test('RSS extracts same-origin titles and deduplicates links',()=>{
 const xml='<rss><channel><item><title><![CDATA[Bank &amp; policy]]></title><link>/news/a.htm</link></item><item><title>duplicate</title><link>/news/a.htm</link></item><item><title>evil</title><link>https://evil.test/x</link></item></channel></rss>';
 assert.deepEqual(parseFeed(xml,base),[{title:'Bank & policy',url:'https://www.federalreserve.gov/news/a.htm'}]);
 assert.throws(()=>parseFeed('<!DOCTYPE rss><rss/>',base));
 assert.equal(safeLink('javascript:alert(1)',base),null);
 assert.equal(safeLink('https://user@www.federalreserve.gov/x',base),null);
});
test('page fingerprint ignores scripts and comments',()=>assert.equal(pageText('<p>A</p><!--x--><script>evil</script><style>x</style><p>B</p>'),'A B'));
test('radar refuses unauthorized calls before database queries',async()=>{
 const r=await radarApi(new Request('https://example.test/api/admin/radar'),{DB:{}},{authorized:async()=>false,error:(s,c)=>({s,c})});
 assert.equal(r.s,403);
});
test('claim prevents duplicate fetches and disabled rows are filtered by SQL',async()=>{
 let fetched=false;const db={prepare(sql){return {bind(){return this;},async all(){assert.match(sql,/enabled=1/);return {results:[{id:'fed-banking'}]};},async run(){return {meta:{changes:0}};}};}};
 assert.deepEqual(await runRadar(db,async()=>{fetched=true;},1),[]);assert.equal(fetched,false);
});

import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
function realDb(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(readFileSync(new URL('../migrations/0004_radar.sql',import.meta.url),'utf8'));
 const wrap=(sql)=>{let values=[];return {bind(...args){values=args;return this;},async all(){return {results:sqlite.prepare(sql).all(...values)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}};}};};
 return {sqlite,prepare:wrap,async batch(stmts){return Promise.all(stmts.map(s=>s.run()));}};
}
test('real SQLite migration and collection: baseline, change, URL dedupe, retry',async()=>{
 const db=realDb();let page='A'.repeat(120),fail=false,requests=0;
 const fetcher=async(url,options)=>{requests++;assert.equal(options.redirect,'manual');if(fail)return new Response('',{status:503});return url===base?new Response('<rss><channel><item><title>News</title><link>/news/a.htm</link></item></channel></rss>',{headers:{'content-type':'text/xml'}}):new Response('<p>'+page+'</p>',{headers:{'content-type':'text/html'}});};
 const first=await runRadar(db,fetcher,100);
 assert.equal(first.length,2);assert.equal(db.sqlite.prepare('SELECT count(*) n FROM radar_items').get().n,1);
 assert.deepEqual(await runRadar(db,fetcher,101),[]);
 page='B'.repeat(120);await runRadar(db,fetcher,21700);
 assert.equal(db.sqlite.prepare('SELECT count(*) n FROM radar_items').get().n,2);
 assert.equal(db.sqlite.prepare("SELECT count(*) n FROM radar_items WHERE status='pending'").get().n,2);
 fail=true;await runRadar(db,fetcher,43300);
 assert.equal(db.sqlite.prepare('SELECT count(*) n FROM radar_sources WHERE failures=1 AND next_check=46900').get().n,2);
 assert.equal(requests,6);assert.equal(db.sqlite.prepare('SELECT count(*) n FROM radar_runs').get().n,6);
 db.sqlite.close();
});
