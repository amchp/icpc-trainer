CREATE INDEX IF NOT EXISTS `history_user_time_idx` ON `judge_submission_history` (`user_id`,`submitted_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `submissions_user_time_idx` ON `submissions` (`user_id`,`submitted_at`);
