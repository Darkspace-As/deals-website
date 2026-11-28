import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { publicUrl } from '../src/index.js';

test('source URL restrictions allow public names and reject literals and query secrets', () => {
  assert.equal(publicUrl('https://www.fcc.gov/'), true);
  for (const url of ['http://127.0.0.1/', 'http://8.8.8.8/', 'http://169.254.169.254/', 'https://example.com/?token=abc', 'https://example.com/#secret']) assert.equal(publicUrl(url), false, url);
});

test('weak admin token fails closed', async () => {
  const response = await worker.fetch(new Request('https://example.org/api/sources', { method:'POST', headers:{authorization:'Bearer weak', 'content-type':'application/json'}, body:'{}' }), { ADMIN_TOKEN:'weak', DB:{} });
  assert.equal(response.status, 401);
});

test('unexpected personal fields are not accepted or stored', async () => {
  let inserted = false;
  const db = { prepare() { return { bind() { return this; }, async run() { inserted = true; return {}; } }; } };
  const response = await worker.fetch(new Request('https://example.org/api/sources', {method:'POST',headers:{authorization:'Bearer test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789', 'content-type':'application/json'},body:JSON.stringify({name:'public source',url:'https://example.org/',note:'private'})}), {DB:db,ADMIN_TOKEN:'test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789'});
  assert.equal(response.status,400);
  assert.equal(inserted,false);
});
