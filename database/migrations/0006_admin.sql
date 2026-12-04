-- Al-Falaah administrator functions, inside Supabase.
--
-- There is no separate server. A signed-in administrator's app calls the
-- admin_* functions below through Supabase's Data API with their own sign-in
-- token. Every one of them:
--   * starts with adm_enter(), which reads who is signed in (auth.uid()) and
--     loads their active role for this masjid from the database. Nothing the
--     app sends can grant a role;
--   * refuses the call unless that role has the capability the action needs;
--   * checks every value it is given;
--   * writes the change and its audit record in one transaction.
--
-- The tables still have no write privileges for anon or authenticated (see
-- 0002_row_level_security.sql). The functions run with the rights of their
-- owner, so they are the only way to write, and the audit log cannot be
-- bypassed.
--
-- Roles:
--   editor: prepares drafts and unpublished items. Cannot change what worshippers see.
--   admin:  everything an editor can do, plus publishing, settings and the audit log.
--   owner:  everything an admin can do, plus managing admin accounts.
--
-- Naming: admin_* can be called by a signed-in user. adm_* and app_* are
-- internal and cannot be called through the Data API at all.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------- extensions

-- Used for one thing: the owner creating a sign-in account for a new admin.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'http')
       AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
        CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions;
    END IF;
END $$;

-- ---------------------------------------------------------------- tables and types

-- One row per admin write, kept for ten minutes, for the write rate limit.
CREATE TABLE IF NOT EXISTS admin_write_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_auth_user_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_admin_write_log_actor
    ON admin_write_log (actor_auth_user_id, created_at);

ALTER TABLE admin_write_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON admin_write_log FROM anon, authenticated;

-- The verified administrator making the current call.
DO $$
BEGIN
    CREATE TYPE admin_ctx AS (
        user_id UUID,
        email TEXT,
        role TEXT,
        masjid_id UUID,
        request_id TEXT,
        called_at TIMESTAMPTZ
    );
EXCEPTION WHEN duplicate_object THEN
    NULL;
END $$;

-- ---------------------------------------------------------------- value checks

CREATE OR REPLACE FUNCTION app_time(
    p JSONB, p_key TEXT, p_label TEXT, p_required BOOLEAN DEFAULT false
)
RETURNS TIME
LANGUAGE plpgsql
AS $$
DECLARE
    v_kind TEXT := jsonb_typeof(p -> p_key);
    v_text TEXT;
BEGIN
    IF v_kind IS NULL OR v_kind = 'null' THEN
        IF p_required THEN
            PERFORM app_fail(422, 'validation_error', p_label || ' is required.');
        END IF;
        RETURN NULL;
    END IF;
    v_text := btrim(p ->> p_key);
    IF v_kind <> 'string'
       OR v_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?$' THEN
        PERFORM app_fail(
            422, 'validation_error', p_label || ' must be a time such as 13:15, with no timezone.'
        );
    END IF;
    -- Timetable values are whole minutes.
    RETURN (left(v_text, 5) || ':00')::time;
END $$;

CREATE OR REPLACE FUNCTION app_date(
    p JSONB, p_key TEXT, p_label TEXT, p_required BOOLEAN DEFAULT false
)
RETURNS DATE
LANGUAGE plpgsql
AS $$
DECLARE
    v_kind TEXT := jsonb_typeof(p -> p_key);
    v_text TEXT;
    v_date DATE;
BEGIN
    IF v_kind IS NULL OR v_kind = 'null' THEN
        IF p_required THEN
            PERFORM app_fail(422, 'validation_error', p_label || ' is required.');
        END IF;
        RETURN NULL;
    END IF;
    v_text := btrim(p ->> p_key);
    IF v_kind = 'string' AND v_text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        BEGIN
            v_date := v_text::date;
        EXCEPTION WHEN OTHERS THEN
            v_date := NULL;
        END;
    END IF;
    IF v_date IS NULL THEN
        PERFORM app_fail(422, 'validation_error', p_label || ' must be a date such as 2026-12-04.');
    END IF;
    RETURN v_date;
END $$;

