PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_problems` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`judge_id` text NOT NULL,
	`judge` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`link` text NOT NULL,
	`contest_id` integer,
	`app_user_id` integer,
	`private_contest` text,
	`private_contest_name` text,
	`private_tags` text,
	`completed` integer DEFAULT false NOT NULL,
	`difficulty` text,
	`solves` integer NOT NULL,
	`solve_percentage` integer DEFAULT 0 NOT NULL,
	`rating` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "problem_visibility" CHECK((
    (app_user_id IS NULL AND contest_id IS NOT NULL AND judge <> 'private' AND private_contest_name IS NULL
      AND private_contest IS NULL AND private_tags IS NULL AND completed = 0 AND difficulty IS NULL)
    OR (app_user_id IS NOT NULL AND contest_id IS NULL AND judge = 'private'
      AND (completed = 1 OR difficulty IS NULL))
  ))
);
--> statement-breakpoint
INSERT INTO `__new_problems`("id", "judge_id", "judge", "name", "link", "contest_id", "solves", "solve_percentage", "rating", "created_at", "updated_at") SELECT "id", "judge_id", "judge", "name", "link", "contest_id", "solves", "solve_percentage", "rating", "created_at", "updated_at" FROM `problems`;--> statement-breakpoint
-- Temporarily remove triggers referring to the table while it is rebuilt.
DROP TRIGGER problem_tags_training_insert;
--> statement-breakpoint
DROP TRIGGER problem_tags_training_update;
--> statement-breakpoint
DROP TRIGGER problem_tags_training_delete;
--> statement-breakpoint
DROP TABLE `problems`;--> statement-breakpoint
ALTER TABLE `__new_problems` RENAME TO `problems`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `problems_owner_idx` ON `problems` (`app_user_id`,`id`) WHERE "problems"."app_user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `problems_judge_id_judge_unique` ON `problems` (`judge_id`,`judge`);--> statement-breakpoint
CREATE INDEX `problems_contest_id_idx` ON `problems` (`contest_id`);--> statement-breakpoint
CREATE INDEX `problems_solve_percentage_idx` ON `problems` (`solve_percentage`);--> statement-breakpoint
CREATE INDEX `problems_rating_idx` ON `problems` (`rating`);--> statement-breakpoint
CREATE INDEX `problems_judge_rating_idx` ON `problems` (`judge`,`rating`);
--> statement-breakpoint
CREATE TRIGGER problem_tags_training_insert AFTER INSERT ON problem_tags
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN (SELECT judge FROM problems WHERE id = NEW.problem_id) = 'codeforces' THEN 'catalog' ELSE 'extras' END;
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
CREATE TRIGGER problem_tags_training_delete AFTER DELETE ON problem_tags
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN (SELECT judge FROM problems WHERE id = OLD.problem_id) = 'codeforces' THEN 'catalog' ELSE 'extras' END;
END;

--> statement-breakpoint
CREATE TRIGGER problems_training_insert AFTER INSERT ON problems
WHEN NEW.app_user_id IS NULL
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN NEW.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER problems_training_update AFTER UPDATE ON problems
WHEN NEW.app_user_id IS NULL AND (OLD.judge_id IS NOT NEW.judge_id OR OLD.judge IS NOT NEW.judge OR OLD.name IS NOT NEW.name OR OLD.link IS NOT NEW.link OR OLD.contest_id IS NOT NEW.contest_id)
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope IN (
    CASE WHEN NEW.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END,
    CASE WHEN OLD.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END
  );
END;
--> statement-breakpoint
CREATE TRIGGER problems_training_delete AFTER DELETE ON problems
WHEN OLD.app_user_id IS NULL
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16))) WHERE scope = CASE WHEN OLD.judge = 'codeforces' THEN 'catalog' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER problems_statistics_update AFTER UPDATE ON problems
WHEN NEW.app_user_id IS NULL AND (OLD.rating IS NOT NEW.rating OR OLD.solve_percentage IS NOT NEW.solve_percentage)
BEGIN
  UPDATE training_versions SET token = lower(hex(randomblob(16)))
  WHERE scope = CASE WHEN NEW.judge = 'codeforces' THEN 'statistics' ELSE 'extras' END;
END;
--> statement-breakpoint
CREATE TRIGGER problem_owner_immutable BEFORE UPDATE OF app_user_id ON problems
WHEN NEW.app_user_id IS NOT OLD.app_user_id
BEGIN
  SELECT RAISE(ABORT, 'Problem ownership cannot change');
END;
