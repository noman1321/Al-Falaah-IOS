# QA Strategy and Acceptance Criteria

## 1. Test Layers
- Unit tests: date/time, next Jama'at, countdown, schedule selection, Hijri overrides, preference mapping.
- Component tests: cards, lists, empty/loading/error states, accessibility labels.
- API tests: public reads, admin writes, validation, auth, authorization, audit logging.
- Database tests: constraints, RLS, migration rollback/replay.
- Device tests: real iPhone, notification permission states, audio, sensors, offline/online transitions.
- Beta tests: TestFlight with committee members and representative worshippers.

## 2. Critical Test Scenarios

### Schedule
- All five prayers present.
- One or more times missing.
- Current date has no published schedule.
- Admin changes a time while the app is open.
- Schedule changes after local notifications have been scheduled.
- Midnight rollover.
- Device timezone differs from masjid timezone.
- Offline cache exists and becomes stale.

### Next Jama'at
- Before first Jama'at of day.
- Between two Jama'at times.
- After final Jama'at.
- Date rollover.
- App backgrounded and resumed.
- Schedule is updated during countdown.
- No valid Jama'at value.
- Friday: Juma slot 1 is targeted in place of Dhuhr.
- Friday: after slot 1, Juma slot 2 is targeted when published; then Asr.
- Friday with no published Juma: Dhuhr is not used; "Juma timing not published" is shown.
- Friday with a Dhuhr row present: the Dhuhr Jama'at is still ignored.
- Juma entry in force is the latest effective date on or before that Friday.

### Ramadan
- Ramadan mode off: no Home Ramadan card.
- Ramadan mode on with valid schedule.
- Ramadan mode on with missing day.
- Admin changes Sehri/Iftar time.
- Date crosses from one Ramadan day to the next.

### Notifications
- Permission allowed.
- Permission denied.
- Alert mode Notify Only: all reminders delivered, no audio.
- Alert mode Auto Play: reminders delivered, Azaan audio attempted.
- Alert mode Mute: all local reminders cancelled and push disabled for the device.
- Alert mode changed: reminders are rescheduled or cancelled immediately.
- Friday: Juma reminders replace Dhuhr reminders.
- Prayer schedule changed.
- Duplicate scheduling prevented.
- App reinstalled/token changed.
- Focus or system settings suppress delivery.

### Azaan
- Notify Only.
- Mute.
- Manual playback.
- Auto Play feasibility tested on physical iPhone.
- App foreground/background/locked/terminated scenarios.
- Phone call/Siri/audio route interruption.
- Stop at end/duration.
- No sound when muted.

### Qibla
- Location allowed.
- Location denied.
- Offline with cached coordinates.
- Heading sensor unavailable.
- Calibration/interference state.
- VoiceOver and reduced motion.

### Admin and security
- Anonymous user cannot access admin.
- "Admin sign in" is visible to everyone and opens the sign-in screen only.
- Wrong email and wrong password show the same generic error.
- Public sign-up is rejected.
- Authenticated non-admin cannot write.
- Editor cannot perform owner-only actions.
- Admin can update allowed content.
- Unauthorized masjid scope rejected.
- Every publish action creates an audit log.
- No service-role key appears in client bundle or logs.

## 3. Release Acceptance Criteria
A release candidate is acceptable only when:
- iOS navigation and all primary screens work on physical iPhone.
- No production screen displays fabricated official prayer timings.
- Committee can enter and publish official schedule values.
- Public app displays only published values.
- Schedule and countdown logic pass automated tests.
- Offline cache and stale state are understandable.
- Notifications have been tested on a real iPhone with permission states.
- Azaan Auto Play claims match verified iOS behavior.
- Qibla permission and sensor states are handled.
- Admin endpoints enforce server-side authorization and audit logging.
- Accessibility review is completed.
- Privacy disclosures and App Store metadata are ready.
- EAS iOS build and TestFlight installation succeed.
