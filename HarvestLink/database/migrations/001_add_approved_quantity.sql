-- Add the distinct approved quantity needed for partial/explicit approval.
-- Existing rows are preserved; previously approved full requests are backfilled.
ALTER TABLE public.procurement_bookings
    ADD COLUMN IF NOT EXISTS approved_quantity_kg BIGINT;

UPDATE public.procurement_bookings
SET approved_quantity_kg = quantity_kg
WHERE approved_quantity_kg IS NULL
  AND booking_request_status IN ('Approved', 'Approved Legacy');

UPDATE public.procurement_slot_schedules AS slot
SET booked_quantity_kg = COALESCE((
    SELECT SUM(COALESCE(booking.approved_quantity_kg, booking.quantity_kg))
    FROM public.procurement_bookings AS booking
    WHERE booking.schedule_id = slot.id
      AND booking.booking_request_status IN ('Approved', 'Approved Legacy')
), 0);
