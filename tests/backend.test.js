import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { publicUrl, tokenMatches } from "../src/index.js";

const TOKEN = "test-only-token-abcdefghijklmnopqrstuvwxyz-0123456789";
function dbMock() {
  const rows = {
    categories: [{ id: "phone", name: "手机 / 通信", sort_order: 1, archived_at: null }],
    tags: [],
    records: [{ id: "r1", title: "公开资料", provider: "官方", category: "手机 / 通信", category_id: "phone", summary: "公开说明", amount: "$0", details: "资格见来源", source_url: "https://example.com", tags: '["公开"]', verified_at: "2026-11-28", archived: 0 }],
    sources: []
  };
  const calls = [];
  const database = {
    rows, calls,
    prepare(sql) {
      let args = [];
      const statement = {
        sql,
        bind(...values) { args = values; calls.push({ sql, args }); return this; },
        async all() {
          if (sql.includes("FROM categories")) return { results: rows.categories.filter((row) => !sql.includes("archived_at IS NULL") || !row.archived_at) };
          if (sql.includes("FROM tags")) return { results: rows.tags };
          if (sql.includes("FROM sources")) return { results: rows.sources };
          if (sql.includes("FROM records")) return { results: rows.records };
          return { results: [] };
        },
        async first() {
          if (sql.includes("FROM categories")) return rows.categories.find((row) => row.id === args[0] && (!sql.includes("archived_at IS NULL") || !row.archived_at)) || null;
          if (sql.includes("FROM tags")) return rows.tags.find((row) => row.name.toLowerCase() === String(args[0]).toLowerCase()) || null;
          if (sql.includes("FROM records")) return rows.records.find((row) => row.id === args[0]) || null;
          return null;
        },
        async run() { return { meta: { changes: 1 } }; }
      };
      return statement;
    },
    async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); }
  };
  return database;
}
const env = (db = dbMock()) => ({ DB: db, ADMIN_TOKEN: TOKEN, ASSETS: { fetch: async () => new Response("asset") } });
const req = (path, init = {}) => new Request(`https://example.test${path}`, init);
const auth = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", origin: "https://example.test" };
const validRecord = { title: "公开资料", provider: "官方", category_id: "phone", summary: "公开说明", amount: "$0", details: "资格见来源", source_url: "https://example.com", tags: ["公开"], verified_at: "2026-11-28" };
const post = (path, body, headers = auth) => req(path, { method: "POST", body: JSON.stringify(body), headers });
const put = (path, body, headers = auth) => req(path, { method: "PUT", body: JSON.stringify(body), headers });

