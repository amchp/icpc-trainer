CREATE TABLE `upsolving_comparisons` (
	`app_user_id` integer NOT NULL,
	`contest_id` integer NOT NULL,
	`profiles` text NOT NULL,
	`checked_at` integer NOT NULL,
	`counts` text NOT NULL,
	PRIMARY KEY(`app_user_id`, `contest_id`),
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TRIGGER upsolving_comparisons_insert AFTER INSERT ON upsolving_comparisons
WHEN NEW.counts <> '[]'
BEGIN
  INSERT INTO training_versions VALUES ('upsolving', NEW.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER upsolving_comparisons_update AFTER UPDATE ON upsolving_comparisons
WHEN OLD.counts IS NOT NEW.counts OR OLD.profiles IS NOT NEW.profiles
BEGIN
  INSERT INTO training_versions VALUES ('upsolving', NEW.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
--> statement-breakpoint
CREATE TRIGGER upsolving_comparisons_delete AFTER DELETE ON upsolving_comparisons
WHEN OLD.counts <> '[]'
BEGIN
  INSERT INTO training_versions VALUES ('upsolving', OLD.app_user_id, lower(hex(randomblob(16))))
  ON CONFLICT(scope, owner) DO UPDATE SET token = excluded.token;
END;
