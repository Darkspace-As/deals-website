ALTER TABLE system_jobs ADD COLUMN lease TEXT;
CREATE TABLE system_runs (
 id INTEGER PRIMARY KEY, job TEXT NOT NULL, execution INTEGER NOT NULL,
 started TEXT NOT NULL, finished TEXT, outcome TEXT NOT NULL,
 UNIQUE(job, execution)
);
INSERT INTO system_runs(job,execution,started,finished,outcome)
 SELECT job,executions,last_started,last_finished,outcome FROM system_jobs;

-- History and lease ownership change in the same SQLite statement.
CREATE TRIGGER job_first AFTER INSERT ON system_jobs BEGIN
 INSERT INTO system_runs(job,execution,started,outcome)
 VALUES(NEW.job,NEW.executions,NEW.last_started,NEW.outcome);
END;
CREATE TRIGGER job_claim AFTER UPDATE OF executions ON system_jobs BEGIN
 UPDATE system_runs SET outcome='timeout',finished=CURRENT_TIMESTAMP
 WHERE job=OLD.job AND execution=OLD.executions AND outcome='running';
 INSERT INTO system_runs(job,execution,started,outcome)
 VALUES(NEW.job,NEW.executions,NEW.last_started,NEW.outcome);
END;
CREATE TRIGGER job_finish AFTER UPDATE OF last_finished ON system_jobs
WHEN NEW.last_finished IS NOT NULL BEGIN
 UPDATE system_runs SET outcome=NEW.outcome,finished=NEW.last_finished
 WHERE job=NEW.job AND execution=NEW.executions;
END;
CREATE INDEX radar_window ON radar_items(detected_at,id);
CREATE INDEX discovery_window ON discovery_documents(detected_at,id);
CREATE INDEX match_doc ON discovery_matches(document_id,keyword_id);
CREATE INDEX version_window ON record_versions(event,created_at,id);
