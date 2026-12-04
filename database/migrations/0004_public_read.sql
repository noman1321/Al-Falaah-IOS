-- Al-Falaah: public read path without a separate server.
--
-- The worshipper app reads published content straight from Supabase's Data API
-- with the publishable key. This file adds what that needs:
--
--   * content_versions: one counter per masjid, raised by triggers whenever
--     something worshippers can see is changed. The app compares it with the
--     copy it has saved and downloads the content again only when it differs.
--   * public_content_version(), public_days() and public_snapshot(): read-only
--     functions that return everything a screen needs in one request.
--
-- The functions run with the caller's own rights (SECURITY INVOKER). They read
-- only columns that 0002 already lets "anon" read, and Row Level Security still
-- applies, so they give no access that was not there before. Nothing here lets
-- anyone write.
--
-- v1 serves one masjid. If more than one masjid is active the functions return
-- nothing rather than guess which timetable to show.
--
-- Every statement is safe to run again.

-- ---------------------------------------------------------------- content version

CREATE TABLE IF NOT EXISTS content_versions (
    masjid_id UUID NOT NULL,
    version BIGINT DEFAULT 1 NOT NULL,
    changed_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_content_versions PRIMARY KEY (masjid_id),
    CONSTRAINT fk_content_versions_masjid_id_masjids FOREIGN KEY (masjid_id)
        REFERENCES masjids (id) ON DELETE CASCADE
);

ALTER TABLE content_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON content_versions FROM anon, authenticated;
GRANT SELECT (masjid_id, version, changed_at) ON content_versions TO anon, authenticated;

DROP POLICY IF EXISTS content_versions_public_read ON content_versions;
CREATE POLICY content_versions_public_read ON content_versions
    FOR SELECT TO anon, authenticated
    USING (EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active));

INSERT INTO content_versions (masjid_id)
SELECT id FROM masjids
ON CONFLICT (masjid_id) DO NOTHING;

-- Raises the masjid's counter. The first trigger argument names the column
-- that holds the masjid id ("id" on masjids, "masjid_id" everywhere else).
-- SECURITY DEFINER so the counter is raised whichever database role made the
-- change; the function takes no input from the caller.
CREATE OR REPLACE FUNCTION bump_content_version() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    old_row JSONB;
    new_row JSONB;
    target UUID;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        old_row := to_jsonb(OLD);
    END IF;
    IF TG_OP <> 'DELETE' THEN
        new_row := to_jsonb(NEW);
    END IF;

    -- A draft that was not published before and is not published now changes
    -- nothing a worshipper can see.
    IF coalesce(new_row, old_row) ? 'status'
        AND coalesce(old_row ->> 'status', '') <> 'published'
        AND coalesce(new_row ->> 'status', '') <> 'published'
    THEN
        RETURN NULL;
    END IF;
    IF coalesce(new_row, old_row) ? 'is_published'
        AND coalesce(old_row ->> 'is_published', 'false') <> 'true'
        AND coalesce(new_row ->> 'is_published', 'false') <> 'true'
    THEN
        RETURN NULL;
    END IF;

    target := (coalesce(new_row, old_row) ->> TG_ARGV[0])::UUID;
    INSERT INTO content_versions AS v (masjid_id, version, changed_at)
    VALUES (target, 1, now())
    ON CONFLICT (masjid_id) DO UPDATE SET version = v.version + 1, changed_at = now();
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION bump_content_version() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_content_version ON masjids;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE ON masjids
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('id');

DROP TRIGGER IF EXISTS trg_content_version ON prayer_timings;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON prayer_timings
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON juma_timings;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON juma_timings
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON prayer_periods;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON prayer_periods
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON ramadan_schedule;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON ramadan_schedule
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON ramadan_settings;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON ramadan_settings
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON announcements;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON announcements
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON islamic_events;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON islamic_events
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON hijri_settings;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON hijri_settings
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON hijri_date_overrides;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON hijri_date_overrides
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

DROP TRIGGER IF EXISTS trg_content_version ON app_settings;
CREATE TRIGGER trg_content_version AFTER INSERT OR UPDATE OR DELETE ON app_settings
    FOR EACH ROW EXECUTE FUNCTION bump_content_version('masjid_id');

-- ---------------------------------------------------------------- read functions

-- The one active masjid, or NULL when there is none or more than one.
CREATE OR REPLACE FUNCTION public_masjid_id() RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT CASE WHEN count(*) = 1 THEN (array_agg(m.id))[1] END
    FROM masjids m
    WHERE m.is_active
$$;

