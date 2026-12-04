-- Al-Falaah device sign-up and push sending, inside Supabase.
--
-- There is no separate server. This file gives the database what the server
-- used to do for notifications:
--   * register_device(): the app tells the masjid whether this iPhone should
--     receive pushes. It is the only function here the app can call.
--   * push_send(): called by the admin functions after a publish. It hands the
--     message to Expo's push service through the pg_net extension, which sends
--     it only after the publishing transaction has committed.
--   * push_sweep(): reads Expo's answers, switches off tokens Apple no longer
--     knows, and deletes device rows that are past their retention period.
--
-- Push tokens never leave the database except to Expo. Nobody can read
-- notification_devices through the Data API.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------- extensions

-- pg_net sends the HTTP request to Expo. pg_cron runs the hourly sweep. Both
-- are part of every Supabase project; elsewhere (tests) they are skipped and
-- the functions below simply send nothing.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
        CREATE EXTENSION IF NOT EXISTS pg_net;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
        CREATE EXTENSION IF NOT EXISTS pg_cron;
    END IF;
END $$;

-- ---------------------------------------------------------------- shared checks

-- Stops the request with an HTTP status the app understands. Supabase's Data
-- API turns SQLSTATE 'PT<status>' into that HTTP status; the short code goes
-- in the hint and the sentence in the message.
CREATE OR REPLACE FUNCTION app_fail(p_status INTEGER, p_code TEXT, p_message TEXT)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    RAISE EXCEPTION USING
        ERRCODE = 'PT' || p_status::text,
        MESSAGE = p_message,
        HINT = p_code;
END $$;

-- Unknown fields are refused, so a typo can never be silently ignored.
CREATE OR REPLACE FUNCTION app_check_keys(p JSONB, p_allowed TEXT[], p_what TEXT)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_unknown TEXT;
BEGIN
    IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
        PERFORM app_fail(422, 'validation_error', p_what || ' is missing or is not in the expected form.');
    END IF;
    SELECT string_agg(k, ', ' ORDER BY k) INTO v_unknown
    FROM jsonb_object_keys(p) AS k
    WHERE k <> ALL (p_allowed);
    IF v_unknown IS NOT NULL THEN
        PERFORM app_fail(422, 'validation_error', 'Unknown field: ' || v_unknown || '.');
    END IF;
END $$;

-- Trimmed text, or NULL when absent or empty.
CREATE OR REPLACE FUNCTION app_text(
    p JSONB, p_key TEXT, p_label TEXT, p_max INTEGER, p_required BOOLEAN DEFAULT false
)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, pg_temp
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
    IF v_kind <> 'string' THEN
        PERFORM app_fail(422, 'validation_error', p_label || ' must be text.');
    END IF;
    v_text := regexp_replace(p ->> p_key, '^\s+|\s+$', '', 'g');
    IF length(v_text) > p_max THEN
        PERFORM app_fail(
            422, 'validation_error', format('%s can be at most %s characters.', p_label, p_max)
        );
    END IF;
    IF v_text = '' THEN
        IF p_required THEN
            PERFORM app_fail(422, 'validation_error', p_label || ' cannot be empty.');
        END IF;
        RETURN NULL;
    END IF;
    RETURN v_text;
END $$;

