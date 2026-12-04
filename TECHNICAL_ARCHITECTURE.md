# Technical Architecture — Al-Falaah

## 1. Architecture Decision

### iOS client
- React Native + Expo + TypeScript.
- Expo Router for navigation, subject to the current Expo template and SDK compatibility.
- Native iOS platform behavior is the design baseline.
- EAS Build for cloud iOS compilation/signing workflows from a Windows development machine.
- EAS Update only for compatible OTA JavaScript/assets updates; native changes require a new binary.

### Backend
Decision (2 December 2026, approved by the project owner): v1 runs on Supabase's free plan with no separately hosted server. The app talks only to Supabase. See "Move to Supabase only" in `ROADMAP.md`.

- Supabase PostgreSQL as the managed database, in the Mumbai region.
- Supabase Auth for administrator identity.
- Public reads: the app calls read-only database functions through Supabase's Data API with the publishable key. Row Level Security decides what can be read.
- Admin work: one database function per action (`admin_*` in `database/migrations/0006_admin.sql`), called through the Data API with the administrator's own sign-in token. Every function first looks up the caller's active role for this masjid, then validates the input, writes, and records an audit entry, all in one transaction. The app has no direct access to any table for writing.
- Push sign-up and push sending: database functions (`database/migrations/0005_devices_and_push.sql`). `register_device` records an installation. A publish hands the messages to Expo's push service through the `pg_net` extension. An hourly `pg_cron` job reads Expo's answers, switches off tokens Expo reports as no longer registered, and deletes old registrations.
- New admin accounts: the owner's request is passed by the database to Supabase Auth through the `http` extension. The project's secret key needed for that is kept in Supabase Vault and nowhere else in the running system.
- Supabase Storage for approved media/assets if required.
- APNs via Expo Push Notifications.
- Free-plan limits that shape the design: 500 MB of database, 5 GB of data transfer a month, no automatic backups, project paused after a week without use.
- `backend/` is no longer a service. It holds the operator's command-line tools, which run on the developer's machine with the database password: apply a migration, store the Vault secrets, health and usage check, end-to-end check, backup.

### Client persistence
- AsyncStorage or a suitable secure/local storage solution for non-sensitive preferences and cached public data.
- Use iOS Keychain-backed secure storage for credentials/tokens where appropriate; do not store secrets in plain AsyncStorage.
- Cache last-known published schedule with a timestamp and stale-data state.

## 2. Logical Components

1. iOS Presentation Layer
   - Screens, components, navigation, accessibility, themes.
2. Application Layer
   - Use cases, view models/hooks, state orchestration.
3. Domain Layer
   - Prayer schedule rules, next Jama'at selection, countdown calculations, calendar display logic, notification scheduling policy.
4. Data Layer
   - API clients, DTOs, repositories, cache, realtime subscriptions.
5. Native Capability Layer
   - Notifications, audio session/playback, sensors, location, haptics, app lifecycle.
6. Database functions (Supabase)
   - Authorization, validation, publishing workflows, audit logging, push sending. Sign-in itself is Supabase Auth.
7. Database
   - Masjid configuration, schedules, events, announcements, push registrations, audit records.

## 3. Suggested Repository Layout

```text
al-falaah/
  apps/
    ios/
      app/
      src/
        components/
        features/
          home/
          namaz/
          azaan/
          qibla/
          announcements/
          ramadan/
          settings/
          admin/
        navigation/
        theme/
        services/
        hooks/
        types/
        utils/
      assets/
      app.config.ts
      package.json
  backend/            operator tools only; not deployed and not used by the app
    scripts/
  database/
    migrations/
    tests/            run the real migrations on an in-memory Postgres
    test-support/
  docs/
  .cursor/
    rules/
```

Cursor may adjust this layout if the selected Expo template strongly recommends a different structure, but it must preserve feature separation and explain the change.

## 4. Data Flow

### Public read
iOS app → Supabase Data API (publishable key) → read-only database function, limited by Row Level Security to published rows → app builds each day (Juma entry in force, Hijri date, event dates) → strict mappers → app cache/UI.

The database sends published rows; the rules are tested app code in `apps/ios/src/domain`. The Hijri date uses the Umm al-Qura tables shipped in the app, the committee's adjustment, and the committee's per-date overrides.

### Admin write
Admin UI → Supabase Auth session → `admin_*` database function through the Data API → check the caller's active role for this masjid → validate request → database transaction → audit log → content version raised by trigger → push handed to Expo → clients refresh.

A refused call answers with an HTTP status (401, 403, 404, 409, 422, 429, 503), a short reason and a sentence the app can show. A push that cannot be sent never undoes the publish.

Never allow the mobile client to write privileged records directly using a Supabase service-role key. The secret key exists only in Supabase Vault and in the operator's own `backend/.env`, never in the app.

### Push
App → `register_device` (random installation id, push token, app version, permission) → `notification_devices`, which nobody can read through the Data API. On publish: database → Expo push service → APNs → iPhone. Expo's answer is read on the next hourly run or before the next push, whichever comes first.

## 5. Data Ownership
- Committee owns official prayer timings, Juma schedule, prayer-period times, Hijri overrides, Ramadan data, announcements, and masjid profile.
- App user owns local display and notification preferences.
- The database owns publication timestamps, versioning, audit metadata, and access control.
- Device owns local notification schedule state and cached public data.

## 6. Synchronization
- The database keeps one content version per masjid. Triggers raise it whenever a row worshippers can see is added, changed or removed; drafts do not raise it. The version text also carries a fingerprint of the announcements live at that moment, because they appear and expire by the clock.
- App refreshes on cold launch, foreground/resume (at most once a minute) and pull-to-refresh. A refresh first asks only for the version. If it matches the saved content and the saved days still reach a week ahead, the saved content is kept; otherwise the app downloads 14 days in one request. This keeps data transfer inside the free plan.
- Realtime is an optimization for active sessions, not the only update path.
- On an admin publish, the data is stored first; only then are clients signalled.
- Offline clients show cached data and its last-updated timestamp.
- When online again, client reconciles and refreshes local notifications.

## 7. Time Handling
- Canonical timezone: `Asia/Kolkata`.
- Store dates as ISO calendar dates and local wall-clock times separately where they represent masjid timetable entries.
- Store audit timestamps in UTC.
- Convert to local display using the masjid timezone.
- Avoid treating a masjid's 05:15 local prayer time as a UTC timestamp.
- Define date rollover and daylight-saving behavior explicitly; India currently uses one standard time zone, but code must still use IANA timezone identifiers.

## 8. Countdown Domain Logic
- Use a single tested domain function to determine the next Jama'at from published schedules.
- Countdown display is derived from the next applicable local date/time.
- Handle no schedule, schedule in the past, midnight rollover, timezone, and a schedule update while the screen is open.
- Do not calculate countdown independently in multiple components.
- Friday rule: Juma always replaces Dhuhr. On a Friday (in `Asia/Kolkata`) the same domain function targets Juma slot 1, then Juma slot 2 when published, then Asr. It never uses the Dhuhr Jama'at on a Friday. If no Juma timing is published, it skips to the next available Jama'at and the UI shows "Juma timing not published".
- The Juma entry in force for a Friday is the published entry with the latest effective date on or before that Friday.
- A one-second UI tick may update the display, but the authoritative target timestamp must be recalculated on foreground/resume and after schedule changes.

## 9. iOS Build Strategy from Windows
- Develop code on Windows.
- Use Expo Go only for early UI validation where supported.
- Use an EAS development build for native modules and realistic device testing.
- Use EAS cloud build for iOS binaries; no local Xcode is available on Windows.
- Validate on a physical iPhone using an appropriate development build or TestFlight.
- Apple Developer membership, signing credentials, bundle identifier, and App Store Connect setup are required for distribution workflows.
- iOS Simulator cannot run locally on Windows.

## 10. Technology Discipline
- Inspect the generated Expo template before adding packages.
- Use `npx expo install` for Expo-compatible native dependencies.
- Keep dependencies minimal and pinned through the package lockfile.
- Avoid adding a library without explaining its role and iOS support.
- Use TypeScript strict mode.
- Validate every input inside the database functions; client-side checks are only for the admin's convenience.
- Add automated tests for date/time calculations and permissions/state transitions.
