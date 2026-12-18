CREATE TABLE "application" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"username" text NOT NULL,
	"bots" jsonb NOT NULL,
	"device_code_hash" text NOT NULL,
	"source_ip" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"user_id" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"actor_user_id" text,
	"actor_name" text DEFAULT '' NOT NULL,
	"action" text NOT NULL,
	"target" text DEFAULT '' NOT NULL,
	"detail" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bot_card" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"local_bot_id" text NOT NULL,
	"name" text NOT NULL,
	"shape" text NOT NULL,
	"color" text NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"capabilities" jsonb NOT NULL,
	"is_default_receiving" boolean DEFAULT false NOT NULL,
	"is_online" boolean DEFAULT false NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"client_version" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"mounted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delegation" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"from_user_id" text NOT NULL,
	"from_user_name" text NOT NULL,
	"from_bot_name" text,
	"to_user_id" text NOT NULL,
	"to_bot_id" text,
	"executor_bot_id" text,
	"executor_bot_name" text,
	"title" text NOT NULL,
	"instruction" text NOT NULL,
	"deadline_at" timestamp with time zone,
	"status" text NOT NULL,
	"status_text" text,
	"result_text" text,
	"reject_reason" text,
	"failure_reason" text,
	"deadline_reminded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "delegation_attachment" (
	"delegation_id" text NOT NULL,
	"file_id" text NOT NULL,
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"type" text DEFAULT '' NOT NULL,
	"direction" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event" (
	"cursor" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"uploader_user_id" text NOT NULL,
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"type" text DEFAULT '' NOT NULL,
	"sha256" text NOT NULL,
	"stored_path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "flow_install" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"flow_id" text NOT NULL,
	"user_id" text NOT NULL,
	"local_bot_id" text NOT NULL,
	"version" integer NOT NULL,
	"installed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"status" integer NOT NULL,
	"body" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "license" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"device_name" text DEFAULT '' NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"settings" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_flow" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"author_user_id" text NOT NULL,
	"name" text NOT NULL,
	"when" text NOT NULL,
	"dependency_note" text,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_flow_version" (
	"id" text PRIMARY KEY NOT NULL,
	"flow_id" text NOT NULL,
	"version" integer NOT NULL,
	"steps" jsonb NOT NULL,
	"notes" jsonb NOT NULL,
	"model" jsonb,
	"reviewer_user_id" text,
	"reviewer_name" text,
	"approved_at" timestamp with time zone,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_rollup" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"day" text NOT NULL,
	"bot_id" text,
	"model" text NOT NULL,
	"input" integer DEFAULT 0 NOT NULL,
	"cached" integer DEFAULT 0 NOT NULL,
	"output" integer DEFAULT 0 NOT NULL,
	"runs" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"status" text NOT NULL,
	"last_seen_at" timestamp with time zone,
	"disabled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "application_by_org" ON "application" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX "audit_by_org" ON "audit_log" USING btree ("org_id","seq");--> statement-breakpoint
CREATE INDEX "bot_card_by_org" ON "bot_card" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "bot_card_by_user" ON "bot_card" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "delegation_by_from" ON "delegation" USING btree ("org_id","from_user_id");--> statement-breakpoint
CREATE INDEX "delegation_by_to" ON "delegation" USING btree ("org_id","to_user_id");--> statement-breakpoint
CREATE INDEX "delegation_attachment_by_delegation" ON "delegation_attachment" USING btree ("delegation_id");--> statement-breakpoint
CREATE INDEX "event_by_user" ON "event" USING btree ("user_id","cursor");--> statement-breakpoint
CREATE INDEX "flow_install_by_flow" ON "flow_install" USING btree ("flow_id");--> statement-breakpoint
CREATE INDEX "flow_install_by_user" ON "flow_install" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "license_by_hash" ON "license" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "license_by_user" ON "license" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "shared_flow_by_org" ON "shared_flow" USING btree ("org_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "shared_flow_version_unique" ON "shared_flow_version" USING btree ("flow_id","version");--> statement-breakpoint
CREATE INDEX "usage_by_day" ON "usage_rollup" USING btree ("org_id","day");--> statement-breakpoint
CREATE INDEX "user_by_org" ON "user" USING btree ("org_id");