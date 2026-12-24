CREATE TABLE notification_cursors (
 stream TEXT PRIMARY KEY, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
 last_time TEXT NOT NULL, last_key TEXT NOT NULL
);
ALTER TABLE notification_deliveries ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
CREATE TABLE delivery_attempts (
 id INTEGER PRIMARY KEY, delivery_id INTEGER NOT NULL REFERENCES notification_deliveries(id),
 attempt INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(delivery_id,attempt)
);
INSERT INTO delivery_attempts(delivery_id,attempt,status,created_at)
 SELECT id,1,status,created_at FROM notification_deliveries;
CREATE TRIGGER delivery_start AFTER INSERT ON notification_deliveries BEGIN
 INSERT INTO delivery_attempts(delivery_id,attempt,status) VALUES(NEW.id,NEW.attempts,NEW.status);
END;
CREATE TRIGGER delivery_change AFTER UPDATE OF status ON notification_deliveries BEGIN
 INSERT INTO delivery_attempts(delivery_id,attempt,status) VALUES(NEW.id,NEW.attempts,NEW.status)
 ON CONFLICT(delivery_id,attempt) DO UPDATE SET status=excluded.status;
END;
CREATE INDEX notification_kind ON notifications(kind,id);
