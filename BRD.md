# Business Requirements Document (BRD)
## Project: Al-Falaah — Masjid Companion iOS App
**Version:** 1.0  
**Status:** Baseline for discovery and implementation  
**Primary market:** One masjid in Mumbai, Maharashtra, India  
**Primary platform:** iOS  
**Development environment:** Windows PC using Cursor; iOS builds through Expo Application Services (EAS) cloud build

---

## 1. Executive Summary

Al-Falaah is a mobile application for a single masjid in Mumbai. It gives worshippers one reliable place to view the masjid's official prayer and Jama'at timings, receive relevant reminders and announcements, view Islamic dates and events, find Qibla direction, and access Ramadan schedules and live-stream links.

The masjid committee will manually manage and publish official prayer timings and app content through a secured in-app administration area (admin email sign-in, with an optional PIN as an extra lock). Published changes must be stored centrally and made available to users without requiring a new app-store release.

The first release is iOS-first. The app must be designed and tested as an iOS application, using iOS conventions and platform capabilities. Android is not an initial delivery target.

## 2. Business Problem

Masjid information is often distributed through noticeboards, messaging groups, social media, or informal communication. Worshippers may have to check multiple sources for:
- Official Azaan and Jama'at timings.
- Changes to prayer or Juma schedules.
- Ramadan Sehri and Iftar times.
- Masjid announcements and events.
- Live Azaan or religious-program links.

This creates a risk of outdated or inconsistent information. The masjid needs a centrally managed, mobile-first communication channel.

## 3. Business Objectives

1. Provide one authoritative digital source for this masjid's published timings and announcements.
2. Reduce confusion caused by outdated prayer schedules.
3. Make important changes visible to users quickly.
4. Improve access to Ramadan schedules and Islamic calendar information.
5. Provide useful worship tools, including Qibla direction and prayer-period information.
6. Give authorized committee members a simple way to manage content without technical assistance.
7. Establish a maintainable foundation for future features while keeping the first release focused.

## 4. Success Measures

The following are proposed operational measures; the committee should approve numeric targets before launch.

| Measure | Definition |
|---|---|
| Timing accuracy | Published app timings match the committee-approved timetable |
| Update latency | Time from an admin publishing a change to the app receiving it while online |
| Notification reliability | Percentage of eligible reminders successfully scheduled/delivered, measured within platform limits |
| Content freshness | Announcements and schedules display their latest published version |
| App stability | Crash-free sessions and production error rate |
| Admin usability | Authorized committee member can update a timing and publish it without developer help |
| Adoption | App installs and active users, if analytics are enabled with appropriate privacy controls |

## 5. Stakeholders

- **Masjid committee:** Owns official timings, announcements, Ramadan settings, and masjid details.
- **Authorized administrator:** Manages the app through the in-app admin area.
- **Editor/content operator:** May create or edit permitted content if this role is enabled.
- **Worshipper/app user:** Views public information and configures personal preferences.
- **App maintainer/developer:** Maintains infrastructure, releases, monitoring, and technical support.

## 6. Scope

### 6.1 In Scope — Initial Product

- iOS application with five primary tabs: Home, Namaz, Azaan, Qibla, and More.
- One configured masjid in Mumbai.
- Committee-managed manual entry of official prayer timings.
- Five daily prayers, each with Azaan, Jama'at, and Qaza time fields.
- Two Juma schedule slots.
- Forbidden prayer-period information: Tulu, Zawaal, and Gurub; also Ishraq and Tahajjud information.
- Next Jama'at countdown and daily prayer overview.
- Optional Ramadan mode and 30-day Sehri/Iftar schedule.
- Islamic/Hijri calendar with masjid and Islamic events.
- Announcements and live-stream links.
- Masjid information and contact details.
- Qibla compass with offline direction calculation where device location/heading data is available.
- One user alert mode with three options: Notify Only, Auto Play (Azaan audio), and Mute.
- Secured in-app committee administration.
- Central backend and database.
- App update notice/banner.
- iOS-specific implementation, testing, signing, and distribution.

### 6.2 Out of Scope for Initial Release

