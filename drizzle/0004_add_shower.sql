CREATE TYPE "public"."shower_event_status" AS ENUM('active', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."shower_invitee_status" AS ENUM('pending', 'attending', 'declined');--> statement-breakpoint
CREATE TABLE "shower_activity" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shower_activity_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"invitee_id" integer,
	"type" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" "inet",
	"user_agent" text,
	"metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE "shower_assets" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shower_assets_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"content_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"sha256" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"byte_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shower_email_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"note" text,
	"include_declined" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shower_email_sends" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shower_email_sends_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"invitee_id" integer,
	"batch_id" uuid,
	"kind" text NOT NULL,
	"to_address" text NOT NULL,
	"subject" text NOT NULL,
	"open_token" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"smtp_message_id" text,
	"smtp_response" text,
	"error" text,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "shower_event" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"host_names" text DEFAULT '' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"timezone" text DEFAULT 'America/Vancouver' NOT NULL,
	"venue_name" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"map_url" text,
	"details_note" text,
	"rsvp_open" boolean DEFAULT true NOT NULL,
	"rsvp_deadline" timestamp with time zone,
	"registry_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"registry_in_email" boolean DEFAULT true NOT NULL,
	"email_subject" text DEFAULT '' NOT NULL,
	"email_message" text DEFAULT '' NOT NULL,
	"from_name" text DEFAULT '' NOT NULL,
	"reply_to" text,
	"notify_emails" text[] DEFAULT '{}'::text[] NOT NULL,
	"accent_color" text DEFAULT '#3f4a44' NOT NULL,
	"card_asset_id" integer,
	"status" "shower_event_status" DEFAULT 'active' NOT NULL,
	"ics_sequence" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shower_invitees" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shower_invitees_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"token" text NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"phone" text,
	"max_guests" integer DEFAULT 1 NOT NULL,
	"status" "shower_invitee_status" DEFAULT 'pending' NOT NULL,
	"attending_count" integer,
	"guest_names" text,
	"note_to_host" text,
	"responded_at" timestamp with time zone,
	"last_response_at" timestamp with time zone,
	"first_viewed_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	"first_opened_at" timestamp with time zone,
	"open_count" integer DEFAULT 0 NOT NULL,
	"shared_manually_at" timestamp with time zone,
	"bounced_at" timestamp with time zone,
	"bounce_note" text,
	"email_opt_out" boolean DEFAULT false NOT NULL,
	"admin_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shower_activity" ADD CONSTRAINT "shower_activity_invitee_id_shower_invitees_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."shower_invitees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shower_email_sends" ADD CONSTRAINT "shower_email_sends_invitee_id_shower_invitees_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."shower_invitees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shower_email_sends" ADD CONSTRAINT "shower_email_sends_batch_id_shower_email_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."shower_email_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shower_event" ADD CONSTRAINT "shower_event_card_asset_id_shower_assets_id_fk" FOREIGN KEY ("card_asset_id") REFERENCES "public"."shower_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shower_activity_invitee_occurred_idx" ON "shower_activity" USING btree ("invitee_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "shower_activity_occurred_idx" ON "shower_activity" USING btree ("occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "shower_assets_sha256_key" ON "shower_assets" USING btree ("sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "shower_email_sends_open_token_key" ON "shower_email_sends" USING btree ("open_token");--> statement-breakpoint
CREATE UNIQUE INDEX "shower_email_sends_batch_invitee_key" ON "shower_email_sends" USING btree ("batch_id","invitee_id");--> statement-breakpoint
CREATE INDEX "shower_email_sends_status_idx" ON "shower_email_sends" USING btree ("status");--> statement-breakpoint
CREATE INDEX "shower_email_sends_invitee_idx" ON "shower_email_sends" USING btree ("invitee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shower_invitees_token_key" ON "shower_invitees" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "shower_invitees_email_key" ON "shower_invitees" USING btree (lower("email")) WHERE "shower_invitees"."email" is not null;