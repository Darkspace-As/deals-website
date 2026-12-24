import {systemApi,jobs,runLogged,moduleRun,SupersededJob} from "./system.js";
import {assistantApi} from "./assistant.js";
import {notificationApi,recordScheduledFailure} from "./notifications.js";
import {personalApi} from "./personal.js";
import {qualityApi,effectiveStatus} from "./quality.js";
import {discoveryApi} from "./discovery.js";
import {radarApi} from "./radar.js";
const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'"
};
const MAX_BODY_BYTES = 32 * 1024;
const MAX_FIELD = { title: 240, provider: 160, summary: 2000, amount: 500, details: 1000, tags: 12, tag: 80, name: 160 };
const RECORD_SELECT = `
  SELECT r.id,r.sort_order,r.title,r.provider,c.name AS category,r.category_id,r.summary,r.amount,r.details,
    r.source_url,
    COALESCE((SELECT json_group_array(t.name) FROM record_tags rt JOIN tags t ON t.id=rt.tag_id WHERE rt.record_id=r.id), r.tags) AS tags,
    r.verified_at, r.review_status, r.expires_at, r.archived_at IS NOT NULL AS archived
  FROM records r JOIN categories c ON c.id=r.category_id`;

function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS }); }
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
  let decoded = value;
  for (let i = 0; i < 5; i++) {
    if (containsSensitiveData(decoded)) return false;
    let next;
    try { next = decodeURIComponent(decoded); } catch { return false; }
    if (next === decoded) break;
    if (i === 4) return false;
    decoded = next;
  }
  let u;
  try { u = new URL(value); } catch { return false; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port || u.search || u.hash) return false;
  const host = u.hostname.toLowerCase().replace(/[\[\]]/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  // Phase one stores public links; it never fetches them. This is not an SSRF defense for a future crawler.
  if (host.includes(":") || /^\d+(?:\.\d+){3}$/.test(host) || !host.includes(".")) return false;
  return true;
}
function validId(id) { return typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id); }
function newId() { return crypto.randomUUID().replaceAll("-", ""); }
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
  try { return JSON.parse(new TextDecoder().decode(merged)); } catch { throw new Error("invalid_json"); }
}
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Bearer authentication is non-ambient; browser callers with Origin are checked strictly.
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
  if (typeof env.ADMIN_TOKEN !== "string" || !/^[A-Za-z0-9_-]{32,512}$/.test(env.ADMIN_TOKEN) || !sameOrigin(request)) return false;
  const match = /^Bearer ([^\s]+)$/.exec(request.headers.get("authorization") || "");
  return !!match && await tokenMatches(match[1], env.ADMIN_TOKEN);
}
function requireString(body, key, max) {
  if (!validText(body[key], max) || containsSensitiveData(body[key])) throw new Error("invalid_field");
  return body[key].trim();
}
function onlyKeys(body, keys) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid_body");
  if (Object.keys(body).some(key => !keys.includes(key))) throw new Error("invalid_field");
}
function validSortOrder(value) { return Number.isInteger(value) && value >= 0 && value <= 100000; }
function validArchived(value) { return value === undefined || typeof value === "boolean"; }
function recordInput(body) {
  onlyKeys(body, ["title", "provider", "category_id", "summary", "amount", "details", "source_url", "tags", "verified_at"]);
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
  const lowerTags = record.tags.map(t => t.toLocaleLowerCase());
  if (new Set(lowerTags).size !== lowerTags.length) throw new Error("invalid_field");
  return record;
}
function sourceInput(body, { update = false } = {}) {
  onlyKeys(body, update ? ["name", "url", "sort_order", "archived"] : ["name", "url", "sort_order"]);
  const source = { name: requireString(body, "name", MAX_FIELD.name), url: body.url };
  if (!publicUrl(source.url)) throw new Error("invalid_field");
  if (update) {
    if (!validSortOrder(body.sort_order) || !validArchived(body.archived)) throw new Error("invalid_field");
    source.sort_order = body.sort_order;
    if (body.archived !== undefined) source.archived = body.archived;
  } else if (body.sort_order !== undefined) {
    if (!validSortOrder(body.sort_order)) throw new Error("invalid_field");
    source.sort_order = body.sort_order;
  }
  return source;
}
function namedInput(body, { update = false, category = false } = {}) {
  const keys = update ? ["name", "sort_order", "archived"] : (category ? ["id", "name", "sort_order"] : ["name", "sort_order"]);
  onlyKeys(body, keys);
  const result = { name: requireString(body, "name", category ? MAX_FIELD.name : MAX_FIELD.tag) };
  if (!validSortOrder(body.sort_order)) throw new Error("invalid_field");
  result.sort_order = body.sort_order;
  if (!update && category && body.id !== undefined) {
    if (!validId(body.id)) throw new Error("invalid_field");
    result.id = body.id;
  }
  if (update) {
    if (!validArchived(body.archived)) throw new Error("invalid_field");
    if (body.archived !== undefined) result.archived = body.archived;
  }
  return result;
}
function recordRow(row, { includeArchived = false } = {}) {
  const value = { id: row.id, title: row.title, provider: row.provider, category: row.category, category_id: row.category_id, summary: row.summary, amount: row.amount, details: row.details, source_url: row.source_url, tags: JSON.parse(row.tags || "[]"), verified_at: row.verified_at, review_status: effectiveStatus(row), expires_at: row.expires_at ?? null };
  if (includeArchived) value.archived = Boolean(row.archived);
  return value;
}
async function runBatch(db, statements) {
  if (typeof db.batch === "function") return db.batch(statements);
  const results = [];
  for (const statement of statements) results.push(await statement.run());
  return results;
}
function tagStatements(db, recordId, tags) {
  const statements = [];
  for (const name of tags) {
    const id = newId();
    statements.push(db.prepare("INSERT OR IGNORE INTO tags (id,name) VALUES (?,?)").bind(id, name));
    statements.push(db.prepare("INSERT OR IGNORE INTO record_tags (record_id,tag_id) SELECT ?,id FROM tags WHERE name=? COLLATE NOCASE AND archived_at IS NULL").bind(recordId, name));
  }
  return statements;
}
async function validateRecordRelations(db, record) {
  const category = await db.prepare("SELECT id FROM categories WHERE id=? AND archived_at IS NULL").bind(record.category_id).first();
  if (!category) throw new Error("invalid_field");
  for (const name of record.tags) {
    const existing = await db.prepare("SELECT id,archived_at FROM tags WHERE name=? COLLATE NOCASE").bind(name).first();
    if (existing?.archived_at) throw new Error("invalid_field");
  }
}
async function writeRecord(db, method, id, record) {
  await validateRecordRelations(db, record);
  const serializedTags = JSON.stringify(record.tags);
  if (method === "POST") {
    const recordId = newId();
    const statements = [db.prepare("INSERT INTO records (id,title,provider,category_id,summary,amount,details,source_url,tags,verified_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(recordId, record.title, record.provider, record.category_id, record.summary, record.amount, record.details, record.source_url, serializedTags, record.verified_at), ...tagStatements(db, recordId, record.tags)];
    await runBatch(db, statements);
    return { id: recordId, ...record };
  }
  const found = await db.prepare("SELECT id FROM records WHERE id=?").bind(id).first();
  if (!found) return null;
  const statements = [
    db.prepare("UPDATE records SET title=?,provider=?,category_id=?,summary=?,amount=?,details=?,source_url=?,tags=?,verified_at=?,review_status='needs_review',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(record.title, record.provider, record.category_id, record.summary, record.amount, record.details, record.source_url, serializedTags, record.verified_at, id),
    db.prepare("DELETE FROM record_tags WHERE record_id=?").bind(id),
    ...tagStatements(db, id, record.tags)
  ];
  await runBatch(db, statements);
  return { id, ...record };
}
function archivedSql(value) { return value ? "CURRENT_TIMESTAMP" : "NULL"; }
async function handleApi(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  if (!env.DB) return error(503, "database_unavailable");

  if (method === "GET" && path === "/api/categories") {
    const { results } = await env.DB.prepare("SELECT id,name,sort_order FROM categories WHERE archived_at IS NULL ORDER BY sort_order,id").all();
    return json({ categories: results });
  }
  if (method === "GET" && path === "/api/tags") {
    const { results } = await env.DB.prepare("SELECT id,name,sort_order FROM tags WHERE archived_at IS NULL ORDER BY sort_order,name").all();
    return json({ tags: results });
  }
  if (method === "GET" && path === "/api/records") {
    const value=url.searchParams.get('page')??'1';
    if(!/^[1-9]\d{0,6}$/.test(value))return error(400,'invalid_page');
    const page=Number(value),size=50;
    const cursors=url.searchParams.getAll('cursor');
    const cursor=cursors[0]?.match(/^(-?\d{1,15}):([a-z0-9][a-z0-9_-]{0,63})$/);
    if(cursors.length&&(!cursor||cursors.length!==1||url.searchParams.has('page')))return error(400,'invalid_cursor');
    const anonymous=!request.headers.has('authorization')&&!request.headers.has('cookie');
    const cache=anonymous&&page===1&&!url.search&&typeof caches!=='undefined'?caches.default:null;
    const key=new Request(new URL('/api/records?page=1',url));
    if(cache){
      const hit=await cache.match(key).catch(()=>null);
      if(hit)return hit;
    }
    // Keep numeric pages for older clients. The home page seeks on public_order
    // so archiving an earlier row cannot shift the next page past an item.
    const seek=cursor?' AND (r.sort_order,r.id)>(?,?)':'';
    const args=cursor?[Number(cursor[1]),cursor[2],size+1,0]:[size+1,(page-1)*size];
    const {results}=await env.DB.prepare(`${RECORD_SELECT} WHERE r.archived_at IS NULL${seek} ORDER BY r.sort_order,r.id LIMIT ? OFFSET ?`).bind(...args).all();
    const last=results.length>size?results[size-1]:null;
    const response=json({records:results.slice(0,size).map(recordRow),next:last&&!cursor?page+1:null,
      nextCursor:last?last.sort_order+':'+last.id:null});
    if(cache&&results.length<=size){
      response.headers.set('cache-control','public, max-age=30');
      await cache.put(key,response.clone()).catch(()=>{});
    }
    return response;
  }
  const recordMatch = /^\/api\/records\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path);
  if (method === "GET" && recordMatch) {
    const row = await env.DB.prepare(`${RECORD_SELECT} WHERE r.id=? AND r.archived_at IS NULL`).bind(recordMatch[1]).first();
    return row ? json({ record: recordRow(row) }) : error(404, "not_found");
  }
  if (method === "GET" && path === "/api/sources") {
    const { results } = await env.DB.prepare("SELECT id,name,url,sort_order FROM sources WHERE archived_at IS NULL ORDER BY sort_order,name,id").all();
    return json({ sources: results });
  }

  const adminLists = {
    "/api/admin/categories": ["categories", "SELECT id,name,sort_order,archived_at IS NOT NULL AS archived FROM categories ORDER BY sort_order,id"],
    "/api/admin/tags": ["tags", "SELECT id,name,sort_order,archived_at IS NOT NULL AS archived FROM tags ORDER BY sort_order,name"],
    "/api/admin/sources": ["sources", "SELECT id,name,url,sort_order,archived_at IS NOT NULL AS archived FROM sources ORDER BY sort_order,name,id"],
    "/api/admin/records": ["records", `${RECORD_SELECT} ORDER BY r.archived_at IS NOT NULL,r.sort_order,r.id`]
  };
  if (method === "GET" && adminLists[path]) {
    if (!(await authorized(request, env))) return error(env.ADMIN_TOKEN ? 401 : 403, env.ADMIN_TOKEN ? "unauthorized" : "admin_not_configured");
    const [key, sql] = adminLists[path], { results } = await env.DB.prepare(sql).all();
    return json({ [key]: key === "records" ? results.map(row => recordRow(row, { includeArchived: true })) : results.map(row => key === "sources" || key === "categories" || key === "tags" ? { ...row, archived: Boolean(row.archived) } : row) });
  }

  const recordWriteMatch = /^\/api\/records\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path);
  const archiveRecordMatch = /^\/api\/admin\/records\/([a-z0-9][a-z0-9_-]{0,63})\/archive$/.exec(path);
  const categoryWriteMatch = /^\/api\/admin\/categories\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path);
  const tagWriteMatch = /^\/api\/admin\/tags\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path);
  const sourceWriteMatch = /^\/api\/admin\/sources\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path);
  const writePath = ["/api/records", "/api/sources", "/api/admin/categories", "/api/admin/tags"].includes(path) || !!recordWriteMatch || !!archiveRecordMatch || !!categoryWriteMatch || !!tagWriteMatch || !!sourceWriteMatch;
  if (!writePath) return error(404, "not_found");
  if (!(await authorized(request, env))) return error(env.ADMIN_TOKEN ? 401 : 403, env.ADMIN_TOKEN ? "unauthorized" : "admin_not_configured");
  if (!["POST", "PUT"].includes(method)) return error(404, "not_found");
  let body;
  try { body = await readBody(request); }
  catch (e) { return error(400, e.message === "body_too_large" ? "body_too_large" : "invalid_json"); }

  try {
    if (method === "POST" && path === "/api/sources") {
      const source = sourceInput(body), id = newId();
      await env.DB.prepare("INSERT INTO sources (id,name,url,sort_order) VALUES (?,?,?,?)").bind(id, source.name, source.url, source.sort_order ?? 0).run();
      return json({ source: { id, ...source } }, 201);
    }
    if (method === "POST" && path === "/api/records") {
      const record = recordInput(body), saved = await writeRecord(env.DB, "POST", "", record);
      return json({ record: saved }, 201);
    }
    if (method === "PUT" && recordWriteMatch) {
      const record = recordInput(body), saved = await writeRecord(env.DB, "PUT", recordWriteMatch[1], record);
      return saved ? json({ record: saved }) : error(404, "not_found");
    }
    if (method === "POST" && path === "/api/admin/categories") {
      const category = namedInput(body, { category: true }), id = category.id || newId();
      await env.DB.prepare("INSERT INTO categories (id,name,sort_order) VALUES (?,?,?)").bind(id, category.name, category.sort_order).run();
      return json({ category: { id, name: category.name, sort_order: category.sort_order, archived: false } }, 201);
    }
    if (method === "PUT" && categoryWriteMatch) {
      const category = namedInput(body, { update: true, category: true });
      const sql = category.archived === undefined
        ? "UPDATE categories SET name=?,sort_order=? WHERE id=?"
        : `UPDATE categories SET name=?,sort_order=?,archived_at=${archivedSql(category.archived)} WHERE id=?`;
      const args = category.archived === undefined ? [category.name, category.sort_order, categoryWriteMatch[1]] : [category.name, category.sort_order, categoryWriteMatch[1]];
      const result = await env.DB.prepare(sql).bind(...args).run();
      if (!result.meta?.changes) return error(404, "not_found");
      return json({ category: { id: categoryWriteMatch[1], ...category, archived: Boolean(category.archived) } });
    }
    if (method === "POST" && path === "/api/admin/tags") {
      const tag = namedInput(body), id = newId();
      await env.DB.prepare("INSERT INTO tags (id,name,sort_order) VALUES (?,?,?)").bind(id, tag.name, tag.sort_order).run();
      return json({ tag: { id, ...tag, archived: false } }, 201);
    }
    if (method === "PUT" && tagWriteMatch) {
      const tag = namedInput(body, { update: true });
      const sql = tag.archived === undefined
        ? "UPDATE tags SET name=?,sort_order=? WHERE id=?"
        : `UPDATE tags SET name=?,sort_order=?,archived_at=${archivedSql(tag.archived)} WHERE id=?`;
      const update = env.DB.prepare(sql).bind(tag.name, tag.sort_order, tagWriteMatch[1]);
      const statements = [update, env.DB.prepare("UPDATE records SET tags=(SELECT json_group_array(t.name) FROM record_tags rt JOIN tags t ON t.id=rt.tag_id WHERE rt.record_id=records.id) WHERE id IN (SELECT record_id FROM record_tags WHERE tag_id=?)").bind(tagWriteMatch[1])];
      const results = await runBatch(env.DB, statements);
      if (!results[0]?.meta?.changes) return error(404, "not_found");
      return json({ tag: { id: tagWriteMatch[1], ...tag, archived: Boolean(tag.archived) } });
    }
    if (method === "PUT" && sourceWriteMatch) {
      const source = sourceInput(body, { update: true });
      const sql = source.archived === undefined
        ? "UPDATE sources SET name=?,url=?,sort_order=? WHERE id=?"
        : `UPDATE sources SET name=?,url=?,sort_order=?,archived_at=${archivedSql(source.archived)} WHERE id=?`;
      const result = await env.DB.prepare(sql).bind(source.name, source.url, source.sort_order, sourceWriteMatch[1]).run();
      if (!result.meta?.changes) return error(404, "not_found");
      return json({ source: { id: sourceWriteMatch[1], ...source, archived: Boolean(source.archived) } });
    }
    if (method === "POST" && archiveRecordMatch) {
      onlyKeys(body, ["archived"]);
      if (typeof body.archived !== "boolean") throw new Error("invalid_field");
      const result = await env.DB.prepare(`UPDATE records SET archived_at=${archivedSql(body.archived)},updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(archiveRecordMatch[1]).run();
      if (!result.meta?.changes) return error(404, "not_found");
      return json({ id: archiveRecordMatch[1], archived: body.archived });
    }
  } catch (e) {
    const invalid = ["invalid_body", "invalid_field"].includes(e.message);
    return error(invalid ? 400 : 409, invalid ? e.message : "write_failed");
  }
  return error(404, "not_found");
}

export function scheduledJobName(event) {
  const legacy={"7 * * * *":"radar","17 * * * *":"notifications","27 * * * *":"discovery","37 * * * *":"quality","47 * * * *":"intelligence"};
  if(Object.hasOwn(legacy,event.cron))return legacy[event.cron];
  if(event.cron!=="7,17,27,37,47 * * * *"||!Number.isFinite(event.scheduledTime))return null;
  return ({7:"radar",17:"notifications",27:"discovery",37:"quality",47:"intelligence"})[new Date(event.scheduledTime).getUTCMinutes()]||null;
}

export default {
  async scheduled(event, env, ctx) {
    const name=scheduledJobName(event);if(!name)return;
    ctx.waitUntil(Promise.resolve().then(()=>runLogged(env,name,jobs(env,containsSensitiveData)[name])).catch(async e=>{if(e instanceof SupersededJob)return;try{await recordScheduledFailure(env,name);}catch{}throw Error('scheduled_job_failed');}));
  },
  async fetch(request, env) {
    try {
      const run=name=>moduleRun(env,name,containsSensitiveData,json,error);
      if (/^\/api\/admin\/system(?:\/|$)/.test(new URL(request.url).pathname)) return await systemApi(request,env,{authorized,json,error,readBody,containsSensitiveData});
      if (/^\/api\/admin\/assistant(?:\/|$)/.test(new URL(request.url).pathname)) return await assistantApi(request, env, {authorized,json,error,readBody,containsSensitiveData});
      if (/^\/api\/admin\/notifications(?:\/|$)/.test(new URL(request.url).pathname)) return await notificationApi(request, env, {run,authorized,json,error,readBody,containsSensitiveData});
      if (/^\/api\/admin\/personal(?:\/|$)/.test(new URL(request.url).pathname)) return await personalApi(request, env, {authorized,json,error,readBody,containsSensitiveData});
      if (/^\/api\/admin\/quality(?:\/|$)/.test(new URL(request.url).pathname)) return await qualityApi(request, env, {run,authorized,json,error,readBody,publicUrl,requireString,containsSensitiveData,normalizeDate,recordInput,validateRecordRelations,tagStatements,newId});
      if (/^\/api\/admin\/discovery(?:\/|$)/.test(new URL(request.url).pathname)) return await discoveryApi(request, env, {run,authorized,json,error,readBody,containsSensitiveData});
      if (/^\/api\/admin\/radar(?:\/|$)/.test(new URL(request.url).pathname)) return await radarApi(request, env, {run,authorized,json,error,readBody});
      if (new URL(request.url).pathname.startsWith("/api/")) return await handleApi(request, env);
      return env.ASSETS?.fetch(request) || error(404, "not_found");
    } catch { return error(500, "internal_error"); }
  }
};
export { handleApi, publicUrl, tokenMatches, recordInput, sourceInput };
