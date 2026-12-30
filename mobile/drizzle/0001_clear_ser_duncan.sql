CREATE TABLE `history_day` (
	`bucket_ts` integer PRIMARY KEY NOT NULL,
	`samples` integer NOT NULL,
	`mem_used_sum` integer,
	`mem_used_max` integer,
	`temp_sum` real,
	`temp_max` real,
	`clients_sum` integer,
	`clients_max` integer,
	`wan_rx_delta` integer,
	`wan_tx_delta` integer,
	`down_sum` real,
	`down_max` real,
	`up_sum` real,
	`up_max` real
);
--> statement-breakpoint
CREATE TABLE `history_hour` (
	`bucket_ts` integer PRIMARY KEY NOT NULL,
	`samples` integer NOT NULL,
	`mem_used_sum` integer,
	`mem_used_max` integer,
	`temp_sum` real,
	`temp_max` real,
	`clients_sum` integer,
	`clients_max` integer,
	`wan_rx_delta` integer,
	`wan_tx_delta` integer,
	`down_sum` real,
	`down_max` real,
	`up_sum` real,
	`up_max` real
);
--> statement-breakpoint
CREATE TABLE `history_minute` (
	`bucket_ts` integer PRIMARY KEY NOT NULL,
	`samples` integer NOT NULL,
	`mem_used_sum` integer,
	`mem_used_max` integer,
	`temp_sum` real,
	`temp_max` real,
	`clients_sum` integer,
	`clients_max` integer,
	`wan_rx_delta` integer,
	`wan_tx_delta` integer,
	`down_sum` real,
	`down_max` real,
	`up_sum` real,
	`up_max` real
);
