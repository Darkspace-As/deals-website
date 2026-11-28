CREATE TABLE IF NOT EXISTS radar_sources (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
 kind TEXT NOT NULL CHECK(kind IN ('rss','page')), enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 next_check INTEGER NOT NULL DEFAULT 0, last_hash TEXT, last_checked TEXT, failures INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS radar_items (
 id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES radar_sources(id),
 title TEXT NOT NULL, url TEXT NOT NULL, fingerprint TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','dismissed')),
 detected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT,
 UNIQUE(source_id,fingerprint)
);
CREATE TABLE IF NOT EXISTS radar_runs (
 id INTEGER PRIMARY KEY AUTOINCREMENT, source_id TEXT NOT NULL REFERENCES radar_sources(id),
 outcome TEXT NOT NULL, item_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS radar_due ON radar_sources(enabled,next_check);
CREATE INDEX IF NOT EXISTS radar_pending ON radar_items(status,detected_at);
INSERT OR IGNORE INTO radar_sources(id,name,url,kind) VALUES
 ('fed-banking','美联储银行与消费者监管政策','https://www.federalreserve.gov/feeds/press_bcreg.xml','rss'),
 ('irs-news','IRS 新闻中心','https://www.irs.gov/newsroom','page');