-- A short text that is different whenever what worshippers can see is
-- different: the change counter, plus a fingerprint of the announcements that
-- are live right now (they appear and expire by the clock, without an edit).
CREATE OR REPLACE FUNCTION public_content_version() RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT
        coalesce(
            (SELECT v.version FROM content_versions v WHERE v.masjid_id = public_masjid_id()),
            0
        )::TEXT
        || '-'
        || left(
            md5(
                coalesce(
                    (
                        SELECT string_agg(a.id::TEXT, ',' ORDER BY a.id)
                        FROM announcements a
                        WHERE a.masjid_id = public_masjid_id()
                            AND a.is_published
                            AND a.archived_at IS NULL
                            AND (a.publish_at IS NULL OR a.publish_at <= now())
                            AND (a.expires_at IS NULL OR a.expires_at > now())
                    ),
                    ''
                )
            ),
            8
        )
$$;

-- Published rows for a range of dates: Hijri settings, events, and (unless
-- p_with_timings is false) prayer timings, prayer periods and Juma entries.
-- The app builds each day from these rows.
CREATE OR REPLACE FUNCTION public_days(
    p_from DATE,
    p_to DATE,
    p_with_timings BOOLEAN DEFAULT true
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_masjid UUID := public_masjid_id();
    v_juma_from DATE;
    v_prayers JSONB := '[]'::JSONB;
    v_periods JSONB := '[]'::JSONB;
    v_juma JSONB := '[]'::JSONB;
BEGIN
    IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from >= 62 THEN
        RAISE EXCEPTION 'Give a date range that runs forwards and covers at most 62 days.'
            USING ERRCODE = '22023';
    END IF;

    IF coalesce(p_with_timings, true) THEN
        SELECT coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'prayer_date', p.prayer_date,
                    'prayer_name', p.prayer_name,
                    'azaan_time', p.azaan_time,
                    'jamaat_time', p.jamaat_time,
                    'qaza_time', p.qaza_time
                )
                ORDER BY p.prayer_date, p.prayer_name
            ),
            '[]'::JSONB
        )
        INTO v_prayers
        FROM prayer_timings p
        WHERE p.masjid_id = v_masjid
            AND p.status = 'published'
            AND p.prayer_date BETWEEN p_from AND p_to;

        SELECT coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'period_date', p.period_date,
                    'period_name', p.period_name,
                    'start_time', p.start_time,
                    'end_time', p.end_time,
                    'description', p.description
                )
                ORDER BY p.period_date, p.period_name
            ),
            '[]'::JSONB
        )
        INTO v_periods
        FROM prayer_periods p
        WHERE p.masjid_id = v_masjid
            AND p.status = 'published'
            AND p.period_date BETWEEN p_from AND p_to;

        -- A Juma entry applies from its effective date until a newer published
        -- entry takes effect, so the entry in force when the range starts is
        -- needed as well as the ones that start inside the range.
        SELECT max(j.effective_date)
        INTO v_juma_from
        FROM juma_timings j
        WHERE j.masjid_id = v_masjid
            AND j.status = 'published'
            AND j.effective_date <= p_from;

        SELECT coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'effective_date', j.effective_date,
                    'slot_number', j.slot_number,
                    'azaan_time', j.azaan_time,
                    'jamaat_time', j.jamaat_time
                )
                ORDER BY j.effective_date, j.slot_number
            ),
            '[]'::JSONB
        )
        INTO v_juma
        FROM juma_timings j
        WHERE j.masjid_id = v_masjid
            AND j.status = 'published'
            AND j.effective_date <= p_to
            AND j.effective_date >= coalesce(v_juma_from, p_from);
    END IF;

    RETURN jsonb_build_object(
        'from', p_from,
        'to', p_to,
        'prayers', v_prayers,
        'periods', v_periods,
        'juma', v_juma,
        'hijri', jsonb_build_object(
            'adjustment_days', coalesce(
                (SELECT h.adjustment_days FROM hijri_settings h WHERE h.masjid_id = v_masjid),
                0
            ),
            'overrides', coalesce(
                (
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'gregorian_date', o.gregorian_date,
                            'hijri_year', o.hijri_year,
                            'hijri_month', o.hijri_month,
                            'hijri_day', o.hijri_day
                        )
                        ORDER BY o.gregorian_date
                    )
                    FROM hijri_date_overrides o
                    WHERE o.masjid_id = v_masjid
                        AND o.gregorian_date BETWEEN p_from AND p_to
                ),
                '[]'::JSONB
            )
        ),
        -- Events with a Hijri date repeat every Hijri year, so all of them are
        -- sent and the app works out which fall inside the range.
        'events', coalesce(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', e.id,
                        'title', e.title,
                        'category', e.category,
                        'description', e.description,
                        'recommended_acts', e.recommended_acts,
                        'gregorian_date', e.gregorian_date,
                        'hijri_month', e.hijri_month,
                        'hijri_day', e.hijri_day
                    )
                    ORDER BY e.title, e.id
                )
                FROM islamic_events e
                WHERE e.masjid_id = v_masjid
                    AND e.is_published
                    AND e.archived_at IS NULL
                    AND (e.gregorian_date BETWEEN p_from AND p_to OR e.hijri_month IS NOT NULL)
            ),
            '[]'::JSONB
        )
    );
