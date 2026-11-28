CREATE TABLE IF NOT EXISTS discovery_keywords (
 id TEXT PRIMARY KEY, term TEXT NOT NULL UNIQUE COLLATE NOCASE, category TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), next_check INTEGER NOT NULL DEFAULT 0,
 failures INTEGER NOT NULL DEFAULT 0, last_checked TEXT
);
CREATE TABLE IF NOT EXISTS discovery_documents (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL UNIQUE, published TEXT, kind TEXT NOT NULL,
 detected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','dismissed'))
);
CREATE TABLE IF NOT EXISTS discovery_matches (
 keyword_id TEXT NOT NULL REFERENCES discovery_keywords(id), document_id TEXT NOT NULL REFERENCES discovery_documents(id),
 PRIMARY KEY(keyword_id,document_id)
);
CREATE TABLE IF NOT EXISTS discovery_runs (
 id INTEGER PRIMARY KEY AUTOINCREMENT, keyword_id TEXT NOT NULL REFERENCES discovery_keywords(id),
 outcome TEXT NOT NULL, item_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS discovery_due ON discovery_keywords(enabled,next_check);
CREATE INDEX IF NOT EXISTS discovery_status ON discovery_documents(status,detected_at);
INSERT OR IGNORE INTO discovery_keywords(id,term,category) VALUES
 ('itin','Individual Taxpayer Identification Number','税务 / ITIN'),
 ('esim','Lifeline','手机 / 通信'),
 ('bank','bank account','金融 / 银行');
INSERT OR IGNORE INTO radar_sources(id,name,url,kind,enabled) VALUES
 ('fed-all','美联储全部新闻','https://www.federalreserve.gov/feeds/press_all.xml','rss',0),
 ('cfpb-news','CFPB 消费者金融保护局新闻','https://www.consumerfinance.gov/about-us/newsroom/','page',0);
