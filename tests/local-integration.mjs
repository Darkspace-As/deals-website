// Run only against the local Wrangler simulator and an isolated test DB.
// The test writes synthetic public data. Do not use this script against production.
import assert from 'node:assert/strict';

const port = process.env.TEST_LOCAL_PORT || '8787';
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('TEST_LOCAL_PORT must be a valid localhost port');
const base = `http://127.0.0.1:${port}`;
const token = process.env.TEST_ADMIN_TOKEN;
if (!token) throw new Error('Set TEST_ADMIN_TOKEN to the local dev server test token');
const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}`, origin: base };
const call = (path, options) => fetch(base + path, options);
const parse = async response => ({ status: response.status, body: await response.json() });
const get = async path => parse(await call(path));
const initial = await get('/api/records');
assert.equal(initial.status, 200);
assert.ok(initial.body.records.length >= 7);
assert.ok(initial.body.records.some(x => x.id === 'irs-vita-itin-assistance'));
const categories = await get('/api/categories');
assert.ok(categories.body.categories.some(x => x.id === 'phone'));

const publicRecord = {
  title: '测试公开资源', provider: 'Example Provider', category_id: 'phone',
  summary: '这是仅用于本地集成测试的公开资料。', amount: '未知', details: '测试条件',
  source_url: 'https://example.com/public-offer', tags: ['测试'], verified_at: '2026-11-28'
};
let r = await parse(await call('/api/records', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(publicRecord)}));
assert.equal(r.status, 401, 'unauthorized write must be rejected');
r = await parse(await call('/api/records', {method:'POST', headers:{...headers, origin:'https://evil.example'}, body:JSON.stringify(publicRecord)}));
assert.equal(r.status, 401, 'cross-origin write must be rejected');
r = await parse(await call('/api/records', {method:'POST', headers, body:JSON.stringify(publicRecord)}));
assert.equal(r.status, 201, `authorized add failed: ${JSON.stringify(r.body)}`);
const id = r.body.record.id;
let persisted = await get(`/api/records/${encodeURIComponent(id)}`);
assert.equal(persisted.body.record.title, publicRecord.title);
assert.equal(persisted.body.record.category_id, 'phone');
const updated = {...publicRecord, title:'测试公开资源（已编辑）'};
r = await parse(await call(`/api/records/${encodeURIComponent(id)}`, {method:'PUT', headers, body:JSON.stringify(updated)}));
assert.equal(r.status, 200, `authorized edit failed: ${JSON.stringify(r.body)}`);
persisted = await get(`/api/records/${encodeURIComponent(id)}`);
assert.equal(persisted.body.record.title, updated.title);
r = await parse(await call('/api/sources', {method:'POST', headers, body:JSON.stringify({name:'Example public source',url:'https://example.org/public'})}));
assert.equal(r.status, 201, `authorized source add failed: ${JSON.stringify(r.body)}`);
const sources = await get('/api/sources');
assert.ok(sources.body.sources.some(s => s.url === 'https://example.org/public'));
r = await parse(await call('/api/sources', {method:'POST', headers, body:JSON.stringify({name:'No internal source',url:'http://127.0.0.1/'})}));
assert.equal(r.status, 400, 'private address must not be accepted');
console.log(JSON.stringify({result:'PASS',initialRecords:initial.body.records.length,createdAndEditedId:id,sourceAdded:true,unauthorizedRejected:true,crossOriginRejected:true,privateUrlRejected:true}));
