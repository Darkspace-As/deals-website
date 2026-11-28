PRAGMA foreign_keys = ON;

-- Preserve existing rows and relationships. Archiving is reversible; no records are deleted.
ALTER TABLE categories ADD COLUMN archived_at TEXT;
ALTER TABLE sources ADD COLUMN archived_at TEXT;
ALTER TABLE sources ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE records ADD COLUMN archived_at TEXT;

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 64),
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(name) BETWEEN 1 AND 80),
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS record_tags (
  record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id),
  PRIMARY KEY (record_id, tag_id)
);

-- Backfill the normalized tag catalogue and its links from the original JSON arrays.
INSERT OR IGNORE INTO tags (id, name)
SELECT lower(hex(randomblob(16))), trim(j.value)
FROM records AS r, json_each(r.tags) AS j
WHERE typeof(j.value) = 'text' AND length(trim(j.value)) BETWEEN 1 AND 80
GROUP BY trim(j.value);

INSERT OR IGNORE INTO record_tags (record_id, tag_id)
SELECT r.id, t.id
FROM records AS r, json_each(r.tags) AS j, tags AS t
WHERE typeof(j.value) = 'text' AND t.name = trim(j.value);

CREATE INDEX IF NOT EXISTS categories_active_idx ON categories(archived_at, sort_order, id);
CREATE INDEX IF NOT EXISTS sources_active_idx ON sources(archived_at, sort_order, name);
CREATE INDEX IF NOT EXISTS records_active_idx ON records(archived_at, sort_order, id);
CREATE INDEX IF NOT EXISTS tags_active_idx ON tags(archived_at, sort_order, name);
CREATE INDEX IF NOT EXISTS record_tags_tag_idx ON record_tags(tag_id, record_id);
