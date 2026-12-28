-- Enable Supabase Postgres Changes for queue_entries with explicit, scoped read access.
-- Flask continues to use the privileged database connection; browser subscriptions
-- use short-lived HS256 JWTs issued only after Flask session authorization.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'queue_entries'
    ) THEN
        EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.queue_entries';
    END IF;
END
$$;

ALTER TABLE public.queue_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.queue_entries FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON TABLE public.queue_entries TO authenticated;


CREATE SCHEMA IF NOT EXISTS harvestlink_private;
REVOKE ALL ON SCHEMA harvestlink_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA harvestlink_private TO authenticated;

CREATE OR REPLACE FUNCTION harvestlink_private.can_read_queue_entry(
    p_booking_id BIGINT,
    p_centre_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT CASE
                WHEN COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) ->> 'role' IS DISTINCT FROM 'authenticated'
                    OR COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) ->> 'aud' IS DISTINCT FROM 'authenticated'
            THEN FALSE
        WHEN COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,harvestlink_scope}' = 'farmer'
            THEN EXISTS (
                SELECT 1
                FROM public.procurement_bookings AS booking
                JOIN public.farmers AS farmer ON farmer.id = booking.farmer_id
                WHERE booking.id = p_booking_id
                              AND booking.farmer_id = CASE
                      WHEN COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,farmer_id}' ~ '^[0-9]+$'
                      THEN (COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,farmer_id}')::bigint
                      ELSE NULL
                  END
                  AND farmer.active = 1
            )
        WHEN COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,harvestlink_scope}' = 'admin'
            THEN EXISTS (
                SELECT 1
                FROM public.admin_centre_memberships AS membership
                JOIN public.admin_users AS admin ON admin.id = membership.admin_id
                JOIN public.procurement_centres AS centre ON centre.id = membership.centre_id
                WHERE membership.admin_id = CASE
                          WHEN COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,admin_id}' ~ '^[0-9]+$'
                          THEN (COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,admin_id}')::bigint
                          ELSE NULL
                      END
                  AND membership.centre_id = CASE
                          WHEN COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,centre_id}' ~ '^[0-9]+$'
                          THEN (COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) #>> '{app_metadata,centre_id}')::bigint
                          ELSE NULL
                      END
                  AND membership.centre_id = p_centre_id
                  AND admin.active = 1
                  AND centre.is_active = 1
                                    AND (
                                            SELECT count(DISTINCT current_membership.admin_id)
                                            FROM public.admin_centre_memberships AS current_membership
                                            JOIN public.admin_users AS current_admin
                                                ON current_admin.id = current_membership.admin_id AND current_admin.active = 1
                                            JOIN public.procurement_centres AS current_centre
                                                ON current_centre.id = current_membership.centre_id AND current_centre.is_active = 1
                                            WHERE current_membership.centre_id = p_centre_id
                                    ) = 1
            )
        ELSE FALSE
    END;
$$;

REVOKE ALL ON FUNCTION harvestlink_private.can_read_queue_entry(BIGINT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION harvestlink_private.can_read_queue_entry(BIGINT, BIGINT) TO authenticated;

DROP POLICY IF EXISTS harvestlink_queue_realtime_select ON public.queue_entries;
CREATE POLICY harvestlink_queue_realtime_select
ON public.queue_entries
FOR SELECT
TO authenticated
USING (
    harvestlink_private.can_read_queue_entry(queue_entries.booking_id, queue_entries.centre_id)
);

COMMENT ON POLICY harvestlink_queue_realtime_select ON public.queue_entries IS
    'Realtime SELECT only for the Flask-issued farmer owner or currently assigned active procurement-centre admin.';
