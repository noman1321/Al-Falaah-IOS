-- Al-Falaah Row Level Security.
--
-- How the product uses the database:
--   * The iPhone app talks only to the FastAPI backend. It uses Supabase for
--     admin sign-in and nothing else.
--   * The backend connects with a server-side database role and is the only
--     writer. It checks the admin's role and writes the audit log.
--
-- Supabase also exposes the "public" schema through its own Data API to the
-- "anon" role (anyone holding the public key) and the "authenticated" role
-- (anyone signed in). This file makes that path safe:
--   * Nobody can insert, update or delete through it. There are no write
--     policies and no write privileges, so the audit log cannot be bypassed and
--     an admin cannot raise their own role.
--   * Reads are limited to published content of an active masjid, and to
--     columns that carry no administrator identity.
--   * Device push tokens and the audit log are not readable at all.
--   * A signed-in user can read only their own admin profile row.
--
-- Requires the Supabase roles "anon" and "authenticated" and the function
-- auth.uid(), which every Supabase project provides.

-- ---------------------------------------------------------------- lock down

ALTER TABLE masjids ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE prayer_timings ENABLE ROW LEVEL SECURITY;
ALTER TABLE juma_timings ENABLE ROW LEVEL SECURITY;
ALTER TABLE prayer_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE islamic_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE hijri_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE hijri_date_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE ramadan_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ramadan_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE change_audit_logs ENABLE ROW LEVEL SECURITY;

-- Supabase grants broad default privileges on new tables. Remove them, then
-- grant back only what is listed below.
REVOKE ALL ON
    masjids,
    admin_profiles,
    prayer_timings,
    juma_timings,
    prayer_periods,
    announcements,
    islamic_events,
    hijri_settings,
    hijri_date_overrides,
    ramadan_settings,
    ramadan_schedule,
    app_settings,
    notification_devices,
    change_audit_logs
FROM anon, authenticated;

-- ---------------------------------------------------------------- masjid

GRANT SELECT (
    id, name, slug, timezone, address, latitude, longitude, history_text, phone, email,
    website_url, youtube_url, instagram_url, logo_storage_path, is_active, updated_at
) ON masjids TO anon, authenticated;

CREATE POLICY masjids_public_read ON masjids
    FOR SELECT TO anon, authenticated
    USING (is_active);

-- ---------------------------------------------------------------- timetable

GRANT SELECT (
    id, masjid_id, prayer_date, prayer_name, azaan_time, jamaat_time, qaza_time, status,
    published_at, updated_at
) ON prayer_timings TO anon, authenticated;

CREATE POLICY prayer_timings_published_read ON prayer_timings
    FOR SELECT TO anon, authenticated
    USING (
        status = 'published'
        AND EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active)
    );

GRANT SELECT (
    id, masjid_id, effective_date, slot_number, azaan_time, jamaat_time, status, published_at,
    updated_at
) ON juma_timings TO anon, authenticated;

CREATE POLICY juma_timings_published_read ON juma_timings
    FOR SELECT TO anon, authenticated
    USING (
        status = 'published'
        AND EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active)
    );

GRANT SELECT (
    id, masjid_id, period_date, period_name, start_time, end_time, description, status,
    published_at, updated_at
) ON prayer_periods TO anon, authenticated;

CREATE POLICY prayer_periods_published_read ON prayer_periods
    FOR SELECT TO anon, authenticated
    USING (
        status = 'published'
        AND EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active)
    );

GRANT SELECT (
    id, masjid_id, ramadan_day, gregorian_date, sehri_end_time, iftar_time, status, published_at,
    updated_at
) ON ramadan_schedule TO anon, authenticated;

CREATE POLICY ramadan_schedule_published_read ON ramadan_schedule
    FOR SELECT TO anon, authenticated
    USING (
        status = 'published'
        AND EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active)
    );

-- ---------------------------------------------------------------- announcements and events

GRANT SELECT (
    id, masjid_id, title, body, category, publish_at, expires_at, is_published, archived_at,
    created_at, updated_at
) ON announcements TO anon, authenticated;

CREATE POLICY announcements_published_read ON announcements
    FOR SELECT TO anon, authenticated
    USING (
        is_published
        AND archived_at IS NULL
        AND (publish_at IS NULL OR publish_at <= now())
        AND (expires_at IS NULL OR expires_at > now())
        AND EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active)
    );

GRANT SELECT (
    id, masjid_id, title, category, description, recommended_acts, hijri_month, hijri_day,
    gregorian_date, is_published, archived_at, updated_at
) ON islamic_events TO anon, authenticated;

CREATE POLICY islamic_events_published_read ON islamic_events
    FOR SELECT TO anon, authenticated
    USING (
        is_published
        AND archived_at IS NULL
        AND EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active)
    );

-- ---------------------------------------------------------------- public settings

GRANT SELECT (masjid_id, adjustment_days, updated_at) ON hijri_settings TO anon, authenticated;

CREATE POLICY hijri_settings_public_read ON hijri_settings
    FOR SELECT TO anon, authenticated
    USING (EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active));

GRANT SELECT (
    id, masjid_id, gregorian_date, hijri_year, hijri_month, hijri_day, updated_at
) ON hijri_date_overrides TO anon, authenticated;

CREATE POLICY hijri_date_overrides_public_read ON hijri_date_overrides
    FOR SELECT TO anon, authenticated
    USING (EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active));

GRANT SELECT (masjid_id, is_enabled, ramadan_year, updated_at) ON ramadan_settings
    TO anon, authenticated;

CREATE POLICY ramadan_settings_public_read ON ramadan_settings
    FOR SELECT TO anon, authenticated
    USING (EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active));

GRANT SELECT (
    masjid_id, minimum_supported_app_version, latest_app_version, update_banner_title,
    update_banner_body, update_banner_url, is_update_banner_enabled, developer_contact, updated_at
) ON app_settings TO anon, authenticated;

CREATE POLICY app_settings_public_read ON app_settings
    FOR SELECT TO anon, authenticated
    USING (EXISTS (SELECT 1 FROM masjids m WHERE m.id = masjid_id AND m.is_active));

-- ---------------------------------------------------------------- admin profiles

-- A signed-in user may read their own row, and nothing else. There is no write
-- privilege, so a user cannot create a profile or change their own role.
GRANT SELECT ON admin_profiles TO authenticated;

CREATE POLICY admin_profiles_read_own ON admin_profiles
    FOR SELECT TO authenticated
    USING (auth_user_id = auth.uid());

-- ---------------------------------------------------------------- private tables

-- notification_devices and change_audit_logs: Row Level Security is enabled,
-- there are no policies and no privileges. Only the backend can reach them.
