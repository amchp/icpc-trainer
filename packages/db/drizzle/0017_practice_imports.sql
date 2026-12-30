CREATE TABLE `practice_imports` (
	`app_user_id` integer NOT NULL,
	`contest_id` integer NOT NULL,
	`cutoff` integer NOT NULL,
	PRIMARY KEY(`app_user_id`, `contest_id`),
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `judge_submission_history` ADD `is_practice` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_contest_states` ADD `practice_only` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX `history_user_contest_idx` ON `judge_submission_history` (`user_id`,`judge_contest_id`);
--> statement-breakpoint
CREATE TRIGGER practice_imports_insert AFTER INSERT ON practice_imports
WHEN NEW.cutoff > 0
BEGIN
  INSERT INTO training_versions VALUES ('upsolving', NEW.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
-- A change of mode can happen without changing the two-problem flag.
CREATE TRIGGER contest_practice_update AFTER UPDATE OF practice_only ON user_contest_states
WHEN OLD.practice_only IS NOT NEW.practice_only
BEGIN
  INSERT INTO training_versions VALUES ('simulation', NEW.user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
-- A second profile with just one problem can establish a timed run.
CREATE TRIGGER contest_practice_insert AFTER INSERT ON user_contest_states
WHEN NEW.simulated = 0
BEGIN
  INSERT INTO training_versions VALUES ('simulation', NEW.user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER contest_practice_delete AFTER DELETE ON user_contest_states
WHEN OLD.simulated = 0
BEGIN
  INSERT INTO training_versions VALUES ('simulation', OLD.user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
