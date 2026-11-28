import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { publicUrl, tokenMatches } from "../src/index.js";

function dbMock() {
  const rows = {
    categories: [{ id: "phone", name: "手机 / 通信" }],
    records: [{ id: "r1", title: "公开资料", provider: "官方", category: "手机 / 通信", category_id: "phone", summary: "公开说明", amount: "$0", details: "资格见来源", source_url: "https://example.com", tags: '["公开"]', verified_at: "2026-11-28" }],
    sources: []
  };
  return {
    rows,
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async all() {
          if (sql.includes("FROM categories")) return { results: rows.categories };
          if (sql.includes("FROM sources")) return { results: rows.sources };
          return { results: rows.records };
        },
        async first() { return rows.records.find((row) => row.id === args[0]); },
        async run() { return { meta: { changes: 1 } }; }
      };
    }
  };
}
const env = () => ({ DB: dbMock(), ADMIN_TOKEN: "test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789", ASSETS: { fetch: async () => new Response("asset") } });
const req = (path, init = {}) => new Request(`https://example.test${path}`, init);
const auth = { authorization: "Bearer test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789", "content-type": "application/json" };
const validRecord = { title: "公开资料", provider: "官方", category_id: "phone", summary: "公开说明", amount: "$0", details: "资格见来源", source_url: "https://example.com", tags: ["公开"], verified_at: "2026-11-28" };

 test("public URL rejects localhost and private IPs", () => { assert.equal(publicUrl("https://example.com/a"), true); assert.equal(publicUrl("http://localhost/a"), false); assert.equal(publicUrl("http://192.168.1.2/a"), false); });
test("token comparison accepts only exact token", async () => { assert.equal(await tokenMatches("test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789", "test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789"), true); assert.equal(await tokenMatches("wrong", "test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789"), false); });
test("public record responses include category name and category_id and no token", async () => { const response = await worker.fetch(req("/api/records"), env()); const payload = await response.json(); assert.equal(response.status, 200); assert.equal(payload.records[0].category, "手机 / 通信"); assert.equal(payload.records[0].category_id, "phone"); assert.equal(JSON.stringify(payload).includes("test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789"), false); });
test("public record detail includes category name and category_id", async () => { const payload = await (await worker.fetch(req("/api/records/r1"), env())).json(); assert.equal(payload.record.category, "手机 / 通信"); assert.equal(payload.record.category_id, "phone"); });
test("migration record URLs exactly match the original seven cards", () => {
  // Verified against public/index.html in baseline commit ad76ee0a354392612a2323743efa44f1514d4501.
  // Keep the fixture independent of the changing remote main branch or Git history.
  const sourceLinks = [
    "https://www.lifelinesupport.org/",
    "https://airtalkwireless.com/",
    "https://www.t-mobile.com/offers/free-trial",
    "https://www.visible.com/plans",
    "https://www.visible.com/free-trial",
    "https://www.chase.com/personal/offers/chase-total-checking-account-offer",
    "https://www.irs.gov/tin/itin/volunteer-income-tax-assistance-vita-sites-with-itin-services"
  ];
  const seed = readFileSync(new URL("../migrations/0002_seed.sql", import.meta.url), "utf8");
  const recordLinks = [...seed.matchAll(/^\('[^\n]*?'(https?:\/\/[^']+)'/gm)].map((match) => match[1]);
  assert.equal(sourceLinks.length, 7);
  assert.deepEqual(recordLinks, sourceLinks);
});
test("GET categories and sources are public", async () => { assert.equal((await worker.fetch(req("/api/categories"), env())).status, 200); assert.equal((await worker.fetch(req("/api/sources"), env())).status, 200); });
test("unknown API route is rejected", async () => { assert.equal((await worker.fetch(req("/api/nope"), env())).status, 404); });
test("all write methods require bearer and same origin", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const path = method === "PUT" ? "/api/records/r1" : "/api/sources";
    const response = await worker.fetch(req(path, { method, body: "{}", headers: { "content-type": "application/json" } }), env());
    assert.equal(response.status, 401, method);
  }
  const response = await worker.fetch(req("/api/sources", { method: "POST", body: JSON.stringify({ name: "x", url: "https://example.com" }), headers: { ...auth, origin: "https://evil.test" } }), env());
  assert.equal(response.status, 401);
});
test("missing admin secret fails closed", async () => { const e = env(); delete e.ADMIN_TOKEN; const response = await worker.fetch(req("/api/sources", { method: "POST", body: "{}", headers: auth }), e); assert.equal(response.status, 403); });
test("oversized request is rejected", async () => { const body = JSON.stringify({ name: "x", url: "https://example.com", padding: "x".repeat(33000) }); const response = await worker.fetch(req("/api/sources", { method: "POST", body, headers: auth }), env()); assert.equal(response.status, 400); });
test("record write accepts datetime-local input but stores a date", async () => { const response = await worker.fetch(req("/api/records", { method: "POST", body: JSON.stringify({ ...validRecord, verified_at: "2026-11-28T21:13" }), headers: auth }), env()); assert.equal(response.status, 201); assert.equal((await response.json()).record.verified_at, "2026-11-28"); });
test("sensitive values are rejected while public SSN terminology is allowed", async () => {
  const allowed = await worker.fetch(req("/api/records", { method: "POST", body: JSON.stringify({ ...validRecord, details: "SSN means Social Security number; see official eligibility guidance." }), headers: auth }), env());
  assert.equal(allowed.status, 201);
  const blocked = await worker.fetch(req("/api/records", { method: "POST", body: JSON.stringify({ ...validRecord, details: "Do not store SSN 123-45-6789" }), headers: auth }), env());
  assert.equal(blocked.status, 400);
});
test("API never falls back to asset for API paths", async () => { const response = await worker.fetch(req("/api/categories"), { ASSETS: { fetch: async () => new Response("wrong") } }); assert.equal(response.status, 503); });
