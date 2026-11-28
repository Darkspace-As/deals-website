const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; frame-ancestors 'none'" };
const MAX_BODY_BYTES = 32 * 1024;
const MAX_FIELD = { title: 240, provider: 160, summary: 2000, amount: 500, details: 1000, tags: 12, tag: 80, name: 160 };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
function error(status, code) { return json({ error: code }, status); }
function textBytes(value) { return new TextEncoder().encode(value).length; }
function validText(value, max) { return typeof value === "string" && value.trim().length > 0 && textBytes(value) <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value); }
function containsSensitiveData(value) {
  if (typeof value !== "string") return false;
  const compact = value.replace(/[\s()\-+.]/g, "");
  return /(?:\b\d{3}-\d{2}-\d{4}\b|\b\d{9}\b|\b\d{13,19}\b|\b(?:otp|one[- ]?time\s+pass(?:code|word)|verification\s+code|security\s+code)\b[^\d]{0,12}\d{4,8}\b|\b(?:ssn|social\s+security\s+(?:number|no\.?|#)|bank\s+account\s+(?:number|no\.?|#)|routing\s+(?:number|no\.?|#)|credit\s+card\s+(?:number|no\.?|#))\b[^\d]{0,12}\d{4,19}\b|身份证(?:号码|号)?[^\d]{0,8}\d{6,18}|银行卡(?:号|号码)?[^\d]{0,8}\d{10,19}|手机号(?:码)?[^\d]{0,8}\d{7,15}|个人备注|private\s+note)/i.test(value)
    || /(?:^|[^\d])(?:\d[ -]?){12,18}\d(?!\d)/.test(value)
    || /(?:\bpassport(?:\s+(?:number|no\.?|#))?|护照(?:号码|号)?)\s*[:：#]?\s*(?=[a-z0-9-]{5,20}(?:\b|$))(?=[a-z0-9-]*\d)[a-z0-9-]{5,20}/i.test(value)
    || /(?:\b(?:itin|ssn|bank\s+account|routing|credit\s+card|debit\s+card)(?:\s+(?:number|no\.?|#))?|银行账号|银行账户|卡号|电话(?:号码|号)?|手机(?:号码|号)?)\s*[:：#]?\s*(?:\d[\s().+-]?){4,19}\d/i.test(value)
    || /(?:\b(?:password|passcode)\b|密码|验证码)\s*[:：=]\s*\S+/i.test(value)
    || /(?:\+?1)?[2-9]\d{9}/.test(compact)
    || /(?:\b(?:phone|mobile|telephone)\b[^\d]{0,12}\d[\d\s().+-]{7,}\d)/i.test(value);
}
function publicUrl(value) {
  if (typeof value !== "string" || textBytes(value) > 2048) return false;
  // Examine percent-encoded paths too; reject malformed or excessively nested encodings.
  let decoded = value;
  for (let i = 0; i < 5; i++) {
    if (containsSensitiveData(decoded)) return false;
    let next; try { next = decodeURIComponent(decoded); } catch { return false; }
    if (next === decoded) break;
    if (i === 4) return false;
    decoded = next;
  }
  let u;
  try { u = new URL(value); } catch { return false; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port || u.search || u.hash) return false;
  const host = u.hostname.toLowerCase().replace(/[\[\]]/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  // This phase stores links only; it never fetches them. Reject all IP literals.
  if (host.includes(":") || /^\d+(?:\.\d+){3}$/.test(host) || !host.includes(".")) return false;
  return true;
}
function validId(id) { return typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id); }
function normalizeDate(value) {
  if (typeof value !== "string") throw new Error("invalid_field");
  const date = value.trim().slice(0, 10);
  const parsed = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(date);
  if (!parsed) throw new Error("invalid_field");
  const instant = new Date(Date.UTC(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3])));
  if (instant.getUTCFullYear() !== Number(parsed[1]) || instant.getUTCMonth() !== Number(parsed[2]) - 1 || instant.getUTCDate() !== Number(parsed[3])) throw new Error("invalid_field");
  return date;
}

async function readBody(request) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new Error("body_too_large");
  if (!request.body) throw new Error("invalid_json");
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new Error("body_too_large"); }
    chunks.push(value);
  }
  const merged = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  const raw = new TextDecoder().decode(merged);
  try { return JSON.parse(raw); } catch { throw new Error("invalid_json"); }
}
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Bearer authentication is not ambient; browser requests must still pass the check below.
  try { return origin === new URL(request.url).origin; } catch { return false; }
}
async function tokenMatches(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  const a = new TextEncoder().encode(provided), b = new TextEncoder().encode(expected);
  const max = Math.max(a.length, b.length), limit = 512;
  let diff = a.length ^ b.length;
  for (let i = 0; i < limit; i++) diff |= (i < a.length ? a[i] : 0) ^ (i < b.length ? b[i] : 0);
  return max <= limit && diff === 0;
}
async function authorized(request, env) {
  // A missing or weak token can never enable writes. Production requires a securely
  // generated, separately configured secret; this check is not an entropy test.
  if (typeof env.ADMIN_TOKEN !== "string" || !/^[A-Za-z0-9_-]{32,512}$/.test(env.ADMIN_TOKEN) || !sameOrigin(request)) return false;
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer ([^\s]+)$/.exec(header);
  return !!match && await tokenMatches(match[1], env.ADMIN_TOKEN);
}
function requireString(body, key, max) {
  if (!validText(body[key], max) || containsSensitiveData(body[key])) throw new Error("invalid_field");
  return body[key].trim();
}
function recordInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid_body");
  const allowed = new Set(["title", "provider", "category_id", "summary", "amount", "details", "source_url", "tags", "verified_at"]);
  if (Object.keys(body).some(key => !allowed.has(key))) throw new Error("invalid_field");
  const record = {
    title: requireString(body, "title", MAX_FIELD.title), provider: requireString(body, "provider", MAX_FIELD.provider),
    category_id: requireString(body, "category_id", 64), summary: requireString(body, "summary", MAX_FIELD.summary),
    amount: requireString(body, "amount", MAX_FIELD.amount), details: requireString(body, "details", MAX_FIELD.details),
    source_url: body.source_url, tags: body.tags, verified_at: body.verified_at
  };
  if (!validId(record.category_id) || !publicUrl(record.source_url)) throw new Error("invalid_field");
  if (!Array.isArray(record.tags) || record.tags.length > MAX_FIELD.tags || record.tags.some(t => !validText(t, MAX_FIELD.tag) || containsSensitiveData(t))) throw new Error("invalid_field");
  if (containsSensitiveData(JSON.stringify(body))) throw new Error("invalid_field");
  record.verified_at = normalizeDate(record.verified_at);
  record.tags = record.tags.map(t => t.trim());
  return record;
}
function sourceInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid_body");
  if (Object.keys(body).some(key => !["name", "url"].includes(key))) throw new Error("invalid_field");
  const name = requireString(body, "name", MAX_FIELD.name);
  if (!publicUrl(body.url)) throw new Error("invalid_field");
  return { name, url: body.url };
}
function recordRow(row) {
  return { id: row.id, title: row.title, provider: row.provider, category: row.category, category_id: row.category_id, summary: row.summary, amount: row.amount, details: row.details, source_url: row.source_url, tags: JSON.parse(row.tags), verified_at: row.verified_at };
}
async function handleApi(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  if (!env.DB) return error(503, "database_unavailable");
  if (method === "GET" && path === "/api/categories") {
    const { results } = await env.DB.prepare("SELECT id, name FROM categories ORDER BY sort_order, id").all(); return json({ categories: results });
  }
  if (method === "GET" && path === "/api/records") {
    const { results } = await env.DB.prepare("SELECT r.id,r.title,r.provider,c.name AS category,r.category_id,r.summary,r.amount,r.details,r.source_url,r.tags,r.verified_at FROM records r JOIN categories c ON c.id=r.category_id ORDER BY r.sort_order,r.id").all(); return json({ records: results.map(recordRow) });
  }
  const recordMatch = /^\/api\/records\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path);
  if (method === "GET" && recordMatch) {
    const row = await env.DB.prepare("SELECT r.id,r.title,r.provider,c.name AS category,r.category_id,r.summary,r.amount,r.details,r.source_url,r.tags,r.verified_at FROM records r JOIN categories c ON c.id=r.category_id WHERE r.id=?").bind(recordMatch[1]).first(); return row ? json({ record: recordRow(row) }) : error(404, "not_found");
  }
  if (method === "GET" && path === "/api/sources") { const { results } = await env.DB.prepare("SELECT id,name,url FROM sources ORDER BY name,id").all(); return json({ sources: results }); }
  const writePath = ["/api/records", "/api/sources"].includes(path) || !!recordMatch;
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method) || !writePath) return error(404, "not_found");
  if (!(await authorized(request, env))) return error(env.ADMIN_TOKEN ? 401 : 403, env.ADMIN_TOKEN ? "unauthorized" : "admin_not_configured");
  if (!["POST", "PUT"].includes(method)) return error(404, "not_found");
  let body; try { body = await readBody(request); } catch (e) { return error(400, e.message === "body_too_large" ? "body_too_large" : "invalid_json"); }
  try {
    if (method === "POST" && path === "/api/sources") { const s = sourceInput(body), id = crypto.randomUUID(); await env.DB.prepare("INSERT INTO sources (id,name,url) VALUES (?,?,?)").bind(id,s.name,s.url).run(); return json({ source: { id, ...s } }, 201); }
    if (method === "POST" && path === "/api/records") { const r = recordInput(body), id = crypto.randomUUID(); await env.DB.prepare("INSERT INTO records (id,title,provider,category_id,summary,amount,details,source_url,tags,verified_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id,r.title,r.provider,r.category_id,r.summary,r.amount,r.details,r.source_url,JSON.stringify(r.tags),r.verified_at).run(); return json({ record: { id, ...r } }, 201); }
    if (method === "PUT" && recordMatch) { const r = recordInput(body); const result = await env.DB.prepare("UPDATE records SET title=?,provider=?,category_id=?,summary=?,amount=?,details=?,source_url=?,tags=?,verified_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(r.title,r.provider,r.category_id,r.summary,r.amount,r.details,r.source_url,JSON.stringify(r.tags),r.verified_at,recordMatch[1]).run(); if (!result.meta?.changes) return error(404, "not_found"); return json({ record: { id: recordMatch[1], ...r } }); }
  } catch (e) { return error(e.message === "invalid_body" || e.message === "invalid_field" ? 400 : 409, e.message === "invalid_body" || e.message === "invalid_field" ? e.message : "write_failed"); }
  return error(404, "not_found");
}
export default { async fetch(request, env) { try { if (new URL(request.url).pathname.startsWith("/api/")) return await handleApi(request, env); return env.ASSETS?.fetch(request) || error(404, "not_found"); } catch { return error(500, "internal_error"); } } };
export { handleApi, publicUrl, tokenMatches };
