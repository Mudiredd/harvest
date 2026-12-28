-- Realtime identity claims are issued by the Flask server and signed with the
-- project JWT secret. Farmer/admin IDs are numeric application IDs, while sub
-- is intentionally a deterministic UUID; authorize using app_metadata only.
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
    WITH claims AS (
        SELECT COALESCE(
            NULLIF(current_setting('request.jwt.claims', true), '')::jsonb,
            '{}'::jsonb
        ) AS value
    )
    SELECT CASE
        WHEN claims.value ->> 'role' IS DISTINCT FROM 'authenticated'
          OR claims.value ->> 'aud' IS DISTINCT FROM 'authenticated'
        THEN FALSE
        WHEN claims.value #>> '{app_metadata,harvestlink_scope}' = 'farmer'
        THEN EXISTS (
            SELECT 1
            FROM public.procurement_bookings AS booking
            JOIN public.farmers AS farmer ON farmer.id = booking.farmer_id
            WHERE booking.id = p_booking_id
              AND booking.farmer_id = CASE
                  WHEN claims.value #>> '{app_metadata,farmer_id}' ~ '^[0-9]{1,18}$'
                  THEN (claims.value #>> '{app_metadata,farmer_id}')::bigint
                  ELSE NULL
              END
              AND farmer.active = 1
        )
        WHEN claims.value #>> '{app_metadata,harvestlink_scope}' = 'admin'
        THEN EXISTS (
            SELECT 1
            FROM public.admin_centre_memberships AS membership
            JOIN public.admin_users AS admin ON admin.id = membership.admin_id
            JOIN public.procurement_centres AS centre ON centre.id = membership.centre_id
            WHERE membership.admin_id = CASE
                      WHEN claims.value #>> '{app_metadata,admin_id}' ~ '^[0-9]{1,18}$'
                      THEN (claims.value #>> '{app_metadata,admin_id}')::bigint
                      ELSE NULL
                  END
              AND membership.centre_id = CASE
                      WHEN claims.value #>> '{app_metadata,centre_id}' ~ '^[0-9]{1,18}$'
                      THEN (claims.value #>> '{app_metadata,centre_id}')::bigint
                      ELSE NULL
                  END
              AND membership.centre_id = p_centre_id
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
                  WHERE current_membership.centre_id = p_centre_id
              ) = 1
        )
        ELSE FALSE
    END
    FROM claims;
$$;

REVOKE ALL ON FUNCTION harvestlink_private.can_read_queue_entry(BIGINT, BIGINT)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION harvestlink_private.can_read_queue_entry(BIGINT, BIGINT)
    TO authenticated;
