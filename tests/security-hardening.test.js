import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { publicUrl } from '../src/index.js';

const token = 'test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789';
const base = 'https://example.test';
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', origin: base };
const record = { title: '公开资料', provider: '官方', category_id: 'phone', summary: '公开说明', amount: '$0', details: '资格见来源', source_url: 'https://example.com/', tags: ['公开'], verified_at: '2026-11-28' };
function mockDb() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; calls.push({ sql, args }); return this; },
        async run() { return { meta: { changes: 1 } }; },
        async first() {
          if (sql.includes('FROM categories')) return args[0] === 'phone' ? { id: 'phone', archived_at: null } : null;
          return null;
        },
        async all() { return { results: [] }; }
      };
    }
  };
}
async function submit(body, db = mockDb(), extra = {}) {
  const response = await worker.fetch(new Request(`${base}/api/records`, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body) }), { DB: db, ADMIN_TOKEN: token });
  return { response, db };
}

test('representative synthetic sensitive values never reach database writes', async () => {
  const samples = ['SSN 000-00-0000', 'ITIN 000-00-0000', '护照 ABC123456', 'passport number X1234567', 'card 0000 0000 0000 0000', 'bank account number 00-0000-0000', 'phone (000) 000-0000', '手机号 000 0000 0000', 'OTP: 000000', '密码: test-password', 'password: test-password'];
  for (const sample of samples) {
    const { response, db } = await submit({ ...record, details: sample });
    assert.equal(response.status, 400, sample);
    assert.equal(db.calls.length, 0, `database must not be called for ${sample}`);
  }
});
test('reject sensitive encodings in source URLs, while allowing encoded public paths', () => {
  assert.equal(publicUrl('https://example.com/%E5%85%AC%E5%BC%80'), true);
  assert.equal(publicUrl('https://example.com/%30%30%30%2D%30%30%2D%30%30%30%30'), false);
  assert.equal(publicUrl('https://example.com/%2530%2530%2530%252D%2530%2530%252D%2530%2530%2530%2530'), false);
  assert.equal(publicUrl('https://example.com/%ZZ'), false);
});
test('unknown and nested personal data fields are rejected without touching the database', async () => {
  for (const data of [{ ...record, private_note: 'anything' }, { ...record, tags: [{ secret: 'anything' }] }]) {
    const { response, db } = await submit(data);
    assert.equal(response.status, 400);
    assert.equal(db.calls.length, 0);
  }
});
test('authenticated writes require the correct token and a strictly same origin when Origin is supplied', async () => {
  for (const origin of ['https://evil.test', 'null', `${base}/path`, 'https://example.test.evil.test']) {
    const { response, db } = await submit(record, mockDb(), { origin });
    assert.equal(response.status, 401, origin);
    assert.equal(db.calls.length, 0);
  }
  for (const extra of [{ origin: base }, {}]) {
    const { response } = await submit(record, mockDb(), extra);
    assert.equal(response.status, 201);
  }
  const { response, db } = await submit(record, mockDb(), { authorization: 'Bearer wrong' });
  assert.equal(response.status, 401);
  assert.equal(db.calls.length, 0);
});
test('API responses carry explicit privacy and content safety headers even on errors', async () => {
  for (const path of ['/api/categories', '/api/no-such-route']) {
    const response = await worker.fetch(new Request(base + path), { DB: mockDb() });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  }
});
test('user-controlled SQL-like text remains a bound value, not SQL syntax', async () => {
  const title = "public'); DROP TABLE records; --";
  const { response, db } = await submit({ ...record, title });
  assert.equal(response.status, 201);
  const insert = db.calls.find((call) => call.sql.includes('INSERT INTO records'));
  assert.ok(insert, 'record insert must be issued');
  assert.ok(insert.sql.includes('VALUES (?,?,?,?,?,?,?,?,?,?)'));
  assert.ok(!insert.sql.includes(title));
  assert.ok(insert.args.includes(title));
});
