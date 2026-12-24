ALTER TABLE `provider_credentials` ADD `expired_at` integer;--> statement-breakpoint
ALTER TABLE `provider_credentials` ADD `allow_qoj_catalog_sync` integer DEFAULT false NOT NULL;