test("public URL rejects localhost and private IPs", () => { assert.equal(publicUrl("https://example.com/a"), true); assert.equal(publicUrl("http://localhost/a"), false); assert.equal(publicUrl("http://192.168.1.2/a"), false); });
test("token comparison accepts only exact token", async () => { assert.equal(await tokenMatches(TOKEN, TOKEN), true); assert.equal(await tokenMatches("wrong", TOKEN), false); });
test("public record responses include category name and category_id and no token", async () => { const response = await worker.fetch(req("/api/records"), env()); const payload = await response.json(); assert.equal(response.status, 200); assert.equal(payload.records[0].category, "手机 / 通信"); assert.equal(payload.records[0].category_id, "phone"); assert.equal(JSON.stringify(payload).includes(TOKEN), false); });
test("public record detail includes category and tags", async () => { const payload = await (await worker.fetch(req("/api/records/r1"), env())).json(); assert.equal(payload.record.category, "手机 / 通信"); assert.deepEqual(payload.record.tags, ["公开"]); });
test("migration record URLs exactly match the original seven cards", () => {
  const sourceLinks = ["https://www.lifelinesupport.org/", "https://airtalkwireless.com/", "https://www.t-mobile.com/offers/free-trial", "https://www.visible.com/plans", "https://www.visible.com/free-trial", "https://www.chase.com/personal/offers/chase-total-checking-account-offer", "https://www.irs.gov/tin/itin/volunteer-income-tax-assistance-vita-sites-with-itin-services"];
  const seed = readFileSync(new URL("../migrations/0002_seed.sql", import.meta.url), "utf8");
  const recordLinks = [...seed.matchAll(/^\('[^\n]*?'(https?:\/\/[^']+)'/gm)].map((match) => match[1]);
  assert.equal(sourceLinks.length, 7); assert.deepEqual(recordLinks, sourceLinks);
});
test("public catalog endpoints and unauthenticated admin boundary", async () => {
  const e = env();
  for (const path of ["/api/categories", "/api/tags", "/api/sources"]) assert.equal((await worker.fetch(req(path), e)).status, 200);
  for (const path of ["/api/admin/categories", "/api/admin/tags", "/api/admin/sources", "/api/admin/records"]) assert.equal((await worker.fetch(req(path), e)).status, 401, path);
  assert.equal((await worker.fetch(req("/api/admin/categories", { headers: auth }), e)).status, 200);
});
test("unknown API route is rejected", async () => { assert.equal((await worker.fetch(req("/api/nope"), env())).status, 404); });
test("all methods on write routes require bearer and same origin", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const path = method === "PUT" ? "/api/records/r1" : "/api/sources";
    const response = await worker.fetch(req(path, { method, body: "{}", headers: { "content-type": "application/json" } }), env());
    assert.equal(response.status, 401, method);
  }
  const response = await worker.fetch(post("/api/sources", { name: "x", url: "https://example.org" }, { ...auth, origin: "https://evil.test" }), env());
  assert.equal(response.status, 401);
});
test("missing admin secret fails closed", async () => { const e = env(); delete e.ADMIN_TOKEN; const response = await worker.fetch(post("/api/sources", { name: "x", url: "https://example.org" }), e); assert.equal(response.status, 403); });
test("oversized request is rejected", async () => { const body = JSON.stringify({ name: "x", url: "https://example.org", padding: "x".repeat(33000) }); const response = await worker.fetch(post("/api/sources", JSON.parse(body)), env()); assert.equal(response.status, 400); });
test("record write accepts datetime-local input but stores a date", async () => { const response = await worker.fetch(post("/api/records", { ...validRecord, verified_at: "2026-11-28T21:13" }), env()); assert.equal(response.status, 201); assert.equal((await response.json()).record.verified_at, "2026-11-28"); });
test("sensitive values are rejected while public SSN terminology is allowed", async () => {
  const allowed = await worker.fetch(post("/api/records", { ...validRecord, details: "SSN means Social Security number; see official eligibility guidance." }), env());
  assert.equal(allowed.status, 201);
  const blocked = await worker.fetch(post("/api/records", { ...validRecord, details: "Do not store SSN 123-45-6789" }), env());
  assert.equal(blocked.status, 400);
});
test("archived categories cannot be assigned to new records", async () => {
  const db = dbMock(); db.rows.categories[0].archived_at = "2026-11-28 00:00:00";
  assert.equal((await worker.fetch(post("/api/records", validRecord), env(db))).status, 400);
});
test("category and tag catalog creation is authenticated and validates order", async () => {
  const category = await worker.fetch(post("/api/admin/categories", { id: "visa", name: "签证", sort_order: 20 }), env());
  assert.equal(category.status, 201); assert.equal((await category.json()).category.id, "visa");
  const tag = await worker.fetch(post("/api/admin/tags", { name: "已核实", sort_order: 10 }), env());
  assert.equal(tag.status, 201); assert.ok((await tag.json()).tag.id);
  const bad = await worker.fetch(post("/api/admin/tags", { name: "Bad", sort_order: -1 }), env()); assert.equal(bad.status, 400);
});
test("sources can be saved with order and edited/archived reversibly", async () => {
  const db = dbMock();
  const created = await worker.fetch(post("/api/sources", { name: "公共来源", url: "https://example.org/public", sort_order: 15 }), env(db));
  assert.equal(created.status, 201);
  assert.ok(db.calls.some((call) => call.sql.includes("INSERT INTO sources") && call.args.includes(15)));
  const updated = await worker.fetch(put("/api/admin/sources/source-1", { name: "公共来源更新", url: "https://example.org/public", sort_order: 2, archived: true }), env(db));
  assert.equal(updated.status, 200); assert.equal((await updated.json()).source.archived, true);
});
test("records can be archived and restored without DELETE", async () => {
  const db = dbMock();
  const archived = await worker.fetch(post("/api/admin/records/r1/archive", { archived: true }), env(db));
  assert.equal(archived.status, 200); assert.equal((await archived.json()).archived, true);
  const restored = await worker.fetch(post("/api/admin/records/r1/archive", { archived: false }), env(db));
  assert.equal(restored.status, 200); assert.equal((await restored.json()).archived, false);
});
test("API never falls back to asset for API paths", async () => { const response = await worker.fetch(req("/api/categories"), { ASSETS: { fetch: async () => new Response("wrong") } }); assert.equal(response.status, 503); });
