CREATE TABLE `contest_fields` (
	`key` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`started_at` integer NOT NULL,
	`duration` integer NOT NULL,
	`format` text NOT NULL,
	`tasks` text NOT NULL,
	`revision` text NOT NULL,
	`captured_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `field_entries` (
	`field` text NOT NULL,
	`roster` text NOT NULL,
	`rank` integer NOT NULL,
	`score` integer NOT NULL,
	`penalty` integer NOT NULL,
	`mode` text NOT NULL,
	`started_at` integer NOT NULL,
	`official_change` text,
	`points` text,
	`outcomes` text NOT NULL,
	PRIMARY KEY(`field`, `mode`, `roster`),
	FOREIGN KEY (`field`) REFERENCES `contest_fields`(`key`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `standings_ratings` (
	`source` text NOT NULL,
	`model` text NOT NULL,
	`duration` integer NOT NULL,
	`roster` text NOT NULL,
	`rating` integer NOT NULL,
	`games` integer NOT NULL,
	`ended` integer NOT NULL,
	PRIMARY KEY(`source`, `model`, `duration`, `roster`)
);
