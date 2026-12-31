-- Delete the marker once per dirty handle, even for bulk imports. A new
-- snapshot gets a fresh token so another API instance cannot reuse stale data.
CREATE TRIGGER submission_history_cache_insert AFTER INSERT ON judge_submission_history
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner = NEW.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER submission_history_cache_update AFTER UPDATE ON judge_submission_history
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner IN (OLD.user_id, NEW.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER submission_history_cache_delete AFTER DELETE ON judge_submission_history
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner = OLD.user_id;
END;
--> statement-breakpoint
-- REPLACE can silently delete a different user's row when an importer
-- supplies its primary key. Look up the old owner before that deletion.
CREATE TRIGGER submissions_history_cache_replace BEFORE INSERT ON submissions
WHEN NEW.id IS NOT NULL AND NEW.id <> -1
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner = (
    SELECT user_id FROM submissions WHERE id = NEW.id AND user_id <> NEW.user_id
  );
END;
--> statement-breakpoint
CREATE TRIGGER submissions_history_cache_insert AFTER INSERT ON submissions
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner = NEW.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER submissions_history_cache_update AFTER UPDATE ON submissions
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner IN (OLD.user_id, NEW.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER submissions_history_cache_delete AFTER DELETE ON submissions
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner = OLD.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER user_contest_states_history_cache_insert AFTER INSERT ON user_contest_states
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner = NEW.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER user_contest_states_history_cache_update AFTER UPDATE ON user_contest_states
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner IN (OLD.user_id, NEW.user_id);
END;
--> statement-breakpoint
CREATE TRIGGER user_contest_states_history_cache_delete AFTER DELETE ON user_contest_states
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner = OLD.user_id;
END;
--> statement-breakpoint
-- The problem-first submissions index limits invalidation to affected handles.
-- INSERT also covers a replacement by primary key with recursive triggers off.
CREATE TRIGGER problems_history_cache_insert AFTER INSERT ON problems
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner IN (
    SELECT user_id FROM submissions WHERE problem_id = NEW.id
  );
END;
--> statement-breakpoint
CREATE TRIGGER problems_history_cache_update AFTER UPDATE ON problems
WHEN OLD.id IS NOT NEW.id OR OLD.judge_id IS NOT NEW.judge_id
  OR OLD.contest_id IS NOT NEW.contest_id OR OLD.app_user_id IS NOT NEW.app_user_id
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner IN (
    SELECT user_id FROM submissions WHERE problem_id IN (OLD.id, NEW.id)
  );
END;
--> statement-breakpoint
CREATE TRIGGER problems_history_cache_delete AFTER DELETE ON problems
WHEN OLD.app_user_id IS NULL
BEGIN
  DELETE FROM training_versions WHERE scope = 'cf-history' AND owner IN (
    SELECT user_id FROM submissions WHERE problem_id = OLD.id
  );
END;
