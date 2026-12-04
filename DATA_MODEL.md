# Data Model — Initial Logical Schema

This is a logical model, not a final production migration. Cursor must turn it into reviewed SQL migrations, add constraints and indexes, and implement Row Level Security (RLS). Do not invent production timetable data.

## 1. Core Entities

### `masjids`
One row for the configured masjid.
- `id` UUID primary key
- `name`
- `slug`
- `timezone` default `Asia/Kolkata`
- `address`
- `latitude`, `longitude` nullable
- `history_text`
- `phone`, `email`
- `website_url`, `youtube_url`, `instagram_url`
- `logo_storage_path`
- `is_active`
- `created_at`, `updated_at`

### `admin_profiles`
Maps authenticated Supabase users to masjid roles.
- `id` UUID primary key
- `auth_user_id` UUID unique, references Supabase Auth user
- `masjid_id` UUID
- `role` enum: `owner`, `admin`, `editor`
- `is_active`
- `created_at`, `updated_at`

### `prayer_timings`
One row per masjid, date, and prayer.
- `id` UUID
- `masjid_id`
- `prayer_date` DATE
- `prayer_name` enum: `fajr`, `dhuhr`, `asr`, `maghrib`, `isha`
- `azaan_time` TIME nullable
- `jamaat_time` TIME nullable
- `qaza_time` TIME nullable
- `status` enum: `draft`, `published`
- `effective_at` TIMESTAMPTZ nullable
- `updated_by` UUID
- `created_at`, `updated_at`
- Unique constraint: `(masjid_id, prayer_date, prayer_name)`

### `juma_timings`
- `id` UUID
- `masjid_id`
- `effective_date` DATE
- `effective_date` applies to that date and every later Friday until a newer published entry takes effect
- On Fridays these slots replace the Dhuhr Azaan/Jama'at; a Friday Dhuhr row is not required
- `slot_number` SMALLINT constrained to 1 or 2
- `azaan_time` TIME nullable
- `jamaat_time` TIME
- `status`
- `updated_by`
- timestamps
- Unique constraint: `(masjid_id, effective_date, slot_number)`

### `prayer_periods`
Use one consistent table for configured periods.
- `id` UUID
- `masjid_id`
- `period_date` DATE
- `period_name` enum: `tulu`, `zawaal`, `gurub`, `ishraq`, `tahajjud`
- `start_time` TIME
- `end_time` TIME nullable
- `description` nullable
- `status`
- `updated_by`
- timestamps
- Unique constraint: `(masjid_id, period_date, period_name)`

### `announcements`
- `id` UUID
- `masjid_id`
- `title`
- `body`
- `category`
- `publish_at`
- `expires_at` nullable
- `is_published`
- `send_push` boolean
- `created_by`, `updated_by`
- timestamps

### `islamic_events`
- `id` UUID
- `masjid_id` nullable for general event templates, if needed
- `title`
- `category`: `islamic` or `masjid`, default `islamic`
- `description`
- `recommended_acts` nullable
- `hijri_month`, `hijri_day` nullable
- `gregorian_date` nullable
- `is_published`
- timestamps

### `hijri_settings`
- `masjid_id` primary/unique
- `adjustment_days` integer constrained to -2..2
- `updated_by`
- `updated_at`

### `hijri_date_overrides`
- `id` UUID
- `masjid_id`
- `gregorian_date` DATE unique per masjid
- `hijri_date_label` or structured Hijri year/month/day
- `reason` nullable
- `updated_by`
- timestamps

### `ramadan_settings`
- `masjid_id` primary/unique
- `is_enabled`
- `ramadan_year` nullable
- `updated_by`
- `updated_at`

### `ramadan_schedule`
- `id` UUID
- `masjid_id`
- `ramadan_day` SMALLINT constrained to 1..30
- `gregorian_date` DATE
- `sehri_end_time` TIME
- `iftar_time` TIME
- `status`
- `updated_by`
- timestamps
- Unique constraint: `(masjid_id, gregorian_date)`

### `app_settings`
- `masjid_id` primary/unique
- `minimum_supported_app_version` nullable
- `latest_app_version` nullable
- `update_banner_title` nullable
- `update_banner_body` nullable
- `update_banner_url` nullable
- `is_update_banner_enabled`
- `developer_contact`
- `updated_by`
- `updated_at`

### `notification_devices`
- `id` UUID
- `user_installation_id` UUID or generated installation identifier
- `push_token` unique
- `platform` fixed to `ios` for initial product
- `app_version`
- `notification_permission_status`
- `push_enabled` boolean, false when the user's alert mode is Mute
- `last_seen_at`
- `created_at`, `updated_at`

### `change_audit_logs`
- `id` UUID
- `masjid_id`
- `actor_auth_user_id`
- `actor_role` the role at the time of the change
- `entity_type`
- `entity_id`
- `action` enum/string: create, update, publish, unpublish, delete
- `before_data` JSONB nullable
- `after_data` JSONB nullable
- `request_id`
- `created_at`
- Written only by the `admin_*` functions, in the same transaction as the change. There is no function that changes or deletes a row.

### `content_versions`
One row per masjid, kept by database triggers. Never written by the app or by an admin.
- `masjid_id` primary key
- `version` BIGINT, raised whenever a row worshippers can see is added, changed or removed
- `changed_at`

### `push_messages`
One row per push the masjid sent. Kept for 30 days. Not reachable through the Data API. Holds no message body and no push token.
- `id` UUID
- `masjid_id`
- `title`
- `requested_by` the administrator who published
- `device_count`
- `created_at`

### `push_batches`
One row per request to Expo's push service (at most 100 phones each), so that Expo's answer can be matched back to the phones it was for. Deleted with its message. Not reachable through the Data API.
- `id` UUID
- `message_id` references `push_messages`
- `request_id` the `pg_net` request number
- `device_ids` UUID[] references to `notification_devices` rows, in the order sent
- `created_at`, `checked_at`
- `outcome` for example `sent`, `http_500`, `timed_out`, `no_answer`

### `admin_write_log`
One row per admin change, used only for the limit of 120 changes a minute per administrator. Rows older than ten minutes are deleted. Not reachable through the Data API.
- `id`
- `actor_auth_user_id`
- `created_at`

## 2. User Preferences
For an initial single-device/no-account user experience, keep preferences local unless cross-device sync becomes a requirement:
- `dark_mode`: system/light/dark
- `font_scale`
- `alert_mode`: notify_only/auto_play/mute. This single value is the only alert preference; there are no per-reminder flags.

Do not collect a worshipper's identity or location history unless a separately approved feature requires it.

## 3. Data Integrity Rules
- All masjid-owned records reference `masjid_id`.
- All times are local wall-clock values interpreted in the masjid timezone.
- All publication operations write audit metadata.
- Admin writes are authorized inside the database: only the `admin_*` functions can write, and each checks the caller's active role first. No table can be written through the Data API.
- Public reads return only published records. Row Level Security enforces this in the database, and the public read functions add no access beyond it.
- No privileged Supabase key in the iOS bundle.
- Validate date/time ranges and prevent overlapping or duplicate schedule records where applicable.
- Add indexes for `(masjid_id, date)`, publication status, and relevant lookup keys.
