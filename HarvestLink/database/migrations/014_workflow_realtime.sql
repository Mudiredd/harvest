-- Realtime change notifications for published Farmer schedules and centre-scoped
-- Admin booking requests. Flask APIs remain authoritative for all UI data.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'procurement_slot_schedules'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.procurement_slot_schedules;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'procurement_bookings'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.procurement_bookings;
    END IF;
END
$$;

ALTER TABLE public.procurement_slot_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_bookings ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.procurement_slot_schedules FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.procurement_bookings FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON TABLE public.procurement_slot_schedules TO authenticated;
GRANT SELECT ON TABLE public.procurement_bookings TO authenticated;

CREATE SCHEMA IF NOT EXISTS harvestlink_private;
REVOKE ALL ON SCHEMA harvestlink_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA harvestlink_private TO authenticated;

CREATE OR REPLACE FUNCTION harvestlink_private.can_read_procurement_schedule(
    p_centre_id BIGINT,
    p_publish_status TEXT,
    p_status TEXT,
    p_procurement_date TEXT,
    p_crop_name TEXT
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH claims AS (
        SELECT COALESCE(
            NULLIF(current_setting('request.jwt.claims', true), '')::jsonb,
            '{}'::jsonb
        ) AS value
    )
        SELECT CASE
                WHEN claims.value ->> 'role' IS DISTINCT FROM 'authenticated'
                    OR claims.value ->> 'aud' IS DISTINCT FROM 'authenticated'
                    OR claims.value #>> '{app_metadata,harvestlink_scope}' IS DISTINCT FROM 'farmer'
                    OR p_publish_status IS DISTINCT FROM 'Published'
                    OR p_status IS DISTINCT FROM 'Open'
                    OR p_procurement_date IS DISTINCT FROM claims.value #>> '{app_metadata,schedule_date}'
                    OR p_crop_name IS DISTINCT FROM claims.value #>> '{app_metadata,crop_name}'
                THEN FALSE
                ELSE EXISTS (
            SELECT 1
            FROM public.farmers AS farmer
            JOIN public.procurement_centres AS centre ON centre.is_active = 1
            WHERE farmer.id = CASE
                WHEN claims.value #>> '{app_metadata,farmer_id}' ~ '^[0-9]{1,18}$'
                THEN (claims.value #>> '{app_metadata,farmer_id}')::bigint
                ELSE NULL
            END
              AND farmer.active = 1
              AND centre.id = p_centre_id
        )
    END
    FROM claims;
$$;

CREATE OR REPLACE FUNCTION harvestlink_private.can_read_procurement_booking(
    p_schedule_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH claims AS (
        SELECT COALESCE(
            NULLIF(current_setting('request.jwt.claims', true), '')::jsonb,
            '{}'::jsonb
        ) AS value
    )
    SELECT CASE
        WHEN claims.value ->> 'role' IS DISTINCT FROM 'authenticated'
          OR claims.value ->> 'aud' IS DISTINCT FROM 'authenticated'
          OR claims.value #>> '{app_metadata,harvestlink_scope}' IS DISTINCT FROM 'admin'
        THEN FALSE
        ELSE EXISTS (
            SELECT 1
            FROM public.procurement_slot_schedules AS slot
            JOIN public.admin_centre_memberships AS membership
              ON membership.centre_id = slot.centre_id
            JOIN public.admin_users AS admin ON admin.id = membership.admin_id
            JOIN public.procurement_centres AS centre ON centre.id = membership.centre_id
            WHERE slot.id = p_schedule_id
              AND membership.admin_id = CASE
                  WHEN claims.value #>> '{app_metadata,admin_id}' ~ '^[0-9]{1,18}$'
                  THEN (claims.value #>> '{app_metadata,admin_id}')::bigint
                  ELSE NULL
              END
              AND membership.centre_id = CASE
                  WHEN claims.value #>> '{app_metadata,centre_id}' ~ '^[0-9]{1,18}$'
                  THEN (claims.value #>> '{app_metadata,centre_id}')::bigint
                  ELSE NULL
              END
              AND admin.active = 1
              AND centre.is_active = 1
              AND (
                  SELECT count(DISTINCT current_membership.admin_id)
                  FROM public.admin_centre_memberships AS current_membership
                  JOIN public.admin_users AS current_admin
                    ON current_admin.id = current_membership.admin_id
                   AND current_admin.active = 1
                  JOIN public.procurement_centres AS current_centre
                    ON current_centre.id = current_membership.centre_id
                   AND current_centre.is_active = 1
                  WHERE current_membership.centre_id = slot.centre_id
              ) = 1
        )
    END
    FROM claims;
$$;

REVOKE ALL ON FUNCTION harvestlink_private.can_read_procurement_schedule(BIGINT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION harvestlink_private.can_read_procurement_booking(BIGINT)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION harvestlink_private.can_read_procurement_schedule(BIGINT, TEXT, TEXT, TEXT, TEXT)
    TO authenticated;
GRANT EXECUTE ON FUNCTION harvestlink_private.can_read_procurement_booking(BIGINT)
    TO authenticated;

DROP POLICY IF EXISTS harvestlink_farmer_published_schedule_realtime_select
    ON public.procurement_slot_schedules;
CREATE POLICY harvestlink_farmer_published_schedule_realtime_select
ON public.procurement_slot_schedules
FOR SELECT
TO authenticated
USING (
    harvestlink_private.can_read_procurement_schedule(
        procurement_slot_schedules.centre_id,
        procurement_slot_schedules.publish_status,
        procurement_slot_schedules.status,
        procurement_slot_schedules.procurement_date,
        procurement_slot_schedules.crop_name
    )
);

DROP POLICY IF EXISTS harvestlink_admin_centre_booking_realtime_select
    ON public.procurement_bookings;
CREATE POLICY harvestlink_admin_centre_booking_realtime_select
ON public.procurement_bookings
FOR SELECT
TO authenticated
USING (
    harvestlink_private.can_read_procurement_booking(procurement_bookings.schedule_id)
);
