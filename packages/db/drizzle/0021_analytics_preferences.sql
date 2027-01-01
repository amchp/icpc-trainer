CREATE TABLE `analytics_preferences` (
	`app_user_id` integer PRIMARY KEY NOT NULL,
	`distinct_id` text,
	`version` integer NOT NULL,
	`changed_at` integer NOT NULL,
	`entered` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade
);
