CREATE TABLE "delegation_confirmation" (
	"id" text PRIMARY KEY NOT NULL,
	"delegation_id" text NOT NULL,
	"question" text NOT NULL,
	"options" jsonb NOT NULL,
	"answer" text,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"deadline_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delegation_delivery" (
	"id" text PRIMARY KEY NOT NULL,
	"delegation_id" text NOT NULL,
	"round" integer NOT NULL,
	"result_text" text NOT NULL,
	"attachments" jsonb NOT NULL,
	"verdict" text NOT NULL,
	"rework_note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weekly_report" (
	"week_of" text PRIMARY KEY NOT NULL,
	"report" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "delegation" ADD COLUMN "dispatched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "delegation" ADD COLUMN "rework_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "delegation" ADD COLUMN "relay_from" jsonb;--> statement-breakpoint
CREATE INDEX "delegation_confirmation_by_delegation" ON "delegation_confirmation" USING btree ("delegation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delegation_delivery_unique" ON "delegation_delivery" USING btree ("delegation_id","round");