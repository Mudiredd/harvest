-- Add Admin schedule-form metadata to the existing operational schedule table.
-- Existing rows are retained and backfilled as one-date published schedules.
ALTER TABLE public.procurement_slot_schedules
    ADD COLUMN IF NOT EXISTS schedule_group_ref TEXT,
    ADD COLUMN IF NOT EXISTS schedule_title TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS required_quantity_kg BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS procurement_start_date TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS procurement_end_date TEXT NOT NULL DEFAULT '';

UPDATE public.procurement_slot_schedules
SET schedule_group_ref = COALESCE(schedule_group_ref, public_ref),
    schedule_title = CASE WHEN schedule_title = '' THEN crop_name || ' Procurement' ELSE schedule_title END,
    required_quantity_kg = CASE WHEN required_quantity_kg = 0 THEN capacity_kg ELSE required_quantity_kg END,
    procurement_start_date = CASE WHEN procurement_start_date = '' THEN procurement_date ELSE procurement_start_date END,
    procurement_end_date = CASE WHEN procurement_end_date = '' THEN procurement_date ELSE procurement_end_date END
WHERE schedule_group_ref IS NULL
   OR schedule_title = ''
   OR required_quantity_kg = 0
   OR procurement_start_date = ''
   OR procurement_end_date = '';

ALTER TABLE public.procurement_slot_schedules
    ALTER COLUMN schedule_group_ref SET NOT NULL;

-- Draft days may temporarily have zero allocated capacity.
ALTER TABLE public.procurement_slot_schedules
    DROP CONSTRAINT IF EXISTS procurement_slot_schedules_capacity_kg_check;
ALTER TABLE public.procurement_slot_schedules
    ADD CONSTRAINT procurement_slot_schedules_capacity_kg_check
    CHECK (capacity_kg >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS idx_slot_schedule_group_date
    ON public.procurement_slot_schedules (schedule_group_ref, procurement_date);
