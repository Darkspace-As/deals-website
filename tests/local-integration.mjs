// Run only against the local Wrangler simulator and an isolated test DB.
// Writes synthetic public test data. Never use this script against production.
import assert from 'node:assert/strict';

const port = process.env.TEST_LOCAL_PORT || '8787';
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('TEST_LOCAL_PORT must be a valid localhost port');
const base = `http://127.0.0.1:${port}`;
const token = process.env.TEST_ADMIN_TOKEN;
if (!token) throw new Error('Set TEST_ADMIN_TOKEN to the local dev server test token');
const runSuffix = crypto.randomUUID().replaceAll('-', '').slice(0, 8);
const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}`, origin: base };
const call = (path, options) => fetch(base + path, options);
const parse = async response => ({ status: response.status, body: await response.json() });
const get = async (path, options) => parse(await call(path, options));
const post = async (path, body, requestHeaders = headers) => parse(await call(path, { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) }));
const put = async (path, body) => parse(await call(path, { method: 'PUT', headers, body: JSON.stringify(body) }));

const initial = await get('/api/records');
assert.equal(initial.status, 200);
assert.ok(initial.body.records.length >= 7, 'the original seven public records must remain after migrations');
for (const id of ['lifeline-communication', 'airtalk-lifeline', 'tmobile-trial', 'visible-holidayhack', 'visible-esim-trial', 'chase-total-checking-400', 'irs-vita-itin-assistance']) {
  assert.ok(initial.body.records.some(x => x.id === id), `original record ${id} must remain`);
}
assert.equal((await get('/api/admin/records')).status, 401, 'admin record list must require auth');
assert.equal((await get('/api/admin/tags')).status, 401, 'admin tag list must require auth');
const categories = await get('/api/categories');
assert.ok(categories.body.categories.some(x => x.id === 'phone'));

let categoryName = `集成测试分类-${runSuffix}`;
const newCategory = await post('/api/admin/categories', { name: categoryName, sort_order: 30 });
assert.equal(newCategory.status, 201, `category add failed: ${JSON.stringify(newCategory.body)}`);
const categoryId = newCategory.body.category.id;
assert.ok((await get('/api/categories')).body.categories.some(x => x.id === categoryId));
const renamedCategory = `${categoryName}-已编辑`;
assert.equal((await put(`/api/admin/categories/${categoryId}`, { name: renamedCategory, sort_order: 18 })).status, 200);
categoryName = renamedCategory;
assert.ok((await get('/api/categories')).body.categories.some(x => x.id === categoryId && x.name === categoryName && x.sort_order === 18));
const categoryArchived = await put(`/api/admin/categories/${categoryId}`, { name: categoryName, sort_order: 30, archived: true });
assert.equal(categoryArchived.status, 200);
assert.ok(!(await get('/api/categories')).body.categories.some(x => x.id === categoryId));
assert.equal((await put(`/api/admin/categories/${categoryId}`, { name: categoryName, sort_order: 30, archived: false })).status, 200);

let tagName = `集成测试标签-${runSuffix}`;
const newTag = await post('/api/admin/tags', { name: tagName, sort_order: 12 });
assert.equal(newTag.status, 201, `tag add failed: ${JSON.stringify(newTag.body)}`);
const tagId = newTag.body.tag.id;
assert.ok((await get('/api/tags')).body.tags.some(x => x.id === tagId));

const publicRecord = {
  title: '测试公开资源', provider: 'Example Provider', category_id: 'phone',
  summary: '仅用于本地集成测试的公开信息。', amount: '未知', details: '测试条件见公开来源',
  source_url: 'https://example.com/public-offer', tags: [tagName, 'integration-check'], verified_at: '2026-11-28'
};
let r = await post('/api/records', publicRecord, { 'content-type': 'application/json', origin: base });
assert.equal(r.status, 401, 'unauthorized write must be rejected');
r = await post('/api/records', publicRecord, { ...headers, origin: 'https://evil.example' });
assert.equal(r.status, 401, 'cross-origin write must be rejected');
r = await post('/api/records', publicRecord);
assert.equal(r.status, 201, `authorized add failed: ${JSON.stringify(r.body)}`);
const recordId = r.body.record.id;
let persisted = await get(`/api/records/${encodeURIComponent(recordId)}`);
assert.equal(persisted.body.record.title, publicRecord.title);
assert.ok(persisted.body.record.tags.includes(tagName));
assert.equal(persisted.body.record.category_id, 'phone');
const updated = { ...publicRecord, title: '测试公开资源（已编辑）' };
r = await put(`/api/records/${encodeURIComponent(recordId)}`, updated);
assert.equal(r.status, 200, `authorized edit failed: ${JSON.stringify(r.body)}`);
persisted = await get(`/api/records/${encodeURIComponent(recordId)}`);
assert.equal(persisted.body.record.title, updated.title);
const renamedTag = `${tagName}-已编辑`;
assert.equal((await put(`/api/admin/tags/${tagId}`, { name: renamedTag, sort_order: 8 })).status, 200);
tagName = renamedTag;
persisted = await get(`/api/records/${encodeURIComponent(recordId)}`);
assert.ok(persisted.body.record.tags.includes(tagName), 'tag rename must flow through existing record relationships');

const archived = await post(`/api/admin/records/${recordId}/archive`, { archived: true });
assert.equal(archived.status, 200);
assert.equal((await get(`/api/records/${recordId}`)).status, 404, 'archived record must not be public');
const adminRecords = await get('/api/admin/records', { headers: { authorization: `Bearer ${token}`, origin: base } });
assert.ok(adminRecords.body.records.some(item => item.id === recordId && item.archived));
assert.equal((await post(`/api/admin/records/${recordId}/archive`, { archived: false })).status, 200);
assert.equal((await get(`/api/records/${recordId}`)).status, 200);

const createdSource = await post('/api/sources', { name: 'Example public source', url: 'https://example.org/public', sort_order: 17 });
assert.equal(createdSource.status, 201, `source add failed: ${JSON.stringify(createdSource.body)}`);
const sourceId = createdSource.body.source.id;
let sources = await get('/api/sources');
assert.ok(sources.body.sources.some(s => s.url === 'https://example.org/public' && s.sort_order === 17));
r = await put(`/api/admin/sources/${sourceId}`, { name: 'Example source edited', url: 'https://example.org/public', sort_order: 3 });
assert.equal(r.status, 200);
assert.equal((await put(`/api/admin/sources/${sourceId}`, { name: 'Example source edited', url: 'https://example.org/public', sort_order: 3, archived: true })).status, 200);
sources = await get('/api/sources');
assert.ok(!sources.body.sources.some(s => s.id === sourceId), 'archived source must be hidden publicly');
assert.equal((await put(`/api/admin/sources/${sourceId}`, { name: 'Example source edited', url: 'https://example.org/public', sort_order: 3, archived: false })).status, 200);

const badSource = await post('/api/sources', { name: 'No internal source', url: 'http://127.0.0.1/' });
assert.equal(badSource.status, 400, 'private address must not be accepted');
const tagArchived = await put(`/api/admin/tags/${tagId}`, { name: tagName, sort_order: 8, archived: true });
assert.equal(tagArchived.status, 200);
assert.ok(!(await get('/api/tags')).body.tags.some(x => x.id === tagId));
assert.equal((await put(`/api/admin/tags/${tagId}`, { name: tagName, sort_order: 8, archived: false })).status, 200);

console.log(JSON.stringify({ result: 'PASS', publicRecordsAtStart: initial.body.records.length, allSevenOriginalRecordIdsPreserved: true, createdAndEditedRecordId: recordId, categoryCreateArchiveRestore: true, tagCreateArchiveRestore: true, sourceCreateEditArchiveRestore: true, unauthorizedRejected: true, crossOriginRejected: true, recordArchiveRestore: true, privateUrlRejected: true }));
