CREATE TABLE `problem_journal` (
	`app_user_id` integer NOT NULL,
	`problem_id` integer NOT NULL,
	`context` text NOT NULL,
	`reasons` text NOT NULL,
	`tags` text NOT NULL,
	`note` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`app_user_id`, `problem_id`),
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE cascade
);
