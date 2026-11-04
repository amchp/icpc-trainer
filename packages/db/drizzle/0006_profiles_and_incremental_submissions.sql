CREATE TABLE `judge_submission_history` (
	`user_id` integer NOT NULL,
	`judge_id` text NOT NULL,
	`judge_contest_id` text,
	`judge_problem_id` text NOT NULL,
	`problem_name` text NOT NULL,
	`status` text NOT NULL,
	`submitted_at` integer NOT NULL,
	`is_pending` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`user_id`, `judge_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
UPDATE `app_user_judge_users` SET `role` = 'profile' WHERE `role` = 'team';
