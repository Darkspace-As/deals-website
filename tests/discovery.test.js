import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {searchUrl,validTerm,parseDocuments,runDiscovery,discoveryApi} from '../src/discovery.js';
const record={document_number:'2026-12345',title:'Test regulation',html_url:'https://www.federalregister.gov/documents/2026/11/01/test',publication_date:'2026-11-01',type:'Rule'};
test('search URL uses fixed host and encoded public keyword',()=>{
 const url=new URL(searchUrl('bank account',Date.UTC(2026,10,28)));assert.equal(url.hostname,'www.federalregister.gov');assert.equal(url.searchParams.get('conditions[term]'),'bank account');assert.equal(url.searchParams.get('conditions[publication_date][gte]'),'2026-10-29');
 assert.equal(validTerm('123456789'),false);assert.equal(validTerm('https://evil.test'),false);assert.throws(()=>searchUrl('x&y'));
});
test('normalizes documents and rejects foreign links and duplicate IDs',()=>{
 const docs=parseDocuments({results:[record,record,{...record,document_number:'2026-12346',html_url:'https://evil.test/documents/x'}]});assert.equal(docs.length,1);assert.equal(docs[0].id,record.document_number);assert.throws(()=>parseDocuments({error:'bad'}));
});
test('unauthorized search fails closed',async()=>{const result=await discoveryApi(new Request('https://example.test/api/admin/discovery'),{DB:{}},{authorized:async()=>false,error:(s,c)=>({s,c})});assert.equal(result.s,403);});
test('SQLite discovery stores a shared document once and links multiple keywords',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 for(const name of ['0001_schema.sql','0003_manage_catalog.sql','0004_radar.sql','0005_discovery.sql','0010_discovery.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 const db={prepare(sql){let args=[];return {bind(...v){args=v;return this;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};},async batch(stmts){return Promise.all(stmts.map(s=>s.run()));}};
 const fetcher=async()=>new Response(JSON.stringify({results:[record]}),{headers:{'content-type':'application/json'}});
 for(let i=0;i<3;i++)await runDiscovery(db,fetcher,100+i);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM discovery_documents').get().n,1);assert.equal(sqlite.prepare('SELECT count(*) n FROM discovery_matches').get().n,3);
 assert.deepEqual(await runDiscovery(db,fetcher,104),[]);
 await runDiscovery(db,async()=>new Response('',{status:503}),43300,{DISCOVERY_BATCH:1});assert.equal(sqlite.prepare('SELECT count(*) n FROM discovery_keywords WHERE failures=1').get().n,1);
 sqlite.close();
});
