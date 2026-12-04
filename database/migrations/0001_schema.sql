-- Al-Falaah schema.
-- GENERATED from backend/app/db/tables.py by backend/scripts/generate_schema_sql.py.
-- Do not edit by hand: change tables.py and regenerate. A backend test fails if
-- this file and tables.py disagree.
--
-- Draft and published values are separate rows distinguished by "status".
-- Row Level Security is added by 0002_row_level_security.sql.

CREATE TABLE masjids (
    id UUID NOT NULL,
    name VARCHAR(200) NOT NULL,
    slug VARCHAR(100) NOT NULL,
    timezone VARCHAR(64) DEFAULT 'Asia/Kolkata' NOT NULL,
    address TEXT,
    latitude FLOAT,
    longitude FLOAT,
    history_text TEXT,
    phone VARCHAR(50),
    email VARCHAR(254),
    website_url VARCHAR(500),
    youtube_url VARCHAR(500),
    instagram_url VARCHAR(500),
    logo_storage_path VARCHAR(500),
    is_active BOOLEAN DEFAULT 'true' NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_masjids PRIMARY KEY (id),
    CONSTRAINT uq_masjids_slug UNIQUE (slug)
);

CREATE TABLE admin_profiles (
    id UUID NOT NULL,
    auth_user_id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    email VARCHAR(254) NOT NULL,
    role VARCHAR(16) NOT NULL,
    is_active BOOLEAN DEFAULT 'true' NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_admin_profiles PRIMARY KEY (id),
    CONSTRAINT ck_admin_profiles_role CHECK (role IN ('owner', 'admin', 'editor')),
    CONSTRAINT uq_admin_profiles_auth_user_id UNIQUE (auth_user_id),
    CONSTRAINT fk_admin_profiles_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE TABLE announcements (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    title VARCHAR(200) NOT NULL,
    body TEXT NOT NULL,
    category VARCHAR(50),
    publish_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE,
    is_published BOOLEAN DEFAULT 'false' NOT NULL,
    send_push BOOLEAN DEFAULT 'false' NOT NULL,
    push_sent_at TIMESTAMP WITH TIME ZONE,
    archived_at TIMESTAMP WITH TIME ZONE,
    created_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_announcements PRIMARY KEY (id),
    CONSTRAINT fk_announcements_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE INDEX ix_announcements_lookup ON announcements (masjid_id, is_published, publish_at);

CREATE TABLE app_settings (
    masjid_id UUID NOT NULL,
    minimum_supported_app_version VARCHAR(32),
    latest_app_version VARCHAR(32),
    update_banner_title VARCHAR(200),
    update_banner_body TEXT,
    update_banner_url VARCHAR(500),
    is_update_banner_enabled BOOLEAN DEFAULT 'false' NOT NULL,
    developer_contact VARCHAR(254),
    updated_by UUID NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_app_settings PRIMARY KEY (masjid_id),
    CONSTRAINT fk_app_settings_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE TABLE change_audit_logs (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    actor_auth_user_id UUID NOT NULL,
    actor_role VARCHAR(16) NOT NULL,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(128) NOT NULL,
    action VARCHAR(16) NOT NULL,
    before_data JSONB,
    after_data JSONB,
    request_id VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_change_audit_logs PRIMARY KEY (id),
    CONSTRAINT ck_change_audit_logs_action CHECK (action IN ('create', 'update', 'publish', 'unpublish', 'delete')),
    CONSTRAINT fk_change_audit_logs_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE INDEX ix_change_audit_logs_recent ON change_audit_logs (masjid_id, created_at);

CREATE TABLE hijri_date_overrides (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    gregorian_date DATE NOT NULL,
    hijri_year INTEGER NOT NULL,
    hijri_month SMALLINT NOT NULL,
    hijri_day SMALLINT NOT NULL,
    reason TEXT,
    updated_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_hijri_date_overrides PRIMARY KEY (id),
    CONSTRAINT uq_hijri_date_overrides_masjid_id_gregorian_date UNIQUE (masjid_id, gregorian_date),
    CONSTRAINT ck_hijri_date_overrides_hijri_month CHECK (hijri_month BETWEEN 1 AND 12),
    CONSTRAINT ck_hijri_date_overrides_hijri_day CHECK (hijri_day BETWEEN 1 AND 30),
    CONSTRAINT fk_hijri_date_overrides_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE TABLE hijri_settings (
    masjid_id UUID NOT NULL,
    adjustment_days INTEGER DEFAULT '0' NOT NULL,
    updated_by UUID NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_hijri_settings PRIMARY KEY (masjid_id),
    CONSTRAINT ck_hijri_settings_adjustment_days CHECK (adjustment_days BETWEEN -2 AND 2),
    CONSTRAINT fk_hijri_settings_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE TABLE islamic_events (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    title VARCHAR(200) NOT NULL,
    category VARCHAR(16) DEFAULT 'islamic' NOT NULL,
    description TEXT,
    recommended_acts TEXT,
    hijri_month SMALLINT,
    hijri_day SMALLINT,
    gregorian_date DATE,
    is_published BOOLEAN DEFAULT 'false' NOT NULL,
    archived_at TIMESTAMP WITH TIME ZONE,
    created_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_islamic_events PRIMARY KEY (id),
    CONSTRAINT ck_islamic_events_date_kind CHECK ((gregorian_date IS NOT NULL AND hijri_month IS NULL AND hijri_day IS NULL) OR (gregorian_date IS NULL AND hijri_month IS NOT NULL AND hijri_day IS NOT NULL AND hijri_month BETWEEN 1 AND 12 AND hijri_day BETWEEN 1 AND 30)),
    CONSTRAINT ck_islamic_events_category CHECK (category IN ('islamic', 'masjid')),
    CONSTRAINT fk_islamic_events_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE INDEX ix_islamic_events_lookup ON islamic_events (masjid_id, is_published);

CREATE TABLE juma_timings (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    effective_date DATE NOT NULL,
    slot_number SMALLINT NOT NULL,
    azaan_time TIME WITHOUT TIME ZONE,
    jamaat_time TIME WITHOUT TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    published_at TIMESTAMP WITH TIME ZONE,
    updated_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_juma_timings PRIMARY KEY (id),
    CONSTRAINT uq_juma_timings_masjid_id_effective_date_slot_number_status UNIQUE (masjid_id, effective_date, slot_number, status),
    CONSTRAINT ck_juma_timings_slot_number CHECK (slot_number IN (1, 2)),
    CONSTRAINT ck_juma_timings_status CHECK (status IN ('draft', 'published')),
    CONSTRAINT fk_juma_timings_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE INDEX ix_juma_timings_lookup ON juma_timings (masjid_id, status, effective_date);

CREATE TABLE notification_devices (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    user_installation_id UUID NOT NULL,
    push_token VARCHAR(255),
    platform VARCHAR(16) DEFAULT 'ios' NOT NULL,
    app_version VARCHAR(32),
    notification_permission_status VARCHAR(32),
    push_enabled BOOLEAN DEFAULT 'false' NOT NULL,
    last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_notification_devices PRIMARY KEY (id),
    CONSTRAINT ck_notification_devices_platform CHECK (platform = 'ios'),
    CONSTRAINT fk_notification_devices_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id),
    CONSTRAINT uq_notification_devices_user_installation_id UNIQUE (user_installation_id),
    CONSTRAINT uq_notification_devices_push_token UNIQUE (push_token)
);

CREATE TABLE prayer_periods (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    period_date DATE NOT NULL,
    period_name VARCHAR(16) NOT NULL,
    start_time TIME WITHOUT TIME ZONE NOT NULL,
    end_time TIME WITHOUT TIME ZONE,
    description TEXT,
    status VARCHAR(16) NOT NULL,
    published_at TIMESTAMP WITH TIME ZONE,
    updated_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_prayer_periods PRIMARY KEY (id),
    CONSTRAINT uq_prayer_periods_masjid_id_period_date_period_name_status UNIQUE (masjid_id, period_date, period_name, status),
    CONSTRAINT ck_prayer_periods_period_name CHECK (period_name IN ('tulu', 'zawaal', 'gurub', 'ishraq', 'tahajjud')),
    CONSTRAINT ck_prayer_periods_status CHECK (status IN ('draft', 'published')),
    CONSTRAINT fk_prayer_periods_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE INDEX ix_prayer_periods_lookup ON prayer_periods (masjid_id, status, period_date);

CREATE TABLE prayer_timings (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    prayer_date DATE NOT NULL,
    prayer_name VARCHAR(16) NOT NULL,
    azaan_time TIME WITHOUT TIME ZONE,
    jamaat_time TIME WITHOUT TIME ZONE,
    qaza_time TIME WITHOUT TIME ZONE,
    status VARCHAR(16) NOT NULL,
    published_at TIMESTAMP WITH TIME ZONE,
    updated_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_prayer_timings PRIMARY KEY (id),
    CONSTRAINT uq_prayer_timings_masjid_id_prayer_date_prayer_name_status UNIQUE (masjid_id, prayer_date, prayer_name, status),
    CONSTRAINT ck_prayer_timings_prayer_name CHECK (prayer_name IN ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')),
    CONSTRAINT ck_prayer_timings_status CHECK (status IN ('draft', 'published')),
    CONSTRAINT fk_prayer_timings_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE INDEX ix_prayer_timings_lookup ON prayer_timings (masjid_id, status, prayer_date);

CREATE TABLE ramadan_schedule (
    id UUID NOT NULL,
    masjid_id UUID NOT NULL,
    ramadan_day SMALLINT NOT NULL,
    gregorian_date DATE NOT NULL,
    sehri_end_time TIME WITHOUT TIME ZONE NOT NULL,
    iftar_time TIME WITHOUT TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    published_at TIMESTAMP WITH TIME ZONE,
    updated_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_ramadan_schedule PRIMARY KEY (id),
    CONSTRAINT uq_ramadan_schedule_masjid_id_gregorian_date_status UNIQUE (masjid_id, gregorian_date, status),
    CONSTRAINT ck_ramadan_schedule_ramadan_day CHECK (ramadan_day BETWEEN 1 AND 30),
    CONSTRAINT ck_ramadan_schedule_status CHECK (status IN ('draft', 'published')),
    CONSTRAINT fk_ramadan_schedule_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);

CREATE TABLE ramadan_settings (
    masjid_id UUID NOT NULL,
    is_enabled BOOLEAN DEFAULT 'false' NOT NULL,
    ramadan_year INTEGER,
    updated_by UUID NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_ramadan_settings PRIMARY KEY (masjid_id),
    CONSTRAINT fk_ramadan_settings_masjid_id_masjids FOREIGN KEY(masjid_id) REFERENCES masjids (id)
);
