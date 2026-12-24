CREATE TABLE `problem_progress` (
	`user_id` integer PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`built_revision` integer,
	`bits` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `training_versions` (
	`scope` text NOT NULL,
	`owner` integer NOT NULL,
	`token` text NOT NULL,
	PRIMARY KEY(`scope`, `owner`)
);
--> statement-breakpoint
-- Existing handles are built lazily. A revision check protects concurrent rebuilds.
INSERT INTO problem_progress (user_id, revision) SELECT DISTINCT user_id, 1 FROM submissions;
--> statement-breakpoint
INSERT INTO training_versions VALUES ('catalog', 0, lower(hex(randomblob(16)))),
 ('statistics', 0, lower(hex(randomblob(16)))), ('extras', 0, lower(hex(randomblob(16))));
--> statement-breakpoint
CREATE TRIGGER submissions_training_insert AFTER INSERT ON submissions
BEGIN
  INSERT INTO problem_progress (user_id, revision) VALUES (NEW.user_id, 1)
  ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER user_contest_states_training_insert AFTER INSERT ON user_contest_states
WHEN NEW.simulated = 1
BEGIN
  INSERT INTO training_versions VALUES ('simulation', NEW.user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER app_user_problem_reviews_training_insert AFTER INSERT ON app_user_problem_reviews
BEGIN
  INSERT INTO training_versions VALUES ('review', NEW.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER problems_training_insert AFTER INSERT ON problems
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN NEW.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER problem_tags_training_insert AFTER INSERT ON problem_tags
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN (SELECT judge FROM problems WHERE id = NEW.problem_id) = 'codeforces' THEN 'catalog' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER submissions_training_update AFTER UPDATE ON submissions
WHEN OLD.user_id IS NOT NEW.user_id OR OLD.problem_id IS NOT NEW.problem_id OR OLD.status IS NOT NEW.status
BEGIN
  INSERT INTO problem_progress (user_id, revision) VALUES (NEW.user_id, 1)
  ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER user_contest_states_training_update AFTER UPDATE ON user_contest_states
WHEN OLD.simulated IS NOT NEW.simulated OR OLD.contest_id IS NOT NEW.contest_id OR OLD.user_id IS NOT NEW.user_id
BEGIN
  INSERT INTO training_versions VALUES ('simulation', NEW.user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER app_user_problem_reviews_training_update AFTER UPDATE ON app_user_problem_reviews
WHEN OLD.status IS NOT NEW.status OR OLD.problem_id IS NOT NEW.problem_id OR OLD.app_user_id IS NOT NEW.app_user_id
BEGIN
  INSERT INTO training_versions VALUES ('review', NEW.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER problems_training_update AFTER UPDATE ON problems
WHEN OLD.judge_id IS NOT NEW.judge_id OR OLD.judge IS NOT NEW.judge OR OLD.name IS NOT NEW.name OR OLD.link IS NOT NEW.link OR OLD.contest_id IS NOT NEW.contest_id
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope IN (
    CASE WHEN NEW.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END,
    CASE WHEN OLD.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END
  );
END;
--> statement-breakpoint
CREATE TRIGGER problem_tags_training_update AFTER UPDATE ON problem_tags
WHEN OLD.problem_id IS NOT NEW.problem_id OR OLD.tag IS NOT NEW.tag
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope IN (
    CASE WHEN (SELECT judge FROM problems WHERE id = NEW.problem_id) = 'codeforces' THEN 'catalog' ELSE 'extras' END,
    CASE WHEN (SELECT judge FROM problems WHERE id = OLD.problem_id) = 'codeforces' THEN 'catalog' ELSE 'extras' END
  );
END;
--> statement-breakpoint
CREATE TRIGGER contests_training_update AFTER UPDATE ON contests
WHEN OLD.name IS NOT NEW.name OR OLD.judge IS NOT NEW.judge
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope IN (
    CASE WHEN NEW.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END,
    CASE WHEN OLD.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END
  );
END;
--> statement-breakpoint
CREATE TRIGGER submissions_training_delete AFTER DELETE ON submissions
BEGIN
  INSERT INTO problem_progress (user_id, revision) VALUES (OLD.user_id, 1)
  ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER user_contest_states_training_delete AFTER DELETE ON user_contest_states
WHEN OLD.simulated = 1
BEGIN
  INSERT INTO training_versions VALUES ('simulation', OLD.user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER app_user_problem_reviews_training_delete AFTER DELETE ON app_user_problem_reviews
BEGIN
  INSERT INTO training_versions VALUES ('review', OLD.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER problems_training_delete AFTER DELETE ON problems
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN OLD.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER problem_tags_training_delete AFTER DELETE ON problem_tags
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN (SELECT judge FROM problems WHERE id = OLD.problem_id) = 'codeforces' THEN 'catalog' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER submissions_previous_handle_update AFTER UPDATE ON submissions
WHEN OLD.user_id IS NOT NEW.user_id
BEGIN
  INSERT INTO problem_progress (user_id, revision) VALUES (OLD.user_id, 1)
  ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER problems_statistics_update AFTER UPDATE ON problems
WHEN OLD.rating IS NOT NEW.rating OR OLD.solve_percentage IS NOT NEW.solve_percentage
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16)))
  WHERE scope = CASE WHEN NEW.judge = 'codeforces' THEN 'statistics' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER user_contest_states_previous_handle AFTER UPDATE OF user_id ON user_contest_states
WHEN OLD.user_id IS NOT NEW.user_id AND OLD.simulated = 1
BEGIN
  INSERT INTO training_versions VALUES ('simulation', OLD.user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER app_user_problem_reviews_previous_owner AFTER UPDATE OF app_user_id ON app_user_problem_reviews
WHEN OLD.app_user_id IS NOT NEW.app_user_id
BEGIN
  INSERT INTO training_versions VALUES ('review', OLD.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
-- Contest recency breaks sort ties for simulated rows outside the shared list.
CREATE TRIGGER contests_training_order AFTER UPDATE OF updated_at ON contests
WHEN OLD.updated_at IS NOT NEW.updated_at
BEGIN
  INSERT INTO training_versions (scope, owner, token)
  SELECT 'simulation', user_id, lower(hex(randomblob(16))) FROM user_contest_states
  WHERE contest_id = NEW.id AND simulated = 1
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