END;
$$;

-- Everything the app keeps on the phone, in one request: the rows from
-- public_days plus the masjid profile, app settings, Ramadan timetable, live
-- announcements and the content version. "masjid" is null when no masjid has
-- been set up.
CREATE OR REPLACE FUNCTION public_snapshot(p_from DATE, p_to DATE) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_masjid UUID := public_masjid_id();
    v_ramadan_enabled BOOLEAN;
    v_ramadan_year INTEGER;
BEGIN
    SELECT r.is_enabled, r.ramadan_year
    INTO v_ramadan_enabled, v_ramadan_year
    FROM ramadan_settings r
    WHERE r.masjid_id = v_masjid;

    RETURN public_days(p_from, p_to, true) || jsonb_build_object(
        'masjid', (
            SELECT jsonb_build_object(
                'id', m.id,
                'name', m.name,
                'timezone', m.timezone,
                'address', m.address,
                'latitude', m.latitude,
                'longitude', m.longitude,
                'history_text', m.history_text,
                'phone', m.phone,
                'email', m.email,
                'website_url', m.website_url,
                'youtube_url', m.youtube_url,
                'instagram_url', m.instagram_url,
                'updated_at', m.updated_at
            )
            FROM masjids m
            WHERE m.id = v_masjid AND m.is_active
        ),
        'app_settings', (
            SELECT jsonb_build_object(
                'minimum_supported_app_version', s.minimum_supported_app_version,
                'latest_app_version', s.latest_app_version,
                'update_banner', jsonb_build_object(
                    'enabled', s.is_update_banner_enabled,
                    'title', s.update_banner_title,
                    'body', s.update_banner_body,
                    'url', s.update_banner_url
                ),
                'developer_contact', s.developer_contact
            )
            FROM app_settings s
            WHERE s.masjid_id = v_masjid
        ),
        'ramadan', jsonb_build_object(
            'is_enabled', coalesce(v_ramadan_enabled, false),
            'ramadan_year', v_ramadan_year,
            -- Earlier years stay in the table; only the current or coming
            -- Ramadan is sent.
            'days', CASE
                WHEN coalesce(v_ramadan_enabled, false) THEN coalesce(
                    (
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'ramadan_day', d.ramadan_day,
                                'gregorian_date', d.gregorian_date,
                                'sehri_end_time', d.sehri_end_time,
                                'iftar_time', d.iftar_time
                            )
                            ORDER BY d.gregorian_date
                        )
                        FROM ramadan_schedule d
                        WHERE d.masjid_id = v_masjid
                            AND d.status = 'published'
                            AND d.gregorian_date >= p_from - 60
                    ),
                    '[]'::JSONB
                )
                ELSE '[]'::JSONB
            END
        ),
        'announcements', coalesce(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', a.id,
                        'title', a.title,
                        'body', a.body,
                        'category', a.category,
                        'published_at', a.shown_from,
                        'expires_at', a.expires_at
                    )
                    ORDER BY a.shown_from DESC, a.id
                )
                FROM (
                    SELECT
                        n.id,
                        n.title,
                        n.body,
                        n.category,
                        n.expires_at,
                        coalesce(n.publish_at, n.created_at) AS shown_from
                    FROM announcements n
                    WHERE n.masjid_id = v_masjid
                        AND n.is_published
                        AND n.archived_at IS NULL
                        AND (n.publish_at IS NULL OR n.publish_at <= now())
                        AND (n.expires_at IS NULL OR n.expires_at > now())
                    ORDER BY coalesce(n.publish_at, n.created_at) DESC, n.id
                    LIMIT 30
                ) a
            ),
            '[]'::JSONB
        ),
        'content_version', public_content_version(),
        'server_time', now()
    );
END;
$$;

REVOKE ALL ON FUNCTION public_masjid_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public_content_version() FROM PUBLIC;
REVOKE ALL ON FUNCTION public_days(DATE, DATE, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public_snapshot(DATE, DATE) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public_masjid_id() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public_content_version() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public_days(DATE, DATE, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public_snapshot(DATE, DATE) TO anon, authenticated;

-- Ask Supabase's Data API to pick up the new functions straight away.
NOTIFY pgrst, 'reload schema';
