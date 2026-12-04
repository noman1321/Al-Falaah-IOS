# Product Requirements Document (PRD)
## Al-Falaah iOS App

**Product principle:** iOS-first. Every screen and interaction is designed for iPhone users and Apple's platform conventions. Android is not an initial target.

## 1. Product Experience

A calm, premium Islamic visual identity:
- Deep emerald: `#102E25`
- Forest: `#25483B`
- Muted gold: `#B89550`
- Warm cream: `#F5EFDF`
- Neutral text and surfaces must maintain accessible contrast.
- Use restrained ornamentation. Prioritize clarity, legibility, and prayer-time accuracy.
- Respect iOS safe areas, Dynamic Type, VoiceOver, system appearance, and native interaction conventions.

## 2. Navigation

Five primary destinations:
1. Home
2. Namaz
3. Azaan
4. Qibla
5. More

An "Admin sign in" entry is nested inside More and visible to everyone. The admin dashboard itself opens only after sign-in with a dedicated admin email and a backend role check. Navigation must feel native on iOS. Use an iOS-appropriate tab bar and navigation stack. Do not copy Android Material navigation patterns.

## 3. Screen Requirements

### 3.1 Home
- Masjid identity and current Gregorian/Hijri date.
- Next Jama'at card with prayer name, Jama'at time, and live countdown. On Fridays, Juma replaces Dhuhr: the card targets Juma slot 1, then Juma slot 2 when published.
- Display Azaan, Jama'at, and Qaza values where available.
- Today's prayer rail/cards for all five prayers.
- Ramadan card only when Ramadan mode is enabled by an administrator.
- Ramadan card includes next Sehri/Iftar countdown and relevant schedule link.
- Today's Islamic/masjid events with short description and recommended acts, where approved.
- Latest announcement preview and link to all announcements.
- Configurable app update banner.
- Last sync/stale-data indication when appropriate.

States:
- Loading/skeleton.
- Fully populated.
- No published schedule.
- Offline with cached schedule.
- Stale cached schedule.
- Ramadan disabled/enabled.
- No announcement/events.

### 3.2 Namaz
- Five daily prayers with Azaan, Jama'at, and Qaza.
- Two Juma slots for the relevant Friday/effective date. On Fridays the Juma slots are shown in place of Dhuhr. A Juma entry applies from its effective date to every later Friday until a newer entry takes effect.
- If a Friday has no published Juma timing, show "Juma timing not published"; never fall back to Dhuhr.
- Date navigation and a Hijri/Gregorian calendar month view.
- Tulu, Zawaal, Gurub, Ishraq, and Tahajjud information.
- Highlight current prayer period only when the relevant data and convention are available.
- Tap a calendar day to view its Islamic date and masjid events.
- Make source and effective date clear for committee-managed values.

### 3.3 Azaan
Modes:
- Notify Only: all reminders and announcement alerts as notifications; no Azaan audio.
- Auto Play (label shown to users: "Azaan Audio"): everything in Notify Only, plus Azaan audio where iOS allows.
- Mute: no audio, no reminders, no announcement alerts; content stays visible in the app.

This single mode is the only alert setting. It appears on the Azaan tab and in Settings and is the same value in both places.

Requirements:
- Explain iOS limitations before enabling Auto Play.
- Provide a manual test-play action.
- Stop audio at configured end/duration.
- Handle interruption by phone call, Siri, audio route change, Bluetooth, and app lifecycle.
- Do not assume an app can wake from a terminated state and autonomously start arbitrary audio at an exact scheduled time.
- If Auto Play cannot be reliably supported in a given lifecycle state, provide the configured notification fallback and explain behavior.

### 3.4 Qibla
- Compass dial and clear Qibla bearing.
- Use location permission only when needed and explain why.
- Use Core Location/device heading through supported Expo/native APIs.
- Work offline after coordinates are cached; GPS/sensor availability may vary.
- Show calibration guidance and a fallback numeric bearing if heading is unreliable.
- Respect reduced motion and accessibility settings.

### 3.5 More
Sections:
- Announcements.
- Live YouTube/Instagram links.
- About Masjid: history, address, directions, phone, email, social links.
- Ramadan schedule: 30-day Sehri/Iftar table.
- Settings: appearance, font size, and the single alert mode (Notify Only, Azaan Audio, Mute).
- About App: app description, App Store rating link when available, developer contact.
- Admin sign in, visible to everyone. It opens an email and password sign-in screen; only an active admin account reaches the dashboard.

### 3.6 Admin Area
- Require authenticated admin identity and server-side authorization.
- Sign-in uses a dedicated admin email address and password through Supabase Auth. Public sign-up is disabled; the owner creates admin accounts, one per administrator so the audit log identifies who made each change.
- A signed-in account without an active admin role sees a clear "not authorized" message and is signed out.
- Provide password reset by email and a sign-out action.
- Allow timings and prayer periods to be entered for one day and applied to a chosen date range, or copied from another date. Values are still stored and published per date, and the confirmation screen lists the affected dates.
- Optional app PIN as an additional local lock.
- Admin dashboard with clear sections.
- Create/edit/preview/publish workflow.
- Confirm high-impact timing changes before publication.
- Show effective date and last-updated metadata.
- Record who changed what and when.
- Do not expose service-role keys or privileged backend secrets in the app.

Admin modules:
1. Prayer schedule editor.
2. Juma schedule editor.
3. Forbidden-period editor.
4. Hijri adjustment, date overrides, and Islamic/masjid events.
5. Announcements CRUD.
6. Ramadan mode and 30-day schedule editor.
7. Masjid profile/contact details.
8. App settings/update banner.
9. Admin account/role management, restricted to a designated owner role.
10. Audit log viewer, read-only.

## 4. Notification Requirements

The product requests reminders:
- Five minutes before each Azaan.
- Five minutes before each Jama'at.
- Five minutes before configured forbidden periods.
- Juma reminders on Fridays.
- Announcements.
- Jama'at/timing changes.

There are no per-reminder switches. The single alert mode controls every reminder above:
- Notify Only: all reminders above are delivered as notifications.
- Auto Play (Azaan Audio): all reminders above, plus Azaan audio at Azaan time where iOS allows.
- Mute: the app cancels all local reminders and tells the backend to stop sending push to this device.

On Fridays, Dhuhr reminders are replaced by Juma reminders.

Important:
- Request notification permission contextually, not immediately on first launch without explanation.
- Schedule local notifications for known upcoming times where appropriate.
- Reconcile scheduled notifications when timings change, user preferences change, or the app resumes.
- Account for iOS pending-notification limits and scheduling behavior.
- Push notifications require APNs configuration and user permission.
- Never claim delivery is guaranteed.

## 5. User Stories

- As a worshipper, I want to see the next Jama'at and countdown so I can plan when to leave.
- As a worshipper, I want the masjid's official Azaan/Jama'at/Qaza schedule so I do not rely on unofficial estimates.
- As a worshipper, I want a clear Juma schedule for Friday.
- As a worshipper, I want to see whether Ramadan mode is active and view Sehri/Iftar times.
- As a worshipper, I want Hijri and Gregorian dates together.
- As a worshipper, I want to know the Qibla direction even when offline, where cached location and sensors permit.
- As a worshipper, I want to control Azaan and reminder behavior.
- As a committee admin, I want to update a prayer time and publish it without a developer.
- As a committee admin, I want to correct an announcement or Ramadan entry.
- As a committee admin, I want changes to be audited and distributed to users.

## 6. UX and Accessibility
- Support iPhone sizes and safe areas.
- Support Dynamic Type and scalable typography.
- VoiceOver labels for all controls and meaningful status.
- Minimum comfortable touch targets consistent with current Apple guidance.
- Do not rely on color alone to communicate active/disabled states.
- Respect Reduce Motion and system accessibility preferences.
- Use native-feeling sheets, alerts, navigation, and permission explanations.
- Ensure dark mode is a deliberate, tested theme rather than a simple color inversion.

## 7. Analytics
Analytics are optional and require privacy review. If enabled, collect only product-health events necessary for operations. Do not collect sensitive religious behavior or infer an individual's beliefs, attendance, or worship habits. No advertising SDKs in the initial release.
