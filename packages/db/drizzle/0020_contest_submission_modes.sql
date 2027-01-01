CREATE TABLE `contest_submission_modes` (
	`submission_id` integer PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`virtual_start_seconds` integer,
	`virtual_team_id` integer,
	`checked_at` integer NOT NULL,
	FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TRIGGER invalidate_contest_submission_mode AFTER UPDATE OF judge_id, judge, user_id, problem_id, submitted_at ON submissions
WHEN OLD.judge_id IS NOT NEW.judge_id OR OLD.judge IS NOT NEW.judge OR OLD.user_id IS NOT NEW.user_id
  OR OLD.problem_id IS NOT NEW.problem_id OR OLD.submitted_at IS NOT NEW.submitted_at
BEGIN
  DELETE FROM contest_submission_modes WHERE submission_id = OLD.id;
END;