CREATE OR REPLACE FUNCTION app_int(
    p JSONB, p_key TEXT, p_label TEXT, p_min INTEGER, p_max INTEGER, p_required BOOLEAN DEFAULT false
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_kind TEXT := jsonb_typeof(p -> p_key);
    v_value INTEGER;
BEGIN
    IF v_kind IS NULL OR v_kind = 'null' THEN
        IF p_required THEN
            PERFORM app_fail(422, 'validation_error', p_label || ' is required.');
        END IF;
        RETURN NULL;
    END IF;
    IF v_kind <> 'number' OR (p ->> p_key) !~ '^-?[0-9]{1,9}$' THEN
        PERFORM app_fail(422, 'validation_error', p_label || ' must be a whole number.');
    END IF;
    v_value := (p ->> p_key)::integer;
    IF v_value < p_min OR v_value > p_max THEN
        PERFORM app_fail(
            422, 'validation_error', format('%s must be between %s and %s.', p_label, p_min, p_max)
        );
    END IF;
    RETURN v_value;
END $$;

CREATE OR REPLACE FUNCTION app_number(
    p JSONB, p_key TEXT, p_label TEXT, p_min DOUBLE PRECISION, p_max DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE plpgsql
AS $$
DECLARE
    v_kind TEXT := jsonb_typeof(p -> p_key);
    v_value DOUBLE PRECISION;
BEGIN
    IF v_kind IS NULL OR v_kind = 'null' THEN
        RETURN NULL;
    END IF;
    IF v_kind <> 'number' THEN
        PERFORM app_fail(422, 'validation_error', p_label || ' must be a number.');
    END IF;
    v_value := (p ->> p_key)::double precision;
    IF v_value < p_min OR v_value > p_max THEN
        PERFORM app_fail(
            422, 'validation_error', format('%s must be between %s and %s.', p_label, p_min, p_max)
        );
    END IF;
    RETURN v_value;
END $$;

-- A moment in time. The offset is required so it can never be misread.
CREATE OR REPLACE FUNCTION app_timestamptz(p JSONB, p_key TEXT, p_label TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
AS $$
DECLARE
    v_kind TEXT := jsonb_typeof(p -> p_key);
    v_text TEXT;
    v_value TIMESTAMPTZ;
BEGIN
    IF v_kind IS NULL OR v_kind = 'null' THEN
        RETURN NULL;
    END IF;
    v_text := btrim(p ->> p_key);
    IF v_kind = 'string'
       AND v_text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)$' THEN
        BEGIN
            v_value := v_text::timestamptz;
        EXCEPTION WHEN OTHERS THEN
            v_value := NULL;
        END;
    END IF;
    IF v_value IS NULL THEN
        PERFORM app_fail(
            422, 'validation_error', p_label || ' must be a date and time with a timezone offset.'
        );
    END IF;
    RETURN v_value;
END $$;

CREATE OR REPLACE FUNCTION app_https_url(p JSONB, p_key TEXT, p_label TEXT)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
    v_text TEXT := app_text(p, p_key, p_label, 500);
BEGIN
    IF v_text IS NOT NULL
       AND (lower(v_text) NOT LIKE 'https://%' OR length(v_text) < 12 OR v_text ~ '\s') THEN
        PERFORM app_fail(
            422, 'validation_error', p_label || ' must be a full web address that starts with https://'
        );
    END IF;
    RETURN v_text;
END $$;

CREATE OR REPLACE FUNCTION app_email(
    p JSONB, p_key TEXT, p_label TEXT, p_required BOOLEAN DEFAULT false
)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
    v_text TEXT := app_text(p, p_key, p_label, 254, p_required);
BEGIN
    IF v_text IS NOT NULL AND v_text !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
        PERFORM app_fail(422, 'validation_error', 'Enter a valid email address.');
    END IF;
    RETURN lower(v_text);
END $$;

-- ---------------------------------------------------------------- who is calling

CREATE OR REPLACE FUNCTION adm_capabilities(p_role TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE p_role
        WHEN 'editor' THEN ARRAY['content.edit']
        WHEN 'admin' THEN ARRAY['audit.read', 'content.edit', 'content.publish', 'settings.manage']
        WHEN 'owner' THEN
            ARRAY['audit.read', 'content.edit', 'content.publish', 'settings.manage', 'users.manage']
        ELSE ARRAY[]::text[]
    END
$$;

-- The first statement of every admin_* function. Returns the caller's
-- verified identity, or stops the call.
--   p_capability: what the action needs, or NULL for any active admin.
--   p_write: true for anything that changes data (counted for the rate limit).
CREATE OR REPLACE FUNCTION adm_enter(p_capability TEXT, p_write BOOLEAN DEFAULT false)
RETURNS admin_ctx
LANGUAGE plpgsql
AS $$
DECLARE
    c_writes_per_minute CONSTANT INTEGER := 120;
    v_user UUID := auth.uid();
    v_masjid UUID := public_masjid_id();
    v_ctx admin_ctx;
BEGIN
    IF v_user IS NULL THEN
        PERFORM app_fail(401, 'unauthenticated', 'Sign in is required.');
    END IF;
    IF v_masjid IS NULL THEN
        PERFORM app_fail(503, 'masjid_not_configured', 'The masjid has not been set up yet.');
    END IF;

    -- The role always comes from the database, on every call.
    SELECT p.auth_user_id, p.email, p.role, p.masjid_id
    INTO v_ctx.user_id, v_ctx.email, v_ctx.role, v_ctx.masjid_id
    FROM admin_profiles p
    WHERE p.auth_user_id = v_user AND p.masjid_id = v_masjid AND p.is_active;
    IF NOT FOUND THEN
        PERFORM app_fail(
            403, 'permission_denied', 'This account is not an authorised admin for this masjid.'
        );
    END IF;
    IF p_capability IS NOT NULL AND NOT (p_capability = ANY (adm_capabilities(v_ctx.role))) THEN
        PERFORM app_fail(403, 'permission_denied', 'Your role does not allow this action.');
    END IF;

    IF p_write THEN
        DELETE FROM admin_write_log
        WHERE actor_auth_user_id = v_user AND created_at < now() - INTERVAL '10 minutes';
        IF (SELECT count(*) FROM admin_write_log
             WHERE actor_auth_user_id = v_user
               AND created_at > now() - INTERVAL '1 minute') >= c_writes_per_minute THEN
            PERFORM app_fail(429, 'rate_limited', 'Too many requests. Please wait and try again.');
        END IF;
        INSERT INTO admin_write_log (actor_auth_user_id) VALUES (v_user);
    END IF;

    v_ctx.request_id := gen_random_uuid()::text;
    v_ctx.called_at := now();
    RETURN v_ctx;
END $$;

CREATE OR REPLACE FUNCTION adm_can(p_ctx admin_ctx, p_capability TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT p_capability = ANY (adm_capabilities(p_ctx.role))
$$;

-- ---------------------------------------------------------------- audit

-- A table row as it is written to the audit log: bookkeeping columns add
-- noise to before/after comparisons, and secrets are never recorded.
CREATE OR REPLACE FUNCTION adm_row(p JSONB)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p IS NULL THEN NULL
        ELSE (
            SELECT coalesce(
                jsonb_object_agg(
                    e.key,
                    CASE WHEN e.key IN ('password', 'push_token')
                        THEN '"[redacted]"'::jsonb
                        ELSE e.value
                    END
                ),
                '{}'::jsonb
            )
            FROM jsonb_each(p) AS e
            WHERE e.key NOT IN (
                'id', 'masjid_id', 'created_at', 'updated_at', 'updated_by', 'created_by'
            )
        )
    END
$$;

CREATE OR REPLACE FUNCTION adm_audit(
    p_ctx admin_ctx, p_entity_type TEXT, p_entity_id TEXT, p_action TEXT,
    p_before JSONB, p_after JSONB
)
RETURNS VOID
LANGUAGE sql
AS $$
    INSERT INTO change_audit_logs (
        id, masjid_id, actor_auth_user_id, actor_role, entity_type, entity_id, action,
        before_data, after_data, request_id, created_at
    )
    VALUES (
        gen_random_uuid(), p_ctx.masjid_id, p_ctx.user_id, p_ctx.role, p_entity_type,
        p_entity_id, p_action, p_before, p_after, p_ctx.request_id, p_ctx.called_at
    )
$$;

-- ---------------------------------------------------------------- shared rules

CREATE OR REPLACE FUNCTION adm_today()
RETURNS DATE
LANGUAGE sql
STABLE
AS $$
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date
$$;

CREATE OR REPLACE FUNCTION adm_need_date(p_date DATE)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF p_date IS NULL THEN
        PERFORM app_fail(422, 'validation_error', 'A date is required.');
    END IF;
END $$;

-- Publishing is high-impact, so the app must send an explicit confirmation.
CREATE OR REPLACE FUNCTION adm_need_confirm(p_confirm BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF p_confirm IS DISTINCT FROM true THEN
        PERFORM app_fail(422, 'validation_error', 'Publishing must be confirmed.');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION adm_need_range(p_from DATE, p_to DATE)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    c_max_days CONSTANT INTEGER := 62;
BEGIN
    IF p_from IS NULL OR p_to IS NULL THEN
        PERFORM app_fail(422, 'validation_error', 'Give the first and the last date of the range.');
    END IF;
    IF p_to < p_from THEN
        PERFORM app_fail(400, 'invalid_range', 'The end date must be on or after the start date.');
    END IF;
    IF p_to - p_from + 1 > c_max_days THEN
        PERFORM app_fail(
            400, 'range_too_large', format('Choose a range of at most %s days.', c_max_days)
        );
    END IF;
END $$;

CREATE OR REPLACE FUNCTION adm_need_list(p JSONB, p_min INTEGER, p_max INTEGER, p_what TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_length INTEGER;
BEGIN
    IF jsonb_typeof(p) = 'array' THEN
        v_length := jsonb_array_length(p);
    END IF;
    IF v_length IS NULL OR v_length < p_min OR v_length > p_max THEN
        PERFORM app_fail(
            422, 'validation_error', format('Give between %s and %s %s.', p_min, p_max, p_what)
        );
    END IF;
END $$;

-- Tells worshippers that timings changed. Sent only when something was
-- actually published and the admin asked for it.
CREATE OR REPLACE FUNCTION adm_timings_push(p_ctx admin_ctx)
RETURNS VOID
LANGUAGE sql
AS $$
    SELECT push_send(
        p_ctx.masjid_id,
        p_ctx.user_id,
        'Prayer timings updated',
        'The masjid has updated its prayer timings. Open the app to see the latest.',
        '{"screen": "namaz"}'::jsonb
    )
$$;

CREATE OR REPLACE FUNCTION adm_publish_result(p_dates DATE[], p_push BOOLEAN)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT jsonb_build_object(
        'changed', coalesce(cardinality(p_dates), 0) > 0,
        'published_dates', coalesce(to_jsonb(p_dates), '[]'::jsonb),
        'push_requested', coalesce(p_push, false)
    )
$$;

-- ================================================================ identity

CREATE OR REPLACE FUNCTION admin_me()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
BEGIN
    RETURN jsonb_build_object(
        'auth_user_id', v_ctx.user_id,
        'email', v_ctx.email,
        'role', v_ctx.role,
        'masjid_id', v_ctx.masjid_id,
        'masjid_name', (SELECT m.name FROM masjids m WHERE m.id = v_ctx.masjid_id),
        'capabilities', to_jsonb(adm_capabilities(v_ctx.role))
    );
END $$;

-- ================================================================ prayer timings
--
-- A draft and its published counterpart are separate rows that differ only in
-- "status". Saving touches draft rows only, so worshippers keep seeing the
-- last published values until an administrator publishes.

CREATE OR REPLACE FUNCTION adm_check_prayers(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    c_order CONSTANT TEXT[] := ARRAY['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
    v_item JSONB;
    v_name TEXT;
    v_azaan TIME;
    v_jamaat TIME;
    v_seen TEXT[] := ARRAY[]::text[];
    v_out JSONB := '[]'::jsonb;
    v_problem TEXT;
BEGIN
    PERFORM adm_need_list(p, 1, 5, 'prayers');
    FOR v_item IN SELECT value FROM jsonb_array_elements(p) LOOP
        PERFORM app_check_keys(
            v_item, ARRAY['prayer_name', 'azaan_time', 'jamaat_time', 'qaza_time'], 'Each prayer'
        );
        v_name := app_text(v_item, 'prayer_name', 'The prayer name', 16, true);
        IF NOT (v_name = ANY (c_order)) THEN
            PERFORM app_fail(422, 'validation_error', 'Unknown prayer: ' || v_name || '.');
        END IF;
        IF v_name = ANY (v_seen) THEN
            PERFORM app_fail(422, 'validation_error', 'Each prayer may appear only once.');
        END IF;
        v_seen := v_seen || v_name;
        v_azaan := app_time(v_item, 'azaan_time', initcap(v_name) || ' Azaan');
        v_jamaat := app_time(v_item, 'jamaat_time', initcap(v_name) || ' Jama''at');
        IF v_azaan IS NOT NULL AND v_jamaat IS NOT NULL AND v_azaan > v_jamaat THEN
            PERFORM app_fail(
                422, 'validation_error',
                initcap(v_name) || ': Azaan time cannot be after Jama''at time.'
            );
        END IF;
        v_out := v_out || jsonb_build_object(
            'prayer_name', v_name,
            'azaan_time', v_azaan,
            'jamaat_time', v_jamaat,
            'qaza_time', app_time(v_item, 'qaza_time', initcap(v_name) || ' Qaza')
        );
    END LOOP;

    SELECT format('%s Jama''at must be later than %s Jama''at.', initcap(x.name), initcap(x.prev_name))
    INTO v_problem
    FROM (
        SELECT
            e ->> 'prayer_name' AS name,
            (e ->> 'jamaat_time')::time AS jamaat,
            lag(e ->> 'prayer_name') OVER w AS prev_name,
            lag((e ->> 'jamaat_time')::time) OVER w AS prev_jamaat,
            array_position(c_order, e ->> 'prayer_name') AS position
        FROM jsonb_array_elements(v_out) AS e
        WHERE e ->> 'jamaat_time' IS NOT NULL
        WINDOW w AS (ORDER BY array_position(c_order, e ->> 'prayer_name'))
    ) AS x
    WHERE x.jamaat <= x.prev_jamaat
    ORDER BY x.position
    LIMIT 1;
    IF v_problem IS NOT NULL THEN
        PERFORM app_fail(422, 'validation_error', v_problem);
    END IF;
    RETURN v_out;
END $$;

CREATE OR REPLACE FUNCTION adm_prayer_rows(
    p_masjid UUID, p_day DATE, p_status TEXT, p_stamps BOOLEAN
)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'prayer_name', t.prayer_name,
                'azaan_time', t.azaan_time,
                'jamaat_time', t.jamaat_time,
                'qaza_time', t.qaza_time
            ) || CASE WHEN p_stamps
                THEN jsonb_build_object('updated_at', t.updated_at, 'published_at', t.published_at)
                ELSE '{}'::jsonb
            END
            ORDER BY array_position(
                ARRAY['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.prayer_name::text
            )
        ),
        '[]'::jsonb
    )
    FROM prayer_timings t
    WHERE t.masjid_id = p_masjid AND t.prayer_date = p_day AND t.status = p_status
$$;

-- Saving changes only the prayers that are listed; other drafts for the day stay.
CREATE OR REPLACE FUNCTION adm_prayers_save(p_ctx admin_ctx, p_day DATE, p_entries JSONB)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_before JSONB := adm_prayer_rows(p_ctx.masjid_id, p_day, 'draft', false);
BEGIN
    INSERT INTO prayer_timings (
        id, masjid_id, prayer_date, prayer_name, azaan_time, jamaat_time, qaza_time, status,
        updated_by, created_at, updated_at
    )
    SELECT gen_random_uuid(), p_ctx.masjid_id, p_day, e.prayer_name, e.azaan_time,
           e.jamaat_time, e.qaza_time, 'draft', p_ctx.user_id, p_ctx.called_at, p_ctx.called_at
    FROM jsonb_to_recordset(p_entries)
        AS e(prayer_name TEXT, azaan_time TIME, jamaat_time TIME, qaza_time TIME)
    ON CONFLICT (masjid_id, prayer_date, prayer_name, status) DO UPDATE SET
        azaan_time = EXCLUDED.azaan_time,
        jamaat_time = EXCLUDED.jamaat_time,
        qaza_time = EXCLUDED.qaza_time,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    PERFORM adm_audit(
        p_ctx, 'prayer_schedule', p_day::text,
        CASE WHEN v_before = '[]'::jsonb THEN 'create' ELSE 'update' END,
        jsonb_build_object('draft', v_before),
        jsonb_build_object('draft', adm_prayer_rows(p_ctx.masjid_id, p_day, 'draft', false))
    );
END $$;

-- Copies the day's drafts over its published rows and removes the drafts.
-- Returns false when there was no draft, so a repeated publish is harmless.
CREATE OR REPLACE FUNCTION adm_prayers_publish(p_ctx admin_ctx, p_day DATE)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_before JSONB;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM prayer_timings t
        WHERE t.masjid_id = p_ctx.masjid_id AND t.prayer_date = p_day AND t.status = 'draft'
    ) THEN
        RETURN false;
    END IF;
    v_before := adm_prayer_rows(p_ctx.masjid_id, p_day, 'published', false);

    INSERT INTO prayer_timings (
        id, masjid_id, prayer_date, prayer_name, azaan_time, jamaat_time, qaza_time, status,
        published_at, updated_by, created_at, updated_at
    )
    SELECT gen_random_uuid(), t.masjid_id, t.prayer_date, t.prayer_name, t.azaan_time,
           t.jamaat_time, t.qaza_time, 'published', p_ctx.called_at, p_ctx.user_id, p_ctx.called_at, p_ctx.called_at
    FROM prayer_timings t
    WHERE t.masjid_id = p_ctx.masjid_id AND t.prayer_date = p_day AND t.status = 'draft'
    ON CONFLICT (masjid_id, prayer_date, prayer_name, status) DO UPDATE SET
        azaan_time = EXCLUDED.azaan_time,
        jamaat_time = EXCLUDED.jamaat_time,
        qaza_time = EXCLUDED.qaza_time,
        published_at = EXCLUDED.published_at,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    DELETE FROM prayer_timings t
    WHERE t.masjid_id = p_ctx.masjid_id AND t.prayer_date = p_day AND t.status = 'draft';

    PERFORM adm_audit(
        p_ctx, 'prayer_schedule', p_day::text, 'publish',
        jsonb_build_object('published', v_before),
        jsonb_build_object(
            'published', adm_prayer_rows(p_ctx.masjid_id, p_day, 'published', false)
        )
    );
    RETURN true;
END $$;

CREATE OR REPLACE FUNCTION adm_schedule_day(p_masjid UUID, p_day DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_friday BOOLEAN := extract(isodow FROM p_day) = 5;
    v_draft JSONB := adm_prayer_rows(p_masjid, p_day, 'draft', true);
    v_warnings JSONB;
BEGIN
    -- Things the committee should look at before publishing. Not errors.
    -- They describe what worshippers would see if the drafts were published now.
    SELECT coalesce(
        jsonb_agg(to_jsonb(initcap(n.name) || ' has no Jama''at time.') ORDER BY n.position),
        '[]'::jsonb
    )
    INTO v_warnings
    FROM unnest(ARRAY['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) WITH ORDINALITY AS n(name, position)
    WHERE NOT (v_friday AND n.name = 'dhuhr')
      AND NOT coalesce(
          (SELECT t.jamaat_time IS NOT NULL FROM prayer_timings t
            WHERE t.masjid_id = p_masjid AND t.prayer_date = p_day
              AND t.prayer_name = n.name AND t.status = 'draft'),
          (SELECT t.jamaat_time IS NOT NULL FROM prayer_timings t
            WHERE t.masjid_id = p_masjid AND t.prayer_date = p_day
              AND t.prayer_name = n.name AND t.status = 'published'),
          false
      );

    IF v_friday AND NOT EXISTS (
        SELECT 1 FROM juma_timings j
        WHERE j.masjid_id = p_masjid AND j.status = 'published' AND j.effective_date <= p_day
    ) THEN
        v_warnings := v_warnings || to_jsonb('No Juma timing is published for this Friday.'::text);
    END IF;

    RETURN jsonb_build_object(
        'date', p_day,
        'is_friday', v_friday,
        'draft', v_draft,
        'published', adm_prayer_rows(p_masjid, p_day, 'published', true),
        'has_unpublished_changes', v_draft <> '[]'::jsonb,
        'last_published_at', (
            SELECT max(t.published_at) FROM prayer_timings t
            WHERE t.masjid_id = p_masjid AND t.prayer_date = p_day AND t.status = 'published'
        ),
        'warnings', v_warnings
    );
END $$;

CREATE OR REPLACE FUNCTION admin_schedule_day(p_day DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
BEGIN
    PERFORM adm_need_date(p_day);
    RETURN adm_schedule_day(v_ctx.masjid_id, p_day);
END $$;

CREATE OR REPLACE FUNCTION admin_schedule_save(p_day DATE, p_prayers JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
BEGIN
    PERFORM adm_need_date(p_day);
    PERFORM adm_prayers_save(v_ctx, p_day, adm_check_prayers(p_prayers));
    RETURN adm_schedule_day(v_ctx.masjid_id, p_day);
END $$;

-- The same timings for every date of a range. One audit record per date.
CREATE OR REPLACE FUNCTION admin_schedule_save_range(p_from DATE, p_to DATE, p_prayers JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_entries JSONB;
    v_day DATE;
    v_days DATE[] := ARRAY[]::date[];
BEGIN
    PERFORM adm_need_range(p_from, p_to);
    v_entries := adm_check_prayers(p_prayers);
    FOR v_day IN SELECT d::date FROM generate_series(p_from, p_to, INTERVAL '1 day') AS d LOOP
        PERFORM adm_prayers_save(v_ctx, v_day, v_entries);
        v_days := v_days || v_day;
    END LOOP;
    RETURN jsonb_build_object('saved_dates', to_jsonb(v_days));
END $$;

CREATE OR REPLACE FUNCTION admin_schedule_publish(
    p_day DATE, p_confirm BOOLEAN, p_notify BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_push BOOLEAN;
BEGIN
    PERFORM adm_need_date(p_day);
    PERFORM adm_need_confirm(p_confirm);
    IF NOT adm_prayers_publish(v_ctx, p_day) THEN
        RETURN adm_publish_result(ARRAY[]::date[], false);
    END IF;
    v_push := coalesce(p_notify, false);
    IF v_push THEN
        PERFORM adm_timings_push(v_ctx);
    END IF;
    RETURN adm_publish_result(ARRAY[p_day], v_push);
END $$;

CREATE OR REPLACE FUNCTION admin_schedule_publish_range(
    p_from DATE, p_to DATE, p_confirm BOOLEAN, p_notify BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_day DATE;
    v_days DATE[] := ARRAY[]::date[];
    v_push BOOLEAN;
BEGIN
    PERFORM adm_need_range(p_from, p_to);
    PERFORM adm_need_confirm(p_confirm);
    FOR v_day IN
        SELECT DISTINCT t.prayer_date FROM prayer_timings t
        WHERE t.masjid_id = v_ctx.masjid_id AND t.status = 'draft'
          AND t.prayer_date BETWEEN p_from AND p_to
        ORDER BY 1
    LOOP
        IF adm_prayers_publish(v_ctx, v_day) THEN
            v_days := v_days || v_day;
        END IF;
    END LOOP;
    v_push := cardinality(v_days) > 0 AND coalesce(p_notify, false);
    IF v_push THEN
        PERFORM adm_timings_push(v_ctx);
    END IF;
    RETURN adm_publish_result(v_days, v_push);
END $$;

-- ================================================================ juma
--
-- An entry applies from its effective date to every later Friday until a
-- newer published entry takes over. Saving or publishing replaces the whole
-- entry: a slot that is not listed is removed.

CREATE OR REPLACE FUNCTION adm_check_juma(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_item JSONB;
    v_slot INTEGER;
    v_azaan TIME;
    v_jamaat TIME;
    v_first TIME;
    v_second TIME;
    v_seen INTEGER[] := ARRAY[]::integer[];
    v_out JSONB := '[]'::jsonb;
BEGIN
    PERFORM adm_need_list(p, 1, 2, 'Juma slots');
    FOR v_item IN SELECT value FROM jsonb_array_elements(p) LOOP
        PERFORM app_check_keys(
            v_item, ARRAY['slot_number', 'azaan_time', 'jamaat_time'], 'Each Juma slot'
        );
        v_slot := app_int(v_item, 'slot_number', 'The Juma slot', 1, 2, true);
        IF v_slot = ANY (v_seen) THEN
            PERFORM app_fail(422, 'validation_error', 'Each Juma slot may appear only once.');
        END IF;
        v_seen := v_seen || v_slot;
        v_azaan := app_time(v_item, 'azaan_time', format('Juma %s Azaan', v_slot));
        v_jamaat := app_time(v_item, 'jamaat_time', format('Juma %s Jama''at', v_slot), true);
        IF v_azaan IS NOT NULL AND v_azaan > v_jamaat THEN
            PERFORM app_fail(
                422, 'validation_error',
                format('Juma %s: Azaan time cannot be after Jama''at time.', v_slot)
            );
        END IF;
        IF v_slot = 1 THEN
            v_first := v_jamaat;
        ELSE
            v_second := v_jamaat;
        END IF;
        v_out := v_out || jsonb_build_object(
            'slot_number', v_slot, 'azaan_time', v_azaan, 'jamaat_time', v_jamaat
        );
    END LOOP;
    IF v_first IS NULL THEN
        PERFORM app_fail(422, 'validation_error', 'Juma slot 1 is required. Slot 2 is optional.');
    END IF;
    IF v_second IS NOT NULL AND v_second <= v_first THEN
        PERFORM app_fail(
            422, 'validation_error', 'Juma 2 Jama''at must be later than Juma 1 Jama''at.'
        );
    END IF;
    RETURN v_out;
END $$;

CREATE OR REPLACE FUNCTION adm_juma_rows(
    p_masjid UUID, p_effective_date DATE, p_status TEXT, p_stamps BOOLEAN
)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'slot_number', j.slot_number, 'azaan_time', j.azaan_time, 'jamaat_time', j.jamaat_time
            ) || CASE WHEN p_stamps
                THEN jsonb_build_object('updated_at', j.updated_at, 'published_at', j.published_at)
                ELSE '{}'::jsonb
            END
            ORDER BY j.slot_number
        ),
        '[]'::jsonb
    )
    FROM juma_timings j
    WHERE j.masjid_id = p_masjid AND j.effective_date = p_effective_date AND j.status = p_status
$$;

CREATE OR REPLACE FUNCTION adm_juma_entry(p_masjid UUID, p_effective_date DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT jsonb_build_object(
        'effective_date', p_effective_date,
        'draft', d.draft,
        'published', adm_juma_rows(p_masjid, p_effective_date, 'published', true),
        'has_unpublished_changes', d.draft <> '[]'::jsonb
    )
    FROM (SELECT adm_juma_rows(p_masjid, p_effective_date, 'draft', true) AS draft) AS d
$$;

CREATE OR REPLACE FUNCTION admin_juma_list()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
    v_today DATE := adm_today();
    -- Today if today is a Friday, otherwise the coming Friday.
    v_friday DATE := v_today + ((5 - extract(isodow FROM v_today)::integer + 7) % 7);
BEGIN
    RETURN jsonb_build_object(
        'items', (
            SELECT coalesce(
                jsonb_agg(
                    adm_juma_entry(v_ctx.masjid_id, d.effective_date)
                    ORDER BY d.effective_date DESC
                ),
                '[]'::jsonb
            )
            FROM (
                SELECT DISTINCT j.effective_date FROM juma_timings j
                WHERE j.masjid_id = v_ctx.masjid_id
            ) AS d
        ),
        'in_force_effective_date', (
            SELECT max(j.effective_date) FROM juma_timings j
            WHERE j.masjid_id = v_ctx.masjid_id AND j.status = 'published'
              AND j.effective_date <= v_friday
        )
    );
END $$;

CREATE OR REPLACE FUNCTION admin_juma_save(p_effective_date DATE, p_slots JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_entries JSONB;
    v_before JSONB;
BEGIN
    PERFORM adm_need_date(p_effective_date);
    v_entries := adm_check_juma(p_slots);
    v_before := adm_juma_rows(v_ctx.masjid_id, p_effective_date, 'draft', false);

    INSERT INTO juma_timings (
        id, masjid_id, effective_date, slot_number, azaan_time, jamaat_time, status,
        updated_by, created_at, updated_at
    )
    SELECT gen_random_uuid(), v_ctx.masjid_id, p_effective_date, e.slot_number, e.azaan_time,
           e.jamaat_time, 'draft', v_ctx.user_id, v_ctx.called_at, v_ctx.called_at
    FROM jsonb_to_recordset(v_entries) AS e(slot_number SMALLINT, azaan_time TIME, jamaat_time TIME)
    ON CONFLICT (masjid_id, effective_date, slot_number, status) DO UPDATE SET
        azaan_time = EXCLUDED.azaan_time,
        jamaat_time = EXCLUDED.jamaat_time,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    DELETE FROM juma_timings j
    WHERE j.masjid_id = v_ctx.masjid_id AND j.effective_date = p_effective_date
      AND j.status = 'draft'
      AND j.slot_number NOT IN (
          SELECT e.slot_number
          FROM jsonb_to_recordset(v_entries) AS e(slot_number SMALLINT)
      );

    PERFORM adm_audit(
        v_ctx, 'juma_schedule', p_effective_date::text,
        CASE WHEN v_before = '[]'::jsonb THEN 'create' ELSE 'update' END,
        jsonb_build_object('draft', v_before),
        jsonb_build_object(
            'draft', adm_juma_rows(v_ctx.masjid_id, p_effective_date, 'draft', false)
        )
    );
    RETURN adm_juma_entry(v_ctx.masjid_id, p_effective_date);
END $$;

CREATE OR REPLACE FUNCTION admin_juma_publish(
    p_effective_date DATE, p_confirm BOOLEAN, p_notify BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_before JSONB;
    v_push BOOLEAN;
BEGIN
    PERFORM adm_need_date(p_effective_date);
    PERFORM adm_need_confirm(p_confirm);
    IF NOT EXISTS (
        SELECT 1 FROM juma_timings j
        WHERE j.masjid_id = v_ctx.masjid_id AND j.effective_date = p_effective_date
          AND j.status = 'draft'
    ) THEN
        RETURN adm_publish_result(ARRAY[]::date[], false);
    END IF;
    v_before := adm_juma_rows(v_ctx.masjid_id, p_effective_date, 'published', false);

    -- After publishing, the published entry is exactly the draft.
    DELETE FROM juma_timings j
    WHERE j.masjid_id = v_ctx.masjid_id AND j.effective_date = p_effective_date
      AND j.status = 'published'
      AND j.slot_number NOT IN (
          SELECT d.slot_number FROM juma_timings d
          WHERE d.masjid_id = v_ctx.masjid_id AND d.effective_date = p_effective_date
            AND d.status = 'draft'
      );

    INSERT INTO juma_timings (
        id, masjid_id, effective_date, slot_number, azaan_time, jamaat_time, status,
        published_at, updated_by, created_at, updated_at
    )
    SELECT gen_random_uuid(), d.masjid_id, d.effective_date, d.slot_number, d.azaan_time,
           d.jamaat_time, 'published', v_ctx.called_at, v_ctx.user_id, v_ctx.called_at, v_ctx.called_at
    FROM juma_timings d
    WHERE d.masjid_id = v_ctx.masjid_id AND d.effective_date = p_effective_date
      AND d.status = 'draft'
    ON CONFLICT (masjid_id, effective_date, slot_number, status) DO UPDATE SET
        azaan_time = EXCLUDED.azaan_time,
        jamaat_time = EXCLUDED.jamaat_time,
        published_at = EXCLUDED.published_at,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    DELETE FROM juma_timings j
    WHERE j.masjid_id = v_ctx.masjid_id AND j.effective_date = p_effective_date
      AND j.status = 'draft';

    PERFORM adm_audit(
        v_ctx, 'juma_schedule', p_effective_date::text, 'publish',
        jsonb_build_object('published', v_before),
        jsonb_build_object(
            'published', adm_juma_rows(v_ctx.masjid_id, p_effective_date, 'published', false)
        )
    );
    v_push := coalesce(p_notify, false);
    IF v_push THEN
        PERFORM adm_timings_push(v_ctx);
    END IF;
    RETURN adm_publish_result(ARRAY[p_effective_date], v_push);
END $$;

-- Removes both the draft and the published entry of one effective date.
CREATE OR REPLACE FUNCTION admin_juma_delete(p_effective_date DATE)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_draft JSONB;
    v_published JSONB;
BEGIN
    PERFORM adm_need_date(p_effective_date);
    v_draft := adm_juma_rows(v_ctx.masjid_id, p_effective_date, 'draft', false);
    v_published := adm_juma_rows(v_ctx.masjid_id, p_effective_date, 'published', false);
    IF v_draft = '[]'::jsonb AND v_published = '[]'::jsonb THEN
        PERFORM app_fail(404, 'not_found', 'There is nothing saved for that date.');
    END IF;
    DELETE FROM juma_timings j
    WHERE j.masjid_id = v_ctx.masjid_id AND j.effective_date = p_effective_date;
    PERFORM adm_audit(
        v_ctx, 'juma_schedule', p_effective_date::text, 'delete',
        jsonb_build_object('draft', v_draft, 'published', v_published), NULL
    );
END $$;

-- ================================================================ prayer periods
--
-- Like Juma, a day's periods are one set: saving or publishing replaces it.

CREATE OR REPLACE FUNCTION adm_check_periods(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    c_names CONSTANT TEXT[] := ARRAY['tulu', 'zawaal', 'gurub', 'ishraq', 'tahajjud'];
    v_item JSONB;
    v_name TEXT;
    v_seen TEXT[] := ARRAY[]::text[];
    v_out JSONB := '[]'::jsonb;
BEGIN
    PERFORM adm_need_list(p, 1, 5, 'periods');
    FOR v_item IN SELECT value FROM jsonb_array_elements(p) LOOP
        PERFORM app_check_keys(
            v_item, ARRAY['period_name', 'start_time', 'end_time', 'description'], 'Each period'
        );
        v_name := app_text(v_item, 'period_name', 'The period name', 16, true);
        IF NOT (v_name = ANY (c_names)) THEN
            PERFORM app_fail(422, 'validation_error', 'Unknown period: ' || v_name || '.');
        END IF;
        IF v_name = ANY (v_seen) THEN
            PERFORM app_fail(422, 'validation_error', 'Each period may appear only once.');
        END IF;
        v_seen := v_seen || v_name;
        v_out := v_out || jsonb_build_object(
            'period_name', v_name,
            'start_time', app_time(v_item, 'start_time', initcap(v_name) || ' start', true),
            'end_time', app_time(v_item, 'end_time', initcap(v_name) || ' end'),
            'description', app_text(v_item, 'description', 'The description', 500)
        );
    END LOOP;
    RETURN v_out;
END $$;

CREATE OR REPLACE FUNCTION adm_period_rows(
    p_masjid UUID, p_day DATE, p_status TEXT, p_stamps BOOLEAN
)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'period_name', t.period_name,
                'start_time', t.start_time,
                'end_time', t.end_time,
                'description', t.description
            ) || CASE WHEN p_stamps
                THEN jsonb_build_object('updated_at', t.updated_at, 'published_at', t.published_at)
                ELSE '{}'::jsonb
            END
            ORDER BY array_position(
                ARRAY['tulu', 'zawaal', 'gurub', 'ishraq', 'tahajjud'], t.period_name::text
            )
        ),
        '[]'::jsonb
    )
    FROM prayer_periods t
    WHERE t.masjid_id = p_masjid AND t.period_date = p_day AND t.status = p_status
$$;

CREATE OR REPLACE FUNCTION adm_periods_day(p_masjid UUID, p_day DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT jsonb_build_object(
        'date', p_day,
        'draft', d.draft,
        'published', adm_period_rows(p_masjid, p_day, 'published', true),
        'has_unpublished_changes', d.draft <> '[]'::jsonb
    )
    FROM (SELECT adm_period_rows(p_masjid, p_day, 'draft', true) AS draft) AS d
$$;

CREATE OR REPLACE FUNCTION adm_periods_save(p_ctx admin_ctx, p_day DATE, p_entries JSONB)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_before JSONB := adm_period_rows(p_ctx.masjid_id, p_day, 'draft', false);
BEGIN
    INSERT INTO prayer_periods (
        id, masjid_id, period_date, period_name, start_time, end_time, description, status,
        updated_by, created_at, updated_at
    )
    SELECT gen_random_uuid(), p_ctx.masjid_id, p_day, e.period_name, e.start_time, e.end_time,
           e.description, 'draft', p_ctx.user_id, p_ctx.called_at, p_ctx.called_at
    FROM jsonb_to_recordset(p_entries)
        AS e(period_name TEXT, start_time TIME, end_time TIME, description TEXT)
    ON CONFLICT (masjid_id, period_date, period_name, status) DO UPDATE SET
        start_time = EXCLUDED.start_time,
        end_time = EXCLUDED.end_time,
        description = EXCLUDED.description,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    DELETE FROM prayer_periods t
    WHERE t.masjid_id = p_ctx.masjid_id AND t.period_date = p_day AND t.status = 'draft'
      AND t.period_name NOT IN (
          SELECT e.period_name FROM jsonb_to_recordset(p_entries) AS e(period_name TEXT)
      );

    PERFORM adm_audit(
        p_ctx, 'prayer_periods', p_day::text,
        CASE WHEN v_before = '[]'::jsonb THEN 'create' ELSE 'update' END,
        jsonb_build_object('draft', v_before),
        jsonb_build_object('draft', adm_period_rows(p_ctx.masjid_id, p_day, 'draft', false))
    );
END $$;

CREATE OR REPLACE FUNCTION adm_periods_publish(p_ctx admin_ctx, p_day DATE)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_before JSONB;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM prayer_periods t
        WHERE t.masjid_id = p_ctx.masjid_id AND t.period_date = p_day AND t.status = 'draft'
    ) THEN
        RETURN false;
    END IF;
    v_before := adm_period_rows(p_ctx.masjid_id, p_day, 'published', false);

    DELETE FROM prayer_periods t
    WHERE t.masjid_id = p_ctx.masjid_id AND t.period_date = p_day AND t.status = 'published'
      AND t.period_name NOT IN (
          SELECT d.period_name FROM prayer_periods d
          WHERE d.masjid_id = p_ctx.masjid_id AND d.period_date = p_day AND d.status = 'draft'
      );

    INSERT INTO prayer_periods (
        id, masjid_id, period_date, period_name, start_time, end_time, description, status,
        published_at, updated_by, created_at, updated_at
    )
    SELECT gen_random_uuid(), d.masjid_id, d.period_date, d.period_name, d.start_time,
           d.end_time, d.description, 'published', p_ctx.called_at, p_ctx.user_id, p_ctx.called_at, p_ctx.called_at
    FROM prayer_periods d
    WHERE d.masjid_id = p_ctx.masjid_id AND d.period_date = p_day AND d.status = 'draft'
    ON CONFLICT (masjid_id, period_date, period_name, status) DO UPDATE SET
        start_time = EXCLUDED.start_time,
        end_time = EXCLUDED.end_time,
        description = EXCLUDED.description,
        published_at = EXCLUDED.published_at,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    DELETE FROM prayer_periods t
    WHERE t.masjid_id = p_ctx.masjid_id AND t.period_date = p_day AND t.status = 'draft';

    PERFORM adm_audit(
        p_ctx, 'prayer_periods', p_day::text, 'publish',
        jsonb_build_object('published', v_before),
        jsonb_build_object(
            'published', adm_period_rows(p_ctx.masjid_id, p_day, 'published', false)
        )
    );
    RETURN true;
END $$;

CREATE OR REPLACE FUNCTION admin_periods_day(p_day DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
BEGIN
    PERFORM adm_need_date(p_day);
    RETURN adm_periods_day(v_ctx.masjid_id, p_day);
END $$;

CREATE OR REPLACE FUNCTION admin_periods_save(p_day DATE, p_periods JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
BEGIN
    PERFORM adm_need_date(p_day);
    PERFORM adm_periods_save(v_ctx, p_day, adm_check_periods(p_periods));
    RETURN adm_periods_day(v_ctx.masjid_id, p_day);
END $$;

CREATE OR REPLACE FUNCTION admin_periods_save_range(p_from DATE, p_to DATE, p_periods JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_entries JSONB;
    v_day DATE;
    v_days DATE[] := ARRAY[]::date[];
BEGIN
    PERFORM adm_need_range(p_from, p_to);
    v_entries := adm_check_periods(p_periods);
    FOR v_day IN SELECT d::date FROM generate_series(p_from, p_to, INTERVAL '1 day') AS d LOOP
        PERFORM adm_periods_save(v_ctx, v_day, v_entries);
        v_days := v_days || v_day;
    END LOOP;
    RETURN jsonb_build_object('saved_dates', to_jsonb(v_days));
END $$;

CREATE OR REPLACE FUNCTION admin_periods_publish(p_day DATE, p_confirm BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
BEGIN
    PERFORM adm_need_date(p_day);
    PERFORM adm_need_confirm(p_confirm);
    IF adm_periods_publish(v_ctx, p_day) THEN
        RETURN adm_publish_result(ARRAY[p_day], false);
    END IF;
    RETURN adm_publish_result(ARRAY[]::date[], false);
END $$;

CREATE OR REPLACE FUNCTION admin_periods_publish_range(p_from DATE, p_to DATE, p_confirm BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_day DATE;
    v_days DATE[] := ARRAY[]::date[];
BEGIN
    PERFORM adm_need_range(p_from, p_to);
    PERFORM adm_need_confirm(p_confirm);
    FOR v_day IN
        SELECT DISTINCT t.period_date FROM prayer_periods t
        WHERE t.masjid_id = v_ctx.masjid_id AND t.status = 'draft'
          AND t.period_date BETWEEN p_from AND p_to
        ORDER BY 1
    LOOP
        IF adm_periods_publish(v_ctx, v_day) THEN
            v_days := v_days || v_day;
        END IF;
    END LOOP;
    RETURN adm_publish_result(v_days, false);
END $$;

CREATE OR REPLACE FUNCTION admin_periods_delete(p_day DATE)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_draft JSONB;
    v_published JSONB;
BEGIN
    PERFORM adm_need_date(p_day);
    v_draft := adm_period_rows(v_ctx.masjid_id, p_day, 'draft', false);
    v_published := adm_period_rows(v_ctx.masjid_id, p_day, 'published', false);
    IF v_draft = '[]'::jsonb AND v_published = '[]'::jsonb THEN
        PERFORM app_fail(404, 'not_found', 'There is nothing saved for that date.');
    END IF;
    DELETE FROM prayer_periods t
    WHERE t.masjid_id = v_ctx.masjid_id AND t.period_date = p_day;
    PERFORM adm_audit(
        v_ctx, 'prayer_periods', p_day::text, 'delete',
        jsonb_build_object('draft', v_draft, 'published', v_published), NULL
    );
END $$;

-- ================================================================ hijri

-- The app works out the Islamic date itself from the adjustment and the
-- overrides, so this returns those and today's date at the masjid.
CREATE OR REPLACE FUNCTION adm_hijri(p_masjid UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT jsonb_build_object(
        'adjustment_days', coalesce(
            (SELECT s.adjustment_days FROM hijri_settings s WHERE s.masjid_id = p_masjid), 0
        ),
        'today', adm_today(),
        -- Past overrides stay in the database; the editor lists recent and upcoming ones.
        'overrides', (
            SELECT coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'gregorian_date', o.gregorian_date,
                        'hijri_year', o.hijri_year,
                        'hijri_month', o.hijri_month,
                        'hijri_day', o.hijri_day,
                        'reason', o.reason,
                        'updated_at', o.updated_at
                    )
                    ORDER BY o.gregorian_date
                ),
                '[]'::jsonb
            )
            FROM hijri_date_overrides o
            WHERE o.masjid_id = p_masjid AND o.gregorian_date >= adm_today() - 60
        )
    )
$$;

CREATE OR REPLACE FUNCTION admin_hijri()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
BEGIN
    RETURN adm_hijri(v_ctx.masjid_id);
END $$;

CREATE OR REPLACE FUNCTION admin_hijri_save_adjustment(p_adjustment_days INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('settings.manage', true);
    v_before INTEGER;
    v_existed BOOLEAN;
BEGIN
    IF p_adjustment_days IS NULL OR p_adjustment_days NOT BETWEEN -2 AND 2 THEN
        PERFORM app_fail(422, 'validation_error', 'The adjustment must be between -2 and 2 days.');
    END IF;
    SELECT s.adjustment_days INTO v_before FROM hijri_settings s
    WHERE s.masjid_id = v_ctx.masjid_id;
    v_existed := FOUND;

    INSERT INTO hijri_settings (masjid_id, adjustment_days, updated_by, updated_at)
    VALUES (v_ctx.masjid_id, p_adjustment_days, v_ctx.user_id, v_ctx.called_at)
    ON CONFLICT (masjid_id) DO UPDATE SET
        adjustment_days = EXCLUDED.adjustment_days,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    PERFORM adm_audit(
        v_ctx, 'hijri_settings', v_ctx.masjid_id::text,
        CASE WHEN v_existed THEN 'update' ELSE 'create' END,
        CASE WHEN v_existed THEN jsonb_build_object('adjustment_days', v_before) END,
        jsonb_build_object('adjustment_days', p_adjustment_days)
    );
    RETURN adm_hijri(v_ctx.masjid_id);
END $$;

-- The committee's own Islamic date for one Gregorian date. It wins over the
-- calculated date.
CREATE OR REPLACE FUNCTION admin_hijri_save_override(p_gregorian_date DATE, p_override JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('settings.manage', true);
    v_before JSONB;
    v_after JSONB;
BEGIN
    PERFORM adm_need_date(p_gregorian_date);
    PERFORM app_check_keys(
        p_override, ARRAY['hijri_year', 'hijri_month', 'hijri_day', 'reason'], 'The override'
    );
    v_after := jsonb_build_object(
        'hijri_year', app_int(p_override, 'hijri_year', 'The Hijri year', 1343, 1500, true),
        'hijri_month', app_int(p_override, 'hijri_month', 'The Hijri month', 1, 12, true),
        'hijri_day', app_int(p_override, 'hijri_day', 'The Hijri day', 1, 30, true),
        'reason', app_text(p_override, 'reason', 'The reason', 500)
    );
    SELECT adm_row(to_jsonb(o)) INTO v_before FROM hijri_date_overrides o
    WHERE o.masjid_id = v_ctx.masjid_id AND o.gregorian_date = p_gregorian_date;

    INSERT INTO hijri_date_overrides (
        id, masjid_id, gregorian_date, hijri_year, hijri_month, hijri_day, reason,
        updated_by, created_at, updated_at
    )
    VALUES (
        gen_random_uuid(), v_ctx.masjid_id, p_gregorian_date,
        (v_after ->> 'hijri_year')::integer, (v_after ->> 'hijri_month')::smallint,
        (v_after ->> 'hijri_day')::smallint, v_after ->> 'reason',
        v_ctx.user_id, v_ctx.called_at, v_ctx.called_at
    )
    ON CONFLICT (masjid_id, gregorian_date) DO UPDATE SET
        hijri_year = EXCLUDED.hijri_year,
        hijri_month = EXCLUDED.hijri_month,
        hijri_day = EXCLUDED.hijri_day,
        reason = EXCLUDED.reason,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    PERFORM adm_audit(
        v_ctx, 'hijri_override', p_gregorian_date::text,
        CASE WHEN v_before IS NULL THEN 'create' ELSE 'update' END, v_before, v_after
    );
    RETURN adm_hijri(v_ctx.masjid_id);
END $$;

CREATE OR REPLACE FUNCTION admin_hijri_delete_override(p_gregorian_date DATE)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('settings.manage', true);
    v_before JSONB;
BEGIN
    PERFORM adm_need_date(p_gregorian_date);
    SELECT adm_row(to_jsonb(o)) INTO v_before FROM hijri_date_overrides o
    WHERE o.masjid_id = v_ctx.masjid_id AND o.gregorian_date = p_gregorian_date;
    IF v_before IS NULL THEN
        PERFORM app_fail(404, 'not_found', 'There is no override for that date.');
    END IF;
    DELETE FROM hijri_date_overrides o
    WHERE o.masjid_id = v_ctx.masjid_id AND o.gregorian_date = p_gregorian_date;
    PERFORM adm_audit(v_ctx, 'hijri_override', p_gregorian_date::text, 'delete', v_before, NULL);
END $$;

-- ================================================================ events

CREATE OR REPLACE FUNCTION adm_event_json(p islamic_events)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'category', p.category,
        'description', p.description,
        'recommended_acts', p.recommended_acts,
        'gregorian_date', p.gregorian_date,
        'hijri_month', p.hijri_month,
        'hijri_day', p.hijri_day,
        'is_published', p.is_published,
        'updated_at', p.updated_at
    )
$$;

-- An event has either a Gregorian date, or a Hijri month and day (it then
-- repeats every Hijri year). Never both, never neither.
CREATE OR REPLACE FUNCTION adm_check_event_dates(p_gregorian DATE, p_month INTEGER, p_day INTEGER)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF (p_month IS NULL) <> (p_day IS NULL) THEN
        PERFORM app_fail(422, 'validation_error', 'Give both the Hijri month and the Hijri day.');
    END IF;
    IF (p_month IS NOT NULL) = (p_gregorian IS NOT NULL) THEN
        PERFORM app_fail(
            422, 'validation_error',
            'Give either a Gregorian date or a Hijri month and day, not both.'
        );
    END IF;
END $$;

CREATE OR REPLACE FUNCTION adm_event_category(p JSONB)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
    v_category TEXT := app_text(p, 'category', 'The category', 16);
BEGIN
    IF v_category IS NULL OR v_category NOT IN ('islamic', 'masjid') THEN
        PERFORM app_fail(
            422, 'validation_error', 'Choose whether this is an Islamic or a masjid event.'
        );
    END IF;
    RETURN v_category;
END $$;

-- Loads one live (not archived) event of this masjid, locked for the change.
CREATE OR REPLACE FUNCTION adm_event(p_ctx admin_ctx, p_id UUID)
RETURNS islamic_events
LANGUAGE plpgsql
AS $$
DECLARE
    v_row islamic_events;
BEGIN
    SELECT e.* INTO v_row FROM islamic_events e
    WHERE e.id = p_id AND e.masjid_id = p_ctx.masjid_id AND e.archived_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        PERFORM app_fail(404, 'not_found', 'Event not found.');
    END IF;
    RETURN v_row;
END $$;

-- Editing a published item changes what worshippers see, so it needs publish rights.
CREATE OR REPLACE FUNCTION adm_need_publish_rights(p_ctx admin_ctx, p_is_published BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF p_is_published AND NOT adm_can(p_ctx, 'content.publish') THEN
        PERFORM app_fail(
            403, 'permission_denied',
            'This item is already published. Only an admin or owner can change it.'
        );
    END IF;
END $$;

CREATE OR REPLACE FUNCTION admin_events_list()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
BEGIN
    RETURN jsonb_build_object('items', (
        SELECT coalesce(jsonb_agg(adm_event_json(e) ORDER BY e.updated_at DESC, e.id), '[]'::jsonb)
        FROM islamic_events e
        WHERE e.masjid_id = v_ctx.masjid_id AND e.archived_at IS NULL
    ));
END $$;

CREATE OR REPLACE FUNCTION admin_event_create(p_event JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_row islamic_events;
BEGIN
    PERFORM app_check_keys(
        p_event,
        ARRAY['title', 'category', 'description', 'recommended_acts', 'gregorian_date',
              'hijri_month', 'hijri_day'],
        'The event'
    );
    v_row.id := gen_random_uuid();
    v_row.title := app_text(p_event, 'title', 'The title', 200, true);
    v_row.category := CASE
        WHEN jsonb_typeof(p_event -> 'category') IN ('null') OR NOT (p_event ? 'category')
            THEN 'islamic'
        ELSE adm_event_category(p_event)
    END;
    v_row.description := app_text(p_event, 'description', 'The description', 5000);
    v_row.recommended_acts := app_text(p_event, 'recommended_acts', 'The recommended acts', 5000);
    v_row.gregorian_date := app_date(p_event, 'gregorian_date', 'The date');
    v_row.hijri_month := app_int(p_event, 'hijri_month', 'The Hijri month', 1, 12);
    v_row.hijri_day := app_int(p_event, 'hijri_day', 'The Hijri day', 1, 30);
    PERFORM adm_check_event_dates(v_row.gregorian_date, v_row.hijri_month, v_row.hijri_day);

    INSERT INTO islamic_events (
        id, masjid_id, title, category, description, recommended_acts, hijri_month, hijri_day,
        gregorian_date, is_published, created_by, updated_by, created_at, updated_at
    )
    VALUES (
        v_row.id, v_ctx.masjid_id, v_row.title, v_row.category, v_row.description,
        v_row.recommended_acts, v_row.hijri_month, v_row.hijri_day, v_row.gregorian_date,
        false, v_ctx.user_id, v_ctx.user_id, v_ctx.called_at, v_ctx.called_at
    )
    RETURNING * INTO v_row;

    PERFORM adm_audit(
        v_ctx, 'islamic_event', v_row.id::text, 'create', NULL, adm_row(to_jsonb(v_row))
    );
    RETURN adm_event_json(v_row);
END $$;

-- Only the fields that are sent are changed.
CREATE OR REPLACE FUNCTION admin_event_update(p_id UUID, p_changes JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_before islamic_events;
    v_new islamic_events;
BEGIN
    PERFORM app_check_keys(
        p_changes,
        ARRAY['title', 'category', 'description', 'recommended_acts', 'gregorian_date',
              'hijri_month', 'hijri_day'],
        'The event'
    );
    v_before := adm_event(v_ctx, p_id);
    PERFORM adm_need_publish_rights(v_ctx, v_before.is_published);
    IF p_changes = '{}'::jsonb THEN
        RETURN adm_event_json(v_before);
    END IF;

    v_new := v_before;
    IF p_changes ? 'title' THEN
        v_new.title := app_text(p_changes, 'title', 'The title', 200, true);
    END IF;
    IF p_changes ? 'category' THEN
        v_new.category := adm_event_category(p_changes);
    END IF;
    IF p_changes ? 'description' THEN
        v_new.description := app_text(p_changes, 'description', 'The description', 5000);
    END IF;
    IF p_changes ? 'recommended_acts' THEN
        v_new.recommended_acts :=
            app_text(p_changes, 'recommended_acts', 'The recommended acts', 5000);
    END IF;
    IF p_changes ? 'gregorian_date' THEN
        v_new.gregorian_date := app_date(p_changes, 'gregorian_date', 'The date');
    END IF;
    IF p_changes ? 'hijri_month' THEN
        v_new.hijri_month := app_int(p_changes, 'hijri_month', 'The Hijri month', 1, 12);
    END IF;
    IF p_changes ? 'hijri_day' THEN
        v_new.hijri_day := app_int(p_changes, 'hijri_day', 'The Hijri day', 1, 30);
    END IF;
    PERFORM adm_check_event_dates(v_new.gregorian_date, v_new.hijri_month, v_new.hijri_day);

    UPDATE islamic_events e SET
        title = v_new.title,
        category = v_new.category,
        description = v_new.description,
        recommended_acts = v_new.recommended_acts,
        gregorian_date = v_new.gregorian_date,
        hijri_month = v_new.hijri_month,
        hijri_day = v_new.hijri_day,
        updated_by = v_ctx.user_id,
        updated_at = v_ctx.called_at
    WHERE e.id = p_id
    RETURNING e.* INTO v_new;

    PERFORM adm_audit(
        v_ctx, 'islamic_event', p_id::text, 'update',
        adm_row(to_jsonb(v_before)), adm_row(to_jsonb(v_new))
    );
    RETURN adm_event_json(v_new);
END $$;

-- p_confirm is required to publish. Taking an event down needs no confirmation.
CREATE OR REPLACE FUNCTION admin_event_set_published(
    p_id UUID, p_published BOOLEAN, p_confirm BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_before islamic_events;
    v_after islamic_events;
BEGIN
    IF p_published IS NULL THEN
        PERFORM app_fail(422, 'validation_error', 'Say whether to publish or to take down.');
    END IF;
    IF p_published THEN
        PERFORM adm_need_confirm(p_confirm);
    END IF;
    v_before := adm_event(v_ctx, p_id);
    IF v_before.is_published = p_published THEN
        RETURN adm_event_json(v_before);
    END IF;
    UPDATE islamic_events e SET
        is_published = p_published, updated_by = v_ctx.user_id, updated_at = v_ctx.called_at
    WHERE e.id = p_id
    RETURNING e.* INTO v_after;
    PERFORM adm_audit(
        v_ctx, 'islamic_event', p_id::text,
        CASE WHEN p_published THEN 'publish' ELSE 'unpublish' END,
        adm_row(to_jsonb(v_before)), adm_row(to_jsonb(v_after))
    );
    RETURN adm_event_json(v_after);
END $$;

-- Archived events disappear from the app but stay in the database for the record.
CREATE OR REPLACE FUNCTION admin_event_delete(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_before islamic_events;
BEGIN
    v_before := adm_event(v_ctx, p_id);
    PERFORM adm_need_publish_rights(v_ctx, v_before.is_published);
    UPDATE islamic_events e SET
        is_published = false, archived_at = v_ctx.called_at,
        updated_by = v_ctx.user_id, updated_at = v_ctx.called_at
    WHERE e.id = p_id;
    PERFORM adm_audit(
        v_ctx, 'islamic_event', p_id::text, 'delete', adm_row(to_jsonb(v_before)), NULL
    );
END $$;

-- ================================================================ announcements

CREATE OR REPLACE FUNCTION adm_announcement_json(p announcements)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'body', p.body,
        'category', p.category,
        'publish_at', p.publish_at,
        'expires_at', p.expires_at,
        'is_published', p.is_published,
        'send_push', p.send_push,
        'push_sent_at', p.push_sent_at,
        'created_at', p.created_at,
        'updated_at', p.updated_at
    )
$$;

CREATE OR REPLACE FUNCTION adm_announcement(p_ctx admin_ctx, p_id UUID)
RETURNS announcements
LANGUAGE plpgsql
AS $$
DECLARE
    v_row announcements;
BEGIN
    SELECT a.* INTO v_row FROM announcements a
    WHERE a.id = p_id AND a.masjid_id = p_ctx.masjid_id AND a.archived_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        PERFORM app_fail(404, 'not_found', 'Announcement not found.');
    END IF;
    RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION adm_check_window(p_publish_at TIMESTAMPTZ, p_expires_at TIMESTAMPTZ)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF p_publish_at IS NOT NULL AND p_expires_at IS NOT NULL AND p_expires_at <= p_publish_at THEN
        PERFORM app_fail(
            422, 'validation_error', 'The expiry time must be after the publish time.'
        );
    END IF;
END $$;

CREATE OR REPLACE FUNCTION admin_announcements_list(
    p_limit INTEGER DEFAULT 20, p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN
        PERFORM app_fail(422, 'validation_error', 'The page size or position is not valid.');
    END IF;
    RETURN jsonb_build_object(
        'items', (
            SELECT coalesce(
                jsonb_agg(
                    adm_announcement_json(a.item)
                    ORDER BY (a.item).created_at DESC, (a.item).id
                ),
                '[]'::jsonb
            )
            FROM (
                SELECT x AS item FROM announcements x
                WHERE x.masjid_id = v_ctx.masjid_id AND x.archived_at IS NULL
                ORDER BY x.created_at DESC, x.id
                LIMIT p_limit OFFSET p_offset
            ) AS a
        ),
        'total', (
            SELECT count(*) FROM announcements x
            WHERE x.masjid_id = v_ctx.masjid_id AND x.archived_at IS NULL
        ),
        'limit', p_limit,
        'offset', p_offset
    );
END $$;

CREATE OR REPLACE FUNCTION admin_announcement_create(p_announcement JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_row announcements;
BEGIN
    PERFORM app_check_keys(
        p_announcement, ARRAY['title', 'body', 'category', 'publish_at', 'expires_at'],
        'The announcement'
    );
    v_row.title := app_text(p_announcement, 'title', 'The title', 200, true);
    v_row.body := app_text(p_announcement, 'body', 'The text', 5000, true);
    v_row.category := app_text(p_announcement, 'category', 'The category', 50);
    -- Optional. When set, the announcement appears from this moment once published.
    v_row.publish_at := app_timestamptz(p_announcement, 'publish_at', 'The publish time');
    v_row.expires_at := app_timestamptz(p_announcement, 'expires_at', 'The expiry time');
    PERFORM adm_check_window(v_row.publish_at, v_row.expires_at);

    INSERT INTO announcements (
        id, masjid_id, title, body, category, publish_at, expires_at, is_published, send_push,
        created_by, updated_by, created_at, updated_at
    )
    VALUES (
        gen_random_uuid(), v_ctx.masjid_id, v_row.title, v_row.body, v_row.category,
        v_row.publish_at, v_row.expires_at, false, false,
        v_ctx.user_id, v_ctx.user_id, v_ctx.called_at, v_ctx.called_at
    )
    RETURNING * INTO v_row;

    PERFORM adm_audit(
        v_ctx, 'announcement', v_row.id::text, 'create', NULL, adm_row(to_jsonb(v_row))
    );
    RETURN adm_announcement_json(v_row);
END $$;

CREATE OR REPLACE FUNCTION admin_announcement_update(p_id UUID, p_changes JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_before announcements;
    v_new announcements;
BEGIN
    PERFORM app_check_keys(
        p_changes, ARRAY['title', 'body', 'category', 'publish_at', 'expires_at'],
        'The announcement'
    );
    v_before := adm_announcement(v_ctx, p_id);
    PERFORM adm_need_publish_rights(v_ctx, v_before.is_published);
    IF p_changes = '{}'::jsonb THEN
        RETURN adm_announcement_json(v_before);
    END IF;

    v_new := v_before;
    IF p_changes ? 'title' THEN
        v_new.title := app_text(p_changes, 'title', 'The title', 200, true);
    END IF;
    IF p_changes ? 'body' THEN
        v_new.body := app_text(p_changes, 'body', 'The text', 5000, true);
    END IF;
    IF p_changes ? 'category' THEN
        v_new.category := app_text(p_changes, 'category', 'The category', 50);
    END IF;
    IF p_changes ? 'publish_at' THEN
        v_new.publish_at := app_timestamptz(p_changes, 'publish_at', 'The publish time');
    END IF;
    IF p_changes ? 'expires_at' THEN
        v_new.expires_at := app_timestamptz(p_changes, 'expires_at', 'The expiry time');
    END IF;
    PERFORM adm_check_window(v_new.publish_at, v_new.expires_at);

    UPDATE announcements a SET
        title = v_new.title,
        body = v_new.body,
        category = v_new.category,
        publish_at = v_new.publish_at,
        expires_at = v_new.expires_at,
        updated_by = v_ctx.user_id,
        updated_at = v_ctx.called_at
    WHERE a.id = p_id
    RETURNING a.* INTO v_new;

    PERFORM adm_audit(
        v_ctx, 'announcement', p_id::text, 'update',
        adm_row(to_jsonb(v_before)), adm_row(to_jsonb(v_new))
    );
    RETURN adm_announcement_json(v_new);
END $$;

-- A push is requested at most once per announcement, so a repeated publish
-- never notifies worshippers twice.
CREATE OR REPLACE FUNCTION admin_announcement_publish(
    p_id UUID, p_confirm BOOLEAN, p_send_push BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_before announcements;
    v_after announcements;
    v_push BOOLEAN;
BEGIN
    PERFORM adm_need_confirm(p_confirm);
    v_before := adm_announcement(v_ctx, p_id);
    v_push := coalesce(p_send_push, false) AND v_before.push_sent_at IS NULL;
    IF v_before.is_published AND NOT v_push THEN
        RETURN jsonb_build_object(
            'announcement', adm_announcement_json(v_before),
            'changed', false,
            'push_requested', false
        );
    END IF;

    UPDATE announcements a SET
        is_published = true,
        send_push = a.send_push OR v_push,
        push_sent_at = CASE WHEN v_push THEN v_ctx.called_at ELSE a.push_sent_at END,
        updated_by = v_ctx.user_id,
        updated_at = v_ctx.called_at
    WHERE a.id = p_id
    RETURNING a.* INTO v_after;

    PERFORM adm_audit(
        v_ctx, 'announcement', p_id::text, 'publish',
        adm_row(to_jsonb(v_before)), adm_row(to_jsonb(v_after))
    );
    IF v_push THEN
        PERFORM push_send(
            v_ctx.masjid_id, v_ctx.user_id, v_after.title, left(v_after.body, 240),
            jsonb_build_object('screen', 'announcements', 'announcement_id', v_after.id)
        );
    END IF;
    RETURN jsonb_build_object(
        'announcement', adm_announcement_json(v_after),
        'changed', true,
        'push_requested', v_push
    );
END $$;

CREATE OR REPLACE FUNCTION admin_announcement_unpublish(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_before announcements;
    v_after announcements;
BEGIN
    v_before := adm_announcement(v_ctx, p_id);
    IF NOT v_before.is_published THEN
        RETURN adm_announcement_json(v_before);
    END IF;
    UPDATE announcements a SET
        is_published = false, updated_by = v_ctx.user_id, updated_at = v_ctx.called_at
    WHERE a.id = p_id
    RETURNING a.* INTO v_after;
    PERFORM adm_audit(
        v_ctx, 'announcement', p_id::text, 'unpublish',
        adm_row(to_jsonb(v_before)), adm_row(to_jsonb(v_after))
    );
    RETURN adm_announcement_json(v_after);
END $$;

CREATE OR REPLACE FUNCTION admin_announcement_delete(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_before announcements;
BEGIN
    v_before := adm_announcement(v_ctx, p_id);
    PERFORM adm_need_publish_rights(v_ctx, v_before.is_published);
    UPDATE announcements a SET
        is_published = false, archived_at = v_ctx.called_at,
        updated_by = v_ctx.user_id, updated_at = v_ctx.called_at
    WHERE a.id = p_id;
    PERFORM adm_audit(
        v_ctx, 'announcement', p_id::text, 'delete', adm_row(to_jsonb(v_before)), NULL
    );
END $$;

-- ================================================================ ramadan
--
-- The Ramadan timetable is one document: saving replaces the whole draft and
-- publishing replaces the whole published timetable.

CREATE OR REPLACE FUNCTION adm_check_ramadan(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_item JSONB;
    v_day INTEGER;
    v_date DATE;
    v_sehri TIME;
    v_iftar TIME;
    v_days INTEGER[] := ARRAY[]::integer[];
    v_dates DATE[] := ARRAY[]::date[];
    v_out JSONB := '[]'::jsonb;
BEGIN
    PERFORM adm_need_list(p, 1, 30, 'Ramadan days');
    FOR v_item IN SELECT value FROM jsonb_array_elements(p) LOOP
        PERFORM app_check_keys(
            v_item, ARRAY['ramadan_day', 'gregorian_date', 'sehri_end_time', 'iftar_time'],
            'Each Ramadan day'
        );
        v_day := app_int(v_item, 'ramadan_day', 'The Ramadan day', 1, 30, true);
        v_date := app_date(v_item, 'gregorian_date', format('The date of day %s', v_day), true);
        v_sehri := app_time(v_item, 'sehri_end_time', format('Day %s Sehri end', v_day), true);
        v_iftar := app_time(v_item, 'iftar_time', format('Day %s Iftar', v_day), true);
        IF v_sehri >= v_iftar THEN
            PERFORM app_fail(
                422, 'validation_error',
                format('Day %s: Sehri end must be earlier than Iftar.', v_day)
            );
        END IF;
        IF v_day = ANY (v_days) THEN
            PERFORM app_fail(422, 'validation_error', 'Each Ramadan day may appear only once.');
        END IF;
        IF v_date = ANY (v_dates) THEN
            PERFORM app_fail(422, 'validation_error', 'Each date may appear only once.');
        END IF;
        v_days := v_days || v_day;
        v_dates := v_dates || v_date;
        v_out := v_out || jsonb_build_object(
            'ramadan_day', v_day, 'gregorian_date', v_date,
            'sehri_end_time', v_sehri, 'iftar_time', v_iftar
        );
    END LOOP;

    IF EXISTS (
        SELECT 1 FROM (
            SELECT (e ->> 'gregorian_date')::date AS day_date,
                   lag((e ->> 'gregorian_date')::date)
                       OVER (ORDER BY (e ->> 'ramadan_day')::integer) AS previous_date
            FROM jsonb_array_elements(v_out) AS e
        ) AS x
        WHERE x.day_date <= x.previous_date
    ) THEN
        PERFORM app_fail(422, 'validation_error', 'Ramadan days must be in date order.');
    END IF;
    RETURN v_out;
END $$;

CREATE OR REPLACE FUNCTION adm_ramadan_rows(p_masjid UUID, p_status TEXT, p_stamps BOOLEAN)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'ramadan_day', r.ramadan_day,
                'gregorian_date', r.gregorian_date,
                'sehri_end_time', r.sehri_end_time,
                'iftar_time', r.iftar_time
            ) || CASE WHEN p_stamps
                THEN jsonb_build_object('updated_at', r.updated_at, 'published_at', r.published_at)
                ELSE '{}'::jsonb
            END
            ORDER BY r.gregorian_date
        ),
        '[]'::jsonb
    )
    FROM ramadan_schedule r
    WHERE r.masjid_id = p_masjid AND r.status = p_status
$$;

CREATE OR REPLACE FUNCTION adm_ramadan(p_masjid UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
    SELECT jsonb_build_object(
        'is_enabled', coalesce(
            (SELECT s.is_enabled FROM ramadan_settings s WHERE s.masjid_id = p_masjid), false
        ),
        'ramadan_year', (SELECT s.ramadan_year FROM ramadan_settings s WHERE s.masjid_id = p_masjid),
        'draft', d.draft,
        'published', adm_ramadan_rows(p_masjid, 'published', true),
        'has_unpublished_changes', d.draft <> '[]'::jsonb
    )
    FROM (SELECT adm_ramadan_rows(p_masjid, 'draft', true) AS draft) AS d
$$;

CREATE OR REPLACE FUNCTION admin_ramadan()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter(NULL);
BEGIN
    RETURN adm_ramadan(v_ctx.masjid_id);
END $$;

CREATE OR REPLACE FUNCTION admin_ramadan_save_settings(
    p_is_enabled BOOLEAN, p_ramadan_year INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('settings.manage', true);
    v_before JSONB;
BEGIN
    IF p_is_enabled IS NULL THEN
        PERFORM app_fail(422, 'validation_error', 'Say whether Ramadan mode is on or off.');
    END IF;
    IF p_ramadan_year IS NOT NULL AND p_ramadan_year NOT BETWEEN 1343 AND 1500 THEN
        PERFORM app_fail(422, 'validation_error', 'The Hijri year must be between 1343 and 1500.');
    END IF;
    SELECT adm_row(to_jsonb(s)) INTO v_before FROM ramadan_settings s
    WHERE s.masjid_id = v_ctx.masjid_id;

    INSERT INTO ramadan_settings (masjid_id, is_enabled, ramadan_year, updated_by, updated_at)
    VALUES (v_ctx.masjid_id, p_is_enabled, p_ramadan_year, v_ctx.user_id, v_ctx.called_at)
    ON CONFLICT (masjid_id) DO UPDATE SET
        is_enabled = EXCLUDED.is_enabled,
        ramadan_year = EXCLUDED.ramadan_year,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    PERFORM adm_audit(
        v_ctx, 'ramadan_settings', v_ctx.masjid_id::text,
        CASE WHEN v_before IS NULL THEN 'create' ELSE 'update' END,
        v_before,
        jsonb_build_object('is_enabled', p_is_enabled, 'ramadan_year', p_ramadan_year)
    );
    RETURN adm_ramadan(v_ctx.masjid_id);
END $$;

CREATE OR REPLACE FUNCTION admin_ramadan_save_schedule(p_days JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.edit', true);
    v_entries JSONB := adm_check_ramadan(p_days);
    v_before JSONB := adm_ramadan_rows(v_ctx.masjid_id, 'draft', false);
BEGIN
    DELETE FROM ramadan_schedule r
    WHERE r.masjid_id = v_ctx.masjid_id AND r.status = 'draft';

    INSERT INTO ramadan_schedule (
        id, masjid_id, ramadan_day, gregorian_date, sehri_end_time, iftar_time, status,
        updated_by, created_at, updated_at
    )
    SELECT gen_random_uuid(), v_ctx.masjid_id, e.ramadan_day, e.gregorian_date,
           e.sehri_end_time, e.iftar_time, 'draft', v_ctx.user_id, v_ctx.called_at, v_ctx.called_at
    FROM jsonb_to_recordset(v_entries)
        AS e(ramadan_day SMALLINT, gregorian_date DATE, sehri_end_time TIME, iftar_time TIME);

    PERFORM adm_audit(
        v_ctx, 'ramadan_schedule', 'schedule',
        CASE WHEN v_before = '[]'::jsonb THEN 'create' ELSE 'update' END,
        jsonb_build_object('draft', v_before),
        jsonb_build_object('draft', adm_ramadan_rows(v_ctx.masjid_id, 'draft', false))
    );
    RETURN adm_ramadan(v_ctx.masjid_id);
END $$;

CREATE OR REPLACE FUNCTION admin_ramadan_publish(p_confirm BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('content.publish', true);
    v_draft JSONB;
    v_before JSONB;
    v_dates DATE[];
BEGIN
    PERFORM adm_need_confirm(p_confirm);
    v_draft := adm_ramadan_rows(v_ctx.masjid_id, 'draft', false);
    IF v_draft = '[]'::jsonb THEN
        RETURN adm_publish_result(ARRAY[]::date[], false);
    END IF;
    v_before := adm_ramadan_rows(v_ctx.masjid_id, 'published', false);

    DELETE FROM ramadan_schedule r
    WHERE r.masjid_id = v_ctx.masjid_id AND r.status = 'published';

    UPDATE ramadan_schedule r SET
        status = 'published', published_at = v_ctx.called_at,
        updated_by = v_ctx.user_id, updated_at = v_ctx.called_at
    WHERE r.masjid_id = v_ctx.masjid_id AND r.status = 'draft';

    PERFORM adm_audit(
        v_ctx, 'ramadan_schedule', 'schedule', 'publish',
        jsonb_build_object('published', v_before),
        jsonb_build_object('published', v_draft)
    );
    SELECT array_agg((e ->> 'gregorian_date')::date ORDER BY (e ->> 'gregorian_date')::date)
    INTO v_dates
    FROM jsonb_array_elements(v_draft) AS e;
    RETURN adm_publish_result(v_dates, false);
END $$;

-- ================================================================ masjid and app settings

-- Every field is replaced: one that is left out is cleared.
CREATE OR REPLACE FUNCTION admin_masjid_update(p_masjid JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    c_fields CONSTANT TEXT[] := ARRAY[
        'name', 'address', 'latitude', 'longitude', 'history_text', 'phone', 'email',
        'website_url', 'youtube_url', 'instagram_url'
    ];
    v_ctx admin_ctx := adm_enter('settings.manage', true);
    v_before JSONB;
    v_after JSONB;
    v_phone TEXT;
    v_latitude DOUBLE PRECISION;
    v_longitude DOUBLE PRECISION;
BEGIN
    PERFORM app_check_keys(p_masjid, c_fields, 'The masjid details');
    v_latitude := app_number(p_masjid, 'latitude', 'The latitude', -90, 90);
    v_longitude := app_number(p_masjid, 'longitude', 'The longitude', -180, 180);
    IF (v_latitude IS NULL) <> (v_longitude IS NULL) THEN
        PERFORM app_fail(422, 'validation_error', 'Give both latitude and longitude, or neither.');
    END IF;
    -- One number, or several separated by a slash, comma or semicolon.
    v_phone := app_text(p_masjid, 'phone', 'The phone number', 50);
    IF v_phone IS NOT NULL AND v_phone !~ '^[0-9+()[:space:]/,;-]{5,50}$' THEN
        PERFORM app_fail(422, 'validation_error', 'The phone number is not valid.');
    END IF;
    v_after := jsonb_build_object(
        'name', app_text(p_masjid, 'name', 'The name', 200, true),
        'address', app_text(p_masjid, 'address', 'The address', 1000),
        'latitude', v_latitude,
        'longitude', v_longitude,
        'history_text', app_text(p_masjid, 'history_text', 'The history', 20000),
        'phone', v_phone,
        'email', app_email(p_masjid, 'email', 'The email'),
        'website_url', app_https_url(p_masjid, 'website_url', 'The website address'),
        'youtube_url', app_https_url(p_masjid, 'youtube_url', 'The YouTube address'),
        'instagram_url', app_https_url(p_masjid, 'instagram_url', 'The Instagram address')
    );

    SELECT jsonb_object_agg(e.key, e.value) INTO v_before
    FROM masjids m, jsonb_each(to_jsonb(m)) AS e
    WHERE m.id = v_ctx.masjid_id AND e.key = ANY (c_fields);

    UPDATE masjids m SET
        name = v_after ->> 'name',
        address = v_after ->> 'address',
        latitude = v_latitude,
        longitude = v_longitude,
        history_text = v_after ->> 'history_text',
        phone = v_phone,
        email = v_after ->> 'email',
        website_url = v_after ->> 'website_url',
        youtube_url = v_after ->> 'youtube_url',
        instagram_url = v_after ->> 'instagram_url',
        updated_at = v_ctx.called_at
    WHERE m.id = v_ctx.masjid_id;

    PERFORM adm_audit(v_ctx, 'masjid', v_ctx.masjid_id::text, 'update', v_before, v_after);
END $$;

CREATE OR REPLACE FUNCTION admin_app_settings_update(p_settings JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    c_fields CONSTANT TEXT[] := ARRAY[
        'minimum_supported_app_version', 'latest_app_version', 'update_banner_title',
        'update_banner_body', 'update_banner_url', 'is_update_banner_enabled', 'developer_contact'
    ];
    c_version CONSTANT TEXT := '^[0-9]+(\.[0-9]+){0,3}$';
    v_ctx admin_ctx := adm_enter('settings.manage', true);
    v_before JSONB;
    v_after JSONB;
    v_minimum TEXT;
    v_latest TEXT;
    v_enabled BOOLEAN;
BEGIN
    PERFORM app_check_keys(p_settings, c_fields, 'The app settings');
    v_minimum := app_text(p_settings, 'minimum_supported_app_version', 'The minimum version', 32);
    v_latest := app_text(p_settings, 'latest_app_version', 'The latest version', 32);
    IF (v_minimum IS NOT NULL AND v_minimum !~ c_version)
       OR (v_latest IS NOT NULL AND v_latest !~ c_version) THEN
        PERFORM app_fail(422, 'validation_error', 'Write app versions like 1.2 or 1.2.3.');
    END IF;
    v_enabled := app_bool(p_settings, 'is_update_banner_enabled', 'The update banner switch', false);
    v_after := jsonb_build_object(
        'minimum_supported_app_version', v_minimum,
        'latest_app_version', v_latest,
        'update_banner_title', app_text(p_settings, 'update_banner_title', 'The banner title', 200),
        'update_banner_body', app_text(p_settings, 'update_banner_body', 'The banner text', 1000),
        'update_banner_url', app_https_url(p_settings, 'update_banner_url', 'The banner link'),
        'is_update_banner_enabled', v_enabled,
        'developer_contact', app_text(p_settings, 'developer_contact', 'The developer contact', 254)
    );
    IF v_enabled AND v_after ->> 'update_banner_title' IS NULL THEN
        PERFORM app_fail(
            422, 'validation_error', 'Add a banner title before turning the update banner on.'
        );
    END IF;

    SELECT jsonb_object_agg(e.key, e.value) INTO v_before
    FROM app_settings s, jsonb_each(to_jsonb(s)) AS e
    WHERE s.masjid_id = v_ctx.masjid_id AND e.key = ANY (c_fields);

    INSERT INTO app_settings (
        masjid_id, minimum_supported_app_version, latest_app_version, update_banner_title,
        update_banner_body, update_banner_url, is_update_banner_enabled, developer_contact,
        updated_by, updated_at
    )
    VALUES (
        v_ctx.masjid_id, v_minimum, v_latest, v_after ->> 'update_banner_title',
        v_after ->> 'update_banner_body', v_after ->> 'update_banner_url', v_enabled,
        v_after ->> 'developer_contact', v_ctx.user_id, v_ctx.called_at
    )
    ON CONFLICT (masjid_id) DO UPDATE SET
        minimum_supported_app_version = EXCLUDED.minimum_supported_app_version,
        latest_app_version = EXCLUDED.latest_app_version,
        update_banner_title = EXCLUDED.update_banner_title,
        update_banner_body = EXCLUDED.update_banner_body,
        update_banner_url = EXCLUDED.update_banner_url,
        is_update_banner_enabled = EXCLUDED.is_update_banner_enabled,
        developer_contact = EXCLUDED.developer_contact,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

    PERFORM adm_audit(
        v_ctx, 'app_settings', v_ctx.masjid_id::text,
        CASE WHEN v_before IS NULL THEN 'create' ELSE 'update' END, v_before, v_after
    );
END $$;

-- ================================================================ admin accounts (owner only)

CREATE OR REPLACE FUNCTION adm_user_json(p admin_profiles)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT jsonb_build_object(
        'id', p.id,
        'auth_user_id', p.auth_user_id,
        'email', p.email,
        'role', p.role,
        'is_active', p.is_active,
        'created_at', p.created_at,
        'updated_at', p.updated_at
    )
$$;

-- Creates the sign-in account at Supabase Auth and returns its id.
--
-- This is the only code that uses the Supabase secret key. The key is kept
-- encrypted in Supabase Vault (never in the app) and is used for one thing:
-- the owner creating an admin account. Set it with
-- backend/scripts/store_secrets.py.
CREATE OR REPLACE FUNCTION adm_auth_create_user(p_email TEXT, p_password TEXT)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
    v_url TEXT;
    v_key TEXT;
    v_status INTEGER;
    v_content TEXT;
    v_id UUID;
BEGIN
    IF to_regclass('vault.decrypted_secrets') IS NOT NULL
       AND to_regtype('extensions.http_request') IS NOT NULL THEN
        SELECT
            max(s.decrypted_secret) FILTER (WHERE s.name = 'alfalaah_project_url'),
            max(s.decrypted_secret) FILTER (WHERE s.name = 'alfalaah_service_key')
        INTO v_url, v_key
        FROM vault.decrypted_secrets s
        WHERE s.name IN ('alfalaah_project_url', 'alfalaah_service_key');
    END IF;
    IF coalesce(v_url, '') = '' OR coalesce(v_key, '') = '' THEN
        PERFORM app_fail(
            503, 'auth_admin_not_configured', 'Creating admin accounts is not set up yet.'
        );
    END IF;

    BEGIN
        -- Must finish well inside the Data API's eight-second limit.
        PERFORM extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '6000');
        SELECT r.status, r.content INTO v_status, v_content
        FROM extensions.http(
            ROW(
                'POST',
                rtrim(v_url, '/') || '/auth/v1/admin/users',
                ARRAY[
                    extensions.http_header('apikey', v_key),
                    extensions.http_header('Authorization', 'Bearer ' || v_key)
                ],
                'application/json',
                jsonb_build_object(
                    'email', p_email, 'password', p_password, 'email_confirm', true
                )::text
            )::extensions.http_request
        ) AS r;
    EXCEPTION WHEN OTHERS THEN
        v_status := NULL;
    END;

    IF v_status IS NULL THEN
        PERFORM app_fail(
            503, 'auth_unavailable', 'The sign-in service could not be reached. Please try again.'
        );
    END IF;
    IF v_status IN (409, 422) THEN
        PERFORM app_fail(
            409, 'account_exists_or_invalid',
            'That account could not be created. The email may already be in use, '
            || 'or the password may not meet the sign-in service''s rules.'
        );
    END IF;
    IF v_status >= 400 THEN
        PERFORM app_fail(
            503, 'auth_unavailable', 'The sign-in service rejected the request. Please try again.'
        );
    END IF;
    BEGIN
        v_id := (v_content::jsonb ->> 'id')::uuid;
    EXCEPTION WHEN OTHERS THEN
        v_id := NULL;
    END;
    IF v_id IS NULL THEN
        PERFORM app_fail(
            502, 'auth_unexpected_response', 'The sign-in service gave an unexpected answer.'
        );
    END IF;
    RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION admin_users_list()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('users.manage');
BEGIN
    RETURN jsonb_build_object('items', (
        SELECT coalesce(jsonb_agg(adm_user_json(p) ORDER BY p.created_at, p.id), '[]'::jsonb)
        FROM admin_profiles p
        WHERE p.masjid_id = v_ctx.masjid_id
    ));
END $$;

-- p_password is a temporary password the owner shares privately. The new
-- admin should change it. It is passed on to the sign-in service and is never
-- stored or written to the audit log here.
CREATE OR REPLACE FUNCTION admin_user_create(p_email TEXT, p_password TEXT, p_role TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('users.manage', true);
    v_email TEXT := app_email(jsonb_build_object('email', p_email), 'email', 'The email', true);
    v_row admin_profiles;
BEGIN
    IF p_password IS NULL OR length(p_password) NOT BETWEEN 12 AND 72 THEN
        PERFORM app_fail(
            422, 'validation_error', 'The temporary password must be 12 to 72 characters long.'
        );
    END IF;
    IF p_role IS NULL OR p_role NOT IN ('owner', 'admin', 'editor') THEN
        PERFORM app_fail(422, 'validation_error', 'Choose a role: owner, admin or editor.');
    END IF;
    IF EXISTS (
        SELECT 1 FROM admin_profiles p
        WHERE p.masjid_id = v_ctx.masjid_id AND lower(p.email) = v_email
    ) THEN
        PERFORM app_fail(409, 'admin_exists', 'An admin account with that email already exists.');
    END IF;

    INSERT INTO admin_profiles (
        id, auth_user_id, masjid_id, email, role, is_active, created_at, updated_at
    )
    VALUES (
        gen_random_uuid(), adm_auth_create_user(v_email, p_password), v_ctx.masjid_id,
        v_email, p_role, true, v_ctx.called_at, v_ctx.called_at
    )
    RETURNING * INTO v_row;

    PERFORM adm_audit(
        v_ctx, 'admin_user', v_row.id::text, 'create', NULL,
        jsonb_build_object('email', v_row.email, 'role', v_row.role, 'is_active', v_row.is_active)
    );
    RETURN adm_user_json(v_row);
END $$;

-- Changes a role, or switches an account off or on. A switched-off account
-- loses access on its very next call.
CREATE OR REPLACE FUNCTION admin_user_update(p_id UUID, p_changes JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('users.manage', true);
    v_before admin_profiles;
    v_after admin_profiles;
    v_role TEXT;
    v_active BOOLEAN;
BEGIN
    PERFORM app_check_keys(p_changes, ARRAY['role', 'is_active'], 'The change');
    v_role := app_text(p_changes, 'role', 'The role', 16);
    IF v_role IS NOT NULL AND v_role NOT IN ('owner', 'admin', 'editor') THEN
        PERFORM app_fail(422, 'validation_error', 'Choose a role: owner, admin or editor.');
    END IF;
    IF v_role IS NULL AND jsonb_typeof(p_changes -> 'is_active') IS DISTINCT FROM 'boolean' THEN
        PERFORM app_fail(422, 'validation_error', 'Nothing to change.');
    END IF;

    -- Lock this masjid's accounts so two owners cannot remove each other at once.
    PERFORM 1 FROM admin_profiles p WHERE p.masjid_id = v_ctx.masjid_id FOR UPDATE;
    SELECT p.* INTO v_before FROM admin_profiles p
    WHERE p.id = p_id AND p.masjid_id = v_ctx.masjid_id;
    IF NOT FOUND THEN
        PERFORM app_fail(404, 'not_found', 'Admin account not found.');
    END IF;

    v_role := coalesce(v_role, v_before.role);
    v_active := app_bool(p_changes, 'is_active', 'The active switch', v_before.is_active);

    IF v_before.role = 'owner' AND v_before.is_active
       AND NOT (v_role = 'owner' AND v_active)
       AND (SELECT count(*) FROM admin_profiles p
             WHERE p.masjid_id = v_ctx.masjid_id AND p.role = 'owner' AND p.is_active) <= 1 THEN
        PERFORM app_fail(
            409, 'last_owner', 'This is the only active owner. Make another account an owner first.'
        );
    END IF;
    IF v_role = v_before.role AND v_active = v_before.is_active THEN
        RETURN adm_user_json(v_before);
    END IF;

    UPDATE admin_profiles p SET role = v_role, is_active = v_active, updated_at = v_ctx.called_at
    WHERE p.id = p_id
    RETURNING p.* INTO v_after;

    PERFORM adm_audit(
        v_ctx, 'admin_user', p_id::text, 'update',
        jsonb_build_object(
            'email', v_before.email, 'role', v_before.role, 'is_active', v_before.is_active
        ),
        jsonb_build_object(
            'email', v_after.email, 'role', v_after.role, 'is_active', v_after.is_active
        )
    );
    RETURN adm_user_json(v_after);
END $$;

-- ================================================================ audit log

-- Read-only. There is no function that changes or deletes an audit record.
CREATE OR REPLACE FUNCTION admin_audit_logs(
    p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0, p_entity_type TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ctx admin_ctx := adm_enter('audit.read');
    v_type TEXT := nullif(btrim(p_entity_type), '');
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000
       OR length(v_type) > 64 THEN
        PERFORM app_fail(422, 'validation_error', 'The page size or position is not valid.');
    END IF;
    RETURN jsonb_build_object(
        'items', (
            SELECT coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'id', l.id,
                        'actor_auth_user_id', l.actor_auth_user_id,
                        'actor_email', l.actor_email,
                        'actor_role', l.actor_role,
                        'entity_type', l.entity_type,
                        'entity_id', l.entity_id,
                        'action', l.action,
                        'before_data', l.before_data,
                        'after_data', l.after_data,
                        'request_id', l.request_id,
                        'created_at', l.created_at
                    )
                    ORDER BY l.created_at DESC, l.entity_id, l.id
                ),
                '[]'::jsonb
            )
            FROM (
                SELECT x.*, p.email AS actor_email
                FROM change_audit_logs x
                LEFT JOIN admin_profiles p ON p.auth_user_id = x.actor_auth_user_id
                WHERE x.masjid_id = v_ctx.masjid_id
                  AND (v_type IS NULL OR x.entity_type = v_type)
                ORDER BY x.created_at DESC, x.entity_id, x.id
                LIMIT p_limit OFFSET p_offset
            ) AS l
        ),
        'total', (
            SELECT count(*) FROM change_audit_logs x
            WHERE x.masjid_id = v_ctx.masjid_id AND (v_type IS NULL OR x.entity_type = v_type)
        ),
        'limit', p_limit,
        'offset', p_offset
    );
END $$;

-- ================================================================ who may call what

-- Supabase lets anon and authenticated run new functions by default. Take
-- that away from everything in this file, then let signed-in users call the
-- admin_* functions (which check the role themselves) and nothing else.
DO $$
DECLARE
    v_function RECORD;
BEGIN
    FOR v_function IN
        SELECT p.oid::regprocedure AS signature, p.proname AS name
        FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace
          AND (p.proname LIKE 'app\_%' OR p.proname LIKE 'adm\_%' OR p.proname LIKE 'admin\_%')
    LOOP
        EXECUTE format(
            'REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_function.signature
        );
        IF v_function.name LIKE 'admin\_%' THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_function.signature);
        END IF;
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
