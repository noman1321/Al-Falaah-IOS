# API Contract

The app talks only to the masjid's Supabase project. There is no separately hosted server.

Every call is `POST {SUPABASE_URL}/rest/v1/rpc/{name}` with a JSON object of named arguments and the header `apikey: <publishable key>`. Admin calls add `Authorization: Bearer <the administrator's access token>`.

Timezone: `Asia/Kolkata`  
All timestamps: ISO 8601 with timezone offset or UTC `Z`.  
All date/time timetable fields: ISO date (`YYYY-MM-DD`) and local time interpreted in the masjid timezone. Times are sent as `HH:mm` and returned as `HH:mm:ss`.

Only the functions named in this document can be called through the Data API. Every other function, and every table for writing, is closed to the app. `database/tests/admin_access.test.mjs` checks this list, and `database/tests/app_contract.test.mjs` checks that the app's client and the database agree on every function name, argument name and field name.

## Public reads

No sign-in. Defined in `database/migrations/0004_public_read.sql`. Read-only, run with the caller's rights, and return only published rows of the one active masjid.

### `public_content_version()`
Returns a short text that changes whenever anything worshippers can see changes.

### `public_snapshot(p_from, p_to)`
Returns everything the app keeps on the phone for a date range of at most 62 days: masjid profile, app settings, Ramadan settings and published days, live announcements (newest first, at most 30), the content version, and everything `public_days` returns. `masjid` is null when no masjid is set up.

### `public_days(p_from, p_to, p_with_timings = true)`
Returns published rows for a date range of at most 62 days: prayer timings, prayer periods, the Juma entry in force at the start of the range and any that take effect inside it, the Hijri adjustment and the overrides inside the range, and published events (Gregorian-dated ones inside the range, and every Hijri-dated one). With `p_with_timings = false` the timings, periods and Juma entries are left out (month calendar).

The app applies the Friday rule and the Hijri calendar to these rows. A range that is backwards or too long is refused with HTTP 400.

## Push sign-up

No sign-in. Defined in `database/migrations/0005_devices_and_push.sql`.

### `register_device(p_installation_id, p_registration)`
Registers or updates this installation. `p_registration` has exactly `push_token`, `app_version`, `notification_permission_status` (`granted`, `provisional`, `denied`, `undetermined`) and `push_enabled`. The app calls it when the alert mode or push token changes and about every 30 days while push is on; Mute sets `push_enabled` to false. Push is stored as on only when the permission allows it and a token is present. No worshipper identity is collected, and the stored row cannot be read back through the Data API.

Limits against abuse: at most 2,000 new installations an hour and 50,000 in total. An installation that is already registered is never refused by these limits.

## Admin functions

Defined in `database/migrations/0006_admin.sql`. All of them require a signed-in Supabase Auth user. The first thing each one does is look up that user's active role for this masjid in the database; the role is never taken from the app or from the token.

Admin sign-in uses Supabase Auth email and password from the app with a dedicated admin email address. Public sign-up is disabled. After sign-in the app calls `admin_me`; an account without an active admin role receives a permission-denied error and is signed out.

Capabilities by role:
- editor: `content.edit` (save drafts; create and edit unpublished announcements and events).
- admin: also `content.publish`, `settings.manage`, `audit.read`.
- owner: also `users.manage`.

Every function that publishes takes `p_confirm`, which must be `true`. Publishing something that is already published as it stands changes nothing and sends no push.

### Identity
- `admin_me()` returns the admin's identity, role, masjid and capabilities.

### Prayer timings
- `admin_schedule_day(p_day)` returns the draft, what is published, and warnings for one date.
- `admin_schedule_save(p_day, p_prayers)` creates or updates draft values for the listed prayers.
- `admin_schedule_save_range(p_from, p_to, p_prayers)` applies the same draft values to every date in a range of at most 62 days. Values are stored per date.
- `admin_schedule_publish(p_day, p_confirm, p_notify)` publishes the date after validation.
- `admin_schedule_publish_range(p_from, p_to, p_confirm, p_notify)` publishes every draft in the range. One audit record per date, one push in total.

### Juma
- `admin_juma_list()` returns every entry and the effective date of the one in force.
- `admin_juma_save(p_effective_date, p_slots)` creates or updates up to two slots as drafts. The entry applies from its effective date to every later Friday until a newer published entry takes effect.
- `admin_juma_publish(p_effective_date, p_confirm, p_notify)` publishes the entry.
- `admin_juma_delete(p_effective_date)` removes the entry.

