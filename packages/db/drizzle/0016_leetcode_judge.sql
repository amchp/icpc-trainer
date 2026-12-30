CREATE TABLE `leetcode_catalog` (
	`id` integer PRIMARY KEY NOT NULL,
	`entries` text NOT NULL,
	`checked_at` integer NOT NULL,
	`reconciled_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `leetcode_imports` (
	`app_user_id` integer NOT NULL,
	`slug` text NOT NULL,
	`fallback_rating` integer NOT NULL,
	PRIMARY KEY(`app_user_id`, `slug`),
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `leetcode_problem_reviews` (
	`app_user_id` integer NOT NULL,
	`clist_id` integer NOT NULL,
	`status` text NOT NULL,
	PRIMARY KEY(`app_user_id`, `clist_id`),
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `leetcode_progress` (
	`app_user_id` integer PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`encrypted_key` text,
	`solves` text NOT NULL,
	`reviewed` integer DEFAULT false NOT NULL,
	`pending` text,
	`checked_at` integer NOT NULL,
	`attempted_at` integer NOT NULL,
	`failed` integer NOT NULL,
	FOREIGN KEY (`app_user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade
);
