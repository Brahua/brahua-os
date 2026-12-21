CREATE TABLE "agent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_client_id" text NOT NULL,
	"agent" text NOT NULL,
	"tool" text NOT NULL,
	"object_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_events_agent_check" CHECK ("agent_events"."agent" in ('lab', 'music', 'alimentacion')),
	CONSTRAINT "agent_events_tool_check" CHECK ("agent_events"."tool" in ('create_proposal', 'withdraw_proposal', 'set_status')),
	CONSTRAINT "agent_events_client_check" CHECK (char_length("agent_events"."agent_client_id") between 1 and 2000)
);
--> statement-breakpoint
CREATE TABLE "agent_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_client_id" text NOT NULL,
	"agent" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"options" text[] DEFAULT '{}'::text[] NOT NULL,
	"recommendation" text NOT NULL,
	"if_not_done" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"owner_note" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "agent_proposals_agent_check" CHECK ("agent_proposals"."agent" in ('lab', 'music', 'alimentacion')),
	CONSTRAINT "agent_proposals_status_check" CHECK ("agent_proposals"."status" in ('pending', 'approved', 'rejected', 'withdrawn')),
	CONSTRAINT "agent_proposals_client_check" CHECK (char_length("agent_proposals"."agent_client_id") between 1 and 2000),
	CONSTRAINT "agent_proposals_title_check" CHECK (char_length(btrim("agent_proposals"."title")) between 1 and 120),
	CONSTRAINT "agent_proposals_body_check" CHECK (char_length(btrim("agent_proposals"."body")) between 1 and 10000),
	CONSTRAINT "agent_proposals_options_check" CHECK (coalesce(array_length("agent_proposals"."options", 1), 0) <= 3
        and array_position("agent_proposals"."options", null) is null
        and coalesce(char_length(btrim("agent_proposals"."options"[1])) between 1 and 200, true)
        and coalesce(char_length(btrim("agent_proposals"."options"[2])) between 1 and 200, true)
        and coalesce(char_length(btrim("agent_proposals"."options"[3])) between 1 and 200, true)),
	CONSTRAINT "agent_proposals_recommendation_check" CHECK (char_length(btrim("agent_proposals"."recommendation")) between 1 and 1000),
	CONSTRAINT "agent_proposals_if_not_done_check" CHECK ("agent_proposals"."if_not_done" is null or char_length(btrim("agent_proposals"."if_not_done")) between 1 and 1000),
	CONSTRAINT "agent_proposals_note_check" CHECK ("agent_proposals"."owner_note" is null or (
        "agent_proposals"."status" in ('approved', 'rejected')
        and char_length(btrim("agent_proposals"."owner_note")) between 1 and 1000
      )),
	CONSTRAINT "agent_proposals_decided_check" CHECK (("agent_proposals"."status" in ('approved', 'rejected')) = ("agent_proposals"."decided_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "agent_status" (
	"agent" text PRIMARY KEY NOT NULL,
	"agent_client_id" text NOT NULL,
	"state" text NOT NULL,
	"activity" text,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_status_agent_check" CHECK ("agent_status"."agent" in ('lab', 'music', 'alimentacion')),
	CONSTRAINT "agent_status_state_check" CHECK ("agent_status"."state" in ('working', 'waiting', 'idle')),
	CONSTRAINT "agent_status_client_check" CHECK (char_length("agent_status"."agent_client_id") between 1 and 2000),
	CONSTRAINT "agent_status_activity_check" CHECK ("agent_status"."activity" is null or char_length(btrim("agent_status"."activity")) between 1 and 80)
);
--> statement-breakpoint
CREATE INDEX "agent_events_created_idx" ON "agent_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "agent_proposals_status_idx" ON "agent_proposals" USING btree ("status","created_at") WHERE "agent_proposals"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "agent_proposals_client_idx" ON "agent_proposals" USING btree ("agent_client_id","created_at");