### Prayer periods
- `admin_periods_day(p_day)`, `admin_periods_save(p_day, p_periods)`, `admin_periods_save_range(p_from, p_to, p_periods)`, `admin_periods_publish(p_day, p_confirm)`, `admin_periods_publish_range(p_from, p_to, p_confirm)`, `admin_periods_delete(p_day)` for Tulu, Zawaal, Gurub, Ishraq and Tahajjud.

### Hijri date
- `admin_hijri()` returns the adjustment, today's date at the masjid and the overrides. The app works out today's Islamic date from these.
- `admin_hijri_save_adjustment(p_adjustment_days)` sets the adjustment, from -2 to 2.
- `admin_hijri_save_override(p_gregorian_date, p_override)` and `admin_hijri_delete_override(p_gregorian_date)` set or remove the committee's own Hijri date for one day.

### Events
- `admin_events_list()`, `admin_event_create(p_event)`, `admin_event_update(p_id, p_changes)`, `admin_event_set_published(p_id, p_published, p_confirm)`, `admin_event_delete(p_id)`.

### Announcements
- `admin_announcements_list(p_limit, p_offset)` returns a page of at most 50.
- `admin_announcement_create(p_announcement)`, `admin_announcement_update(p_id, p_changes)`.
- `admin_announcement_publish(p_id, p_confirm, p_send_push)` publishes and optionally sends a push. A push is sent at most once per announcement.
- `admin_announcement_unpublish(p_id)`, `admin_announcement_delete(p_id)`.

### Ramadan
- `admin_ramadan()` returns the settings, the draft and the published timetable.
- `admin_ramadan_save_settings(p_is_enabled, p_ramadan_year)` switches Ramadan mode on or off.
- `admin_ramadan_save_schedule(p_days)` replaces the draft timetable as a whole.
- `admin_ramadan_publish(p_confirm)` publishes it.

### Masjid and app settings
- `admin_masjid_update(p_masjid)` updates the permitted masjid profile fields. The timezone, the slug and the active flag cannot be changed.
- `admin_app_settings_update(p_settings)` updates the public app settings and the update banner.

### Admin accounts (owner only)
- `admin_users_list()`.
- `admin_user_create(p_email, p_password, p_role)` creates a sign-in account and its admin profile. The password is passed to Supabase Auth and is never stored or logged by the masjid's functions.
- `admin_user_update(p_id, p_changes)` changes the role or the active status. The last active owner cannot be removed or demoted.

### Audit log
- `admin_audit_logs(p_limit, p_offset, p_entity_type)` returns audit records, newest first, at most 100 a page. Read-only: there is no function that changes or deletes an audit record.

## Refusals

A refused call answers with the HTTP status below and a JSON body. `hint` is the short reason and `message` is a sentence that can be shown to an administrator. `code` is `PT` followed by the status.

| Status | `hint` | Meaning |
| --- | --- | --- |
| 401 | `unauthenticated` | Not signed in. |
| 403 | `permission_denied` | Not an active admin for this masjid, or the role does not allow the action. |
| 404 | `not_found` | Nothing with that id or date. |
| 409 | `last_owner`, `admin_exists`, `account_exists_or_invalid` | The change conflicts with what is stored. |
| 400 | `invalid_range`, `range_too_large` | The date range runs backwards or is longer than 62 days. |
| 422 | `validation_error` | A value is missing or not allowed. Nothing was saved. |
| 429 | `rate_limited` | More than 120 admin changes in a minute, or too many new installations. |
| 502, 503 | `auth_unexpected_response`, `auth_unavailable`, `auth_admin_not_configured`, `masjid_not_configured` | Something the function depends on is not available. |

Any other body comes from Supabase itself. The app does not show its message.

## Behavior
- Validate all inputs in the database. A field the function does not know is refused.
- Use pagination for lists.
- Publishing is safe to repeat.
- Do not send a push until the change is stored. A push that fails never undoes the publish.
- Rate-limit authentication (Supabase Auth) and admin write operations.
- Add audit records for all administrative changes, in the same transaction as the change.
- Never return secrets or privileged tokens.