Unless explicitly approved through change control:
- Android release or Android-specific UI optimization.
- Multiple masjid discovery or multi-tenant public directory.
- Donations, payment processing, zakat calculations, or financial ledgers.
- User accounts for ordinary worshippers.
- Social feed, comments, chat, or user-generated public posts.
- Automatic calculation replacing committee-approved prayer times.
- Guaranteed automatic Azaan playback at a scheduled time while iOS has suspended or terminated the app.
- Guaranteed background refresh or instant delivery when a device is offline or iOS restricts background activity.
- Full content-management website separate from the app.

## 7. Business Requirements

### BR-01: Official Masjid Timings
The system shall allow authorized committee administrators to manually create, edit, review, and publish official timings. Published values must be centrally stored and identifiable by effective date. The app must clearly distinguish published data from development/demo data.

### BR-02: Prayer Schedule
The system shall support Fajr, Dhuhr, Asr, Maghrib, and Isha. For each prayer date, the schedule shall support Azaan, Jama'at, and Qaza values. The system shall support two Juma slots, including effective dates and the relevant Azaan/Jama'at values. On Fridays, Juma always replaces Dhuhr: the Friday schedule and the next-Jama'at countdown use the Juma slots and never the Dhuhr Jama'at. A Juma entry applies to its effective date and to every later Friday until a newer entry takes effect. If no Juma timing is published for a Friday, the app shall show that Juma timing is not published and shall not fall back to Dhuhr.

### BR-03: Next Jama'at
The Home screen shall identify the next applicable Jama'at and display a live countdown. It shall handle day rollover, app foreground/resume, timezone, missing data, and schedule changes. On Fridays the countdown shall target Juma slot 1, then Juma slot 2 when published, in place of Dhuhr.

### BR-04: Prayer Time Overview
The Home screen shall show the day's prayer schedule in a compact, readable format. A user shall be able to navigate to the full Namaz screen.

### BR-05: Prayer Periods
The app shall show committee-configured or otherwise explicitly sourced times for Tulu, Zawaal, Gurub, Ishraq, and Tahajjud. It shall show the current relevant period where the data supports that determination. The religious definition and calculation convention must be approved by the masjid committee before production.

### BR-06: Ramadan Mode
An administrator shall be able to enable or disable Ramadan mode. When disabled, the Ramadan card shall not appear on Home. When enabled, the app shall show Sehri/Iftar information and a 30-day schedule based on committee-entered data.

### BR-07: Islamic Calendar and Events
The app shall display Hijri and Gregorian dates and relevant Islamic/masjid events. Administrators shall be able to adjust the displayed Hijri date and create date overrides/events. The app shall not imply that a calculated Hijri date is an authoritative local moon-sighting decision.

### BR-08: Azaan Experience
The app shall support three user-selected modes. This single mode is the only alert setting in the app; there are no separate per-reminder switches:
- Notify Only: all reminders and announcement alerts arrive as notifications, including a notification when the configured Azaan time starts. No Azaan audio.
- Auto Play (shown to users as "Azaan Audio"): everything in Notify Only, plus an attempt to play the Azaan audio using supported iOS audio/background behavior, subject to Apple's execution and audio-session restrictions.
- Mute: no Azaan audio, no reminders, and no announcement alerts from the app. All timings and announcements remain visible inside the app.

The app shall stop playback at the configured end/duration. It must respect the user's mute and notification settings.

### BR-09: Qibla
The app shall provide a compass-style Qibla indicator using device heading sensors and a location-based Qibla bearing. The feature should work offline after the necessary location/coordinate data is available. It shall explain when location or compass calibration is unavailable.

### BR-10: Announcements
Users shall be able to view current and past announcements. Authorized administrators shall be able to create, edit, publish, unpublish, and archive announcements. A new announcement may trigger a push notification according to admin choice and user preferences.

### BR-11: Live Links
The app shall expose committee-maintained YouTube and Instagram live links. Links must open through supported iOS URL handling and provide a safe fallback if the relevant app is not installed.

### BR-12: Masjid Information
The app shall show masjid name, history/about text, address, map/directions link, phone, email, and social links, as configured by administrators.

### BR-13: User Preferences
Users shall be able to configure dark mode, font size, and the single alert mode defined in BR-08 (Notify Only, Auto Play, Mute). Preferences must persist on the device and be respected when scheduling notifications.

### BR-14: Admin Area
A protected admin area shall be available inside the iOS app. An "Admin sign in" option shall be visible to everyone in the More tab. Administrators sign in with a dedicated admin email address and password; there is no public sign-up, and admin accounts are created only by the owner. The admin area opens only after the backend confirms an active admin role. Timings and prayer periods may be entered for one day and applied to a chosen date range to reduce manual entry. Authorized administrators shall be able to manage:
- Prayer and Juma timings.
- Forbidden periods and Hijri settings.
- Islamic and masjid events.
- Announcements.
- Ramadan mode and schedule.
- Masjid information.
- App settings, update banner, and developer contact information.
- Admin access credentials or authorized accounts, according to the security model.

### BR-15: Timely Distribution of Changes
When a committee member publishes a change, the backend shall persist it and the app shall fetch the latest version. Active app sessions may receive real-time updates. Push notifications may alert users to important changes. The app shall refresh on launch/resume and must display the last successful sync time or an appropriate stale-data state.

### BR-16: App Update Notice
The app shall support a configurable notice when a newer app version is available. OTA updates may be used only for compatible JavaScript/assets changes; native capability changes require a new signed app build and store distribution.

## 8. Business Rules

1. The configured timezone is `Asia/Kolkata`.
2. The masjid committee is the source of truth for official published timings.
3. No production prayer time may be fabricated or silently substituted by a third-party calculation.
4. Every published schedule must have an effective date and audit metadata.
5. The app must handle missing, expired, or unpublished data transparently.
6. Hijri dates may require local adjustment or manual override.
7. Only authenticated, authorized administrators may write official content.
8. An app-level PIN may provide an additional lock, but it must not be the only security control.
9. User notification preferences must be respected.
10. iOS notification delivery and background execution are best-effort and subject to Apple operating-system policies.

## 9. Assumptions and Dependencies

- The masjid committee will provide the official name, logo, approved timings, Juma slots, address, contact details, social links, and religious conventions.
- The committee will nominate at least one accountable administrator.
- An Apple Developer account will be required for the intended device distribution and App Store/TestFlight workflows.
- EAS cloud build will be used because development is performed on Windows.
- Supabase will provide managed PostgreSQL, authentication, and storage; FastAPI will implement application-specific backend operations.
- Push notifications require correct Apple push credentials and device permission.
- Qibla direction from the user's current position requires location access; an offline fallback may use cached coordinates.

## 10. Risks and Constraints

| Risk | Impact | Mitigation |
|---|---|---|
| iOS restricts scheduled background auto-play | Auto Play may not start when app is suspended/terminated | Treat as a feasibility spike; never promise guaranteed auto-start; provide local notification/Notify Only fallback |
| Notification permission denied | Reminders unavailable | Explain permission, allow settings changes, keep in-app schedule visible |
| Incorrect committee-entered timing | Worshippers receive incorrect information | Confirmation before publish, audit log, effective dates, preview, correction workflow |
| Hijri date differs from local moon sighting | Calendar disagreement | Admin adjustment and explicit local override |
| Stale/offline data | User sees old schedule | Last-synced indicator, cache, stale warning, refresh on resume |
| Admin credential compromise | Unauthorized content changes | Supabase Auth, server-side role checks, RLS, audit trail, rate limiting |
| Windows-only development | No local Xcode/iOS Simulator | EAS cloud builds and physical iPhone/TestFlight validation |
| App Store policy/SDK changes | Release delay | Verify current Apple and Expo documentation before release |

## 11. Acceptance and Approval

The BRD is ready for implementation planning when:
- The committee approves the single-masjid scope and content ownership.
- Prayer timing fields and Juma schedule semantics are confirmed.
- Religious definitions for Tulu, Zawaal, Gurub, Ishraq, and Tahajjud are approved.
- Azaan Auto Play feasibility limitations are accepted.
- The iOS-first scope and release approach are accepted.
- An administrator and content-update process are identified.

**Approval roles:** Masjid committee representative, product owner, technical lead.
