ALTER TABLE "expenses" ADD COLUMN "ocr_status" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "ocr_result" jsonb;