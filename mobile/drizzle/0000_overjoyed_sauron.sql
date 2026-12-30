CREATE TABLE `history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ts` integer NOT NULL,
	`source` text NOT NULL,
	`wan_up` integer,
	`mem_used` integer,
	`mem_total` integer,
	`temp_c` real,
	`clients` integer,
	`clients_24` integer,
	`clients_5` integer,
	`wan_rx_bytes` integer,
	`wan_tx_bytes` integer,
	`awg_handshake_s` integer,
	`awg_up` integer
);
--> statement-breakpoint
CREATE INDEX `history_ts_idx` ON `history` (`ts`);--> statement-breakpoint
CREATE TABLE `latest_snapshot` (
	`id` integer PRIMARY KEY NOT NULL,
	`ts` integer NOT NULL,
	`source` text NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`lan_url` text NOT NULL,
	`vpn_url` text NOT NULL,
	`interval_sec` integer NOT NULL,
	`theme` text NOT NULL,
	`updated_at` integer NOT NULL
);
