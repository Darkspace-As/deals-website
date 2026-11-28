CREATE TABLE IF NOT EXISTS private_folders (
 id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO private_folders(id,name) VALUES ('inbox','默认收藏夹');
CREATE TABLE IF NOT EXISTS private_bookmarks (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('record','radar','discovery')), ref_id TEXT NOT NULL,
 folder_id TEXT NOT NULL REFERENCES private_folders(id), title TEXT NOT NULL, url TEXT NOT NULL, amount TEXT, details TEXT,
 note TEXT NOT NULL DEFAULT '', tracking TEXT NOT NULL DEFAULT 'interested' CHECK(tracking IN ('interested','research','preparing','done','paused')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(kind,ref_id)
);
CREATE INDEX IF NOT EXISTS private_bookmarks_folder ON private_bookmarks(folder_id,updated_at);
CREATE TABLE IF NOT EXISTS private_notes (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS private_searches (
 id TEXT PRIMARY KEY, term TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
