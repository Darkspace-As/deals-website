CREATE TABLE IF NOT EXISTS system_jobs (
 job TEXT PRIMARY KEY, last_started TEXT NOT NULL, last_finished TEXT, outcome TEXT NOT NULL, executions INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS intel_content (
 document_id TEXT PRIMARY KEY REFERENCES discovery_documents(id), body TEXT NOT NULL DEFAULT '', content_kind TEXT NOT NULL,
 truncated INTEGER NOT NULL DEFAULT 0, fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, outcome TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS intel_ai_reports (
 day TEXT PRIMARY KEY, status TEXT NOT NULL, model TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', sources TEXT NOT NULL DEFAULT '[]',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS automation_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), auto_ai INTEGER NOT NULL DEFAULT 0 CHECK(auto_ai IN (0,1))
);
INSERT OR IGNORE INTO automation_settings(id) VALUES (1);
CREATE TABLE IF NOT EXISTS web_search_usage(day TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 10));
INSERT OR IGNORE INTO radar_sources(id,name,url,kind,enabled) VALUES
 ('chase-offer','Chase 开户优惠','https://www.chase.com/personal/offers/chase-total-checking-account-offer','page',1),
 ('visible-deals','Visible 手机优惠','https://www.visible.com/m/deals','page',1),
 ('visible-trial','Visible 试用条款','https://www.visible.com/m/legal/free-trial-terms','page',1),
 ('chase-secure','Chase Secure Banking 优惠','https://account.chase.com/consumer/banking/secure','page',0);