-- p_default NULL means the value must be given.
CREATE OR REPLACE FUNCTION app_bool(p JSONB, p_key TEXT, p_label TEXT, p_default BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_kind TEXT := jsonb_typeof(p -> p_key);
BEGIN
    IF v_kind IS NULL OR v_kind = 'null' THEN
        IF p_default IS NULL THEN
            PERFORM app_fail(422, 'validation_error', p_label || ' is required.');
        END IF;
        RETURN p_default;
    END IF;
    IF v_kind <> 'boolean' THEN
        PERFORM app_fail(422, 'validation_error', p_label || ' must be true or false.');
    END IF;
    RETURN (p -> p_key)::boolean;
END $$;

-- ---------------------------------------------------------------- tables

-- One row per push the masjid sent, kept for 30 days. No message text.
CREATE TABLE IF NOT EXISTS push_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    masjid_id UUID NOT NULL REFERENCES masjids (id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    requested_by UUID NOT NULL,
    device_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Expo takes at most 100 messages per request. One row per request, so its
-- answer can be matched back to the devices it was for.
CREATE TABLE IF NOT EXISTS push_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL REFERENCES push_messages (id) ON DELETE CASCADE,
    -- pg_net's number for the request.
    request_id BIGINT NOT NULL,
    -- Device rows in the order their messages were sent.
    device_ids UUID[] NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    checked_at TIMESTAMPTZ,
    outcome VARCHAR(32)
);

CREATE INDEX IF NOT EXISTS ix_push_batches_unchecked ON push_batches (created_at)
    WHERE checked_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_notification_devices_created_at
    ON notification_devices (created_at);

ALTER TABLE push_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_batches ENABLE ROW LEVEL SECURITY;
-- No policies and no privileges: not reachable through the Data API.
REVOKE ALL ON push_messages, push_batches FROM anon, authenticated;

-- ---------------------------------------------------------------- device sign-up

-- A row holds a random installation id and a push token. It holds no name,
-- account, location or prayer activity.
--
-- Limits on new rows protect the free database from being filled by someone
-- calling this in a loop. An installation that is already known is never
-- refused, so a phone can always switch its own pushes off.
CREATE OR REPLACE FUNCTION register_device(p_installation_id UUID, p_registration JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    c_new_per_hour CONSTANT INTEGER := 2000;
    c_total CONSTANT INTEGER := 50000;
    v_masjid UUID := public_masjid_id();
    v_now TIMESTAMPTZ := now();
    v_token TEXT;
    v_version TEXT;
    v_permission TEXT;
    v_enabled BOOLEAN;
BEGIN
    IF v_masjid IS NULL THEN
        PERFORM app_fail(503, 'masjid_not_configured', 'The masjid has not been set up yet.');
    END IF;
    IF p_installation_id IS NULL THEN
        PERFORM app_fail(422, 'validation_error', 'The installation id is required.');
    END IF;
    PERFORM app_check_keys(
        p_registration,
        ARRAY['push_token', 'app_version', 'notification_permission_status', 'push_enabled'],
        'The registration'
    );

    v_token := app_text(p_registration, 'push_token', 'The push token', 255);
    IF v_token IS NOT NULL AND v_token !~ '^Expo(nent)?PushToken\[[^][[:space:]]{1,200}\]$' THEN
        PERFORM app_fail(422, 'validation_error', 'The push token is not valid.');
    END IF;
    v_version := app_text(p_registration, 'app_version', 'The app version', 32);
    v_permission := app_text(
        p_registration, 'notification_permission_status', 'The permission status', 32, true
    );
    IF v_permission NOT IN ('granted', 'provisional', 'denied', 'undetermined') THEN
        PERFORM app_fail(422, 'validation_error', 'The permission status is not valid.');
    END IF;

    -- Push is on only when the worshipper has not muted alerts, iOS permission
    -- is granted, and there is a token to send to.
    v_enabled := app_bool(p_registration, 'push_enabled', 'push_enabled', NULL)
        AND v_token IS NOT NULL
        AND v_permission IN ('granted', 'provisional');

    -- Old rows are cleared whenever a device checks in (and hourly by push_sweep).
    DELETE FROM notification_devices
    WHERE (NOT push_enabled AND updated_at < v_now - INTERVAL '30 days')
       OR last_seen_at < v_now - INTERVAL '365 days';

    IF NOT EXISTS (
        SELECT 1 FROM notification_devices WHERE user_installation_id = p_installation_id
    ) AND (
        (SELECT count(*) FROM notification_devices
          WHERE created_at > v_now - INTERVAL '1 hour') >= c_new_per_hour
        OR (SELECT count(*) FROM notification_devices) >= c_total
    ) THEN
        PERFORM app_fail(429, 'rate_limited', 'Too many requests. Please wait and try again.');
    END IF;

    IF v_token IS NOT NULL THEN
        -- A token belongs to one installation. After a reinstall the same token
        -- can arrive under a new installation id, so release it from the old row.
        UPDATE notification_devices
        SET push_token = NULL, push_enabled = false, updated_at = v_now
        WHERE push_token = v_token AND user_installation_id <> p_installation_id;
    END IF;

    INSERT INTO notification_devices (
        id, masjid_id, user_installation_id, push_token, platform, app_version,
        notification_permission_status, push_enabled, last_seen_at, created_at, updated_at
    )
    VALUES (
        gen_random_uuid(), v_masjid, p_installation_id, v_token, 'ios', v_version,
        v_permission, v_enabled, v_now, v_now, v_now
    )
    ON CONFLICT (user_installation_id) DO UPDATE SET
        masjid_id = EXCLUDED.masjid_id,
        push_token = EXCLUDED.push_token,
        app_version = EXCLUDED.app_version,
        notification_permission_status = EXCLUDED.notification_permission_status,
        push_enabled = EXCLUDED.push_enabled,
        last_seen_at = EXCLUDED.last_seen_at,
        updated_at = EXCLUDED.updated_at;

    RETURN jsonb_build_object('installation_id', p_installation_id, 'push_enabled', v_enabled);
END $$;

-- ---------------------------------------------------------------- sending

-- Reads Expo's answers to earlier pushes and does the housekeeping. Returns
-- how many tokens were switched off. Runs hourly and before every new push.
CREATE OR REPLACE FUNCTION push_sweep()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_batch RECORD;
    v_answer RECORD;
    v_dead UUID[];
    v_outcome TEXT;
    v_changed INTEGER;
    v_total INTEGER := 0;
BEGIN
    IF to_regclass('net._http_response') IS NOT NULL THEN
        FOR v_batch IN
            SELECT id, request_id, device_ids, created_at
            FROM push_batches
            WHERE checked_at IS NULL
            ORDER BY created_at
        LOOP
            SELECT r.status_code, r.content, r.timed_out INTO v_answer
            FROM net._http_response r
            WHERE r.id = v_batch.request_id;

            IF NOT FOUND THEN
                -- pg_net keeps answers for six hours. After that there is nothing to read.
                IF v_batch.created_at < now() - INTERVAL '5 hours' THEN
                    UPDATE push_batches SET checked_at = now(), outcome = 'no_answer'
                    WHERE id = v_batch.id;
                END IF;
                CONTINUE;
            END IF;

            v_dead := NULL;
            IF v_answer.status_code = 200 THEN
                v_outcome := 'sent';
                BEGIN
                    -- Expo answers with one ticket per message, in the order sent.
                    SELECT array_agg(v_batch.device_ids[t.position]) INTO v_dead
                    FROM jsonb_array_elements(v_answer.content::jsonb -> 'data')
                        WITH ORDINALITY AS t(ticket, position)
                    WHERE t.ticket ->> 'status' = 'error'
                      AND t.ticket #>> '{details,error}' = 'DeviceNotRegistered';
                EXCEPTION WHEN OTHERS THEN
                    v_outcome := 'unreadable';
                END;
            ELSIF coalesce(v_answer.timed_out, false) THEN
                v_outcome := 'timed_out';
            ELSE
                v_outcome := 'http_' || coalesce(v_answer.status_code::text, 'error');
            END IF;

            IF v_dead IS NOT NULL THEN
                -- A device that checked in after the push may have a new token: leave it.
                UPDATE notification_devices
                SET push_token = NULL, push_enabled = false, updated_at = now()
                WHERE id = ANY (v_dead) AND updated_at <= v_batch.created_at;
                GET DIAGNOSTICS v_changed = ROW_COUNT;
                v_total := v_total + v_changed;
            END IF;

            UPDATE push_batches SET checked_at = now(), outcome = v_outcome
            WHERE id = v_batch.id;
        END LOOP;
    END IF;

    DELETE FROM push_messages WHERE created_at < now() - INTERVAL '30 days';

    -- Retention: 30 days after push was switched off, 365 days after the app last checked in.
    DELETE FROM notification_devices
    WHERE (NOT push_enabled AND updated_at < now() - INTERVAL '30 days')
       OR last_seen_at < now() - INTERVAL '365 days';

    IF to_regclass('cron.job_run_details') IS NOT NULL THEN
        BEGIN
            DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '7 days';
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;
    END IF;

    RETURN v_total;
END $$;

-- Queues one message for every device of the masjid that allows push. Returns
-- how many devices it was queued for. Muted devices have push_enabled false
-- and are skipped.
--
-- Delivery is best effort: Apple does not guarantee that a push arrives. A
-- failure here never turns a successful publish into an error.
CREATE OR REPLACE FUNCTION push_send(
    p_masjid_id UUID, p_requested_by UUID, p_title TEXT, p_body TEXT, p_data JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_message UUID := gen_random_uuid();
    v_headers JSONB := jsonb_build_object(
        'Content-Type', 'application/json', 'Accept', 'application/json'
    );
    v_access_token TEXT;
    v_batch RECORD;
    v_request BIGINT;
    v_total INTEGER := 0;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'net' AND p.proname = 'http_post'
    ) THEN
        RETURN 0;
    END IF;

    PERFORM push_sweep();

    -- Only needed if "enhanced push security" is switched on in the Expo account.
    IF to_regclass('vault.decrypted_secrets') IS NOT NULL THEN
        SELECT s.decrypted_secret INTO v_access_token
        FROM vault.decrypted_secrets s
        WHERE s.name = 'alfalaah_expo_access_token';
        IF coalesce(v_access_token, '') <> '' THEN
            v_headers := v_headers || jsonb_build_object('Authorization', 'Bearer ' || v_access_token);
        END IF;
    END IF;

    FOR v_batch IN
        SELECT
            array_agg(d.id ORDER BY d.position) AS device_ids,
            jsonb_agg(
                jsonb_build_object(
                    'to', d.push_token,
                    'title', p_title,
                    'body', p_body,
                    'data', coalesce(p_data, '{}'::jsonb),
                    'sound', 'default'
                )
                ORDER BY d.position
            ) AS messages
        FROM (
            SELECT id, push_token, row_number() OVER (ORDER BY id) AS position
            FROM notification_devices
            WHERE masjid_id = p_masjid_id AND push_enabled AND push_token IS NOT NULL
        ) AS d
        GROUP BY (d.position - 1) / 100
        ORDER BY min(d.position)
    LOOP
        IF v_total = 0 THEN
            INSERT INTO push_messages (id, masjid_id, title, requested_by)
            VALUES (v_message, p_masjid_id, left(p_title, 200), p_requested_by);
        END IF;
        v_request := net.http_post(
            url := 'https://exp.host/--/api/v2/push/send',
            body := v_batch.messages,
            headers := v_headers,
            timeout_milliseconds := 15000
        );
        INSERT INTO push_batches (message_id, request_id, device_ids)
        VALUES (v_message, v_request, v_batch.device_ids);
        v_total := v_total + cardinality(v_batch.device_ids);
    END LOOP;

    UPDATE push_messages SET device_count = v_total WHERE id = v_message;
    RETURN v_total;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Al-Falaah push could not be queued: %', SQLERRM;
    RETURN 0;
END $$;

-- ---------------------------------------------------------------- hourly sweep

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.schedule('alfalaah-push-sweep', '7 * * * *', 'SELECT public.push_sweep()');
    END IF;
END $$;

-- ---------------------------------------------------------------- who may call what

-- Supabase lets anon and authenticated run new functions by default. Take
-- that away from everything in this file, then give back the one function
-- the app calls.
DO $$
DECLARE
    v_function RECORD;
BEGIN
    FOR v_function IN
        SELECT p.oid::regprocedure AS signature, p.proname AS name
        FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace
          AND (p.proname LIKE 'app\_%' OR p.proname LIKE 'push\_%' OR p.proname = 'register_device')
    LOOP
        EXECUTE format(
            'REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_function.signature
        );
        IF v_function.name = 'register_device' THEN
            EXECUTE format(
                'GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', v_function.signature
            );
        END IF;
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
