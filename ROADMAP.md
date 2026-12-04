# Delivery Roadmap

## Milestone 0 — Discovery and repository plan
- Inspect repository and installed tools.
- Confirm Expo SDK/template and current compatible package versions.
- Produce architecture decisions and implementation checklist.
- Identify unresolved committee inputs.
- Do not generate the whole app yet.

**Exit:** reviewed plan, clean repository, no unexplained dependencies.

## Milestone 1 — iOS foundation and design system
- Expo + TypeScript app.
- iOS-first navigation and five tabs.
- Theme tokens, typography, reusable components.
- Accessibility and safe-area baseline.
- Placeholder screens with loading/empty states.
- Development fixture clearly marked as sample.

**Exit:** app builds and runs on an iPhone development target; navigation and design baseline accepted.

## Milestone 2 — Home and prayer domain
- Typed schedule models.
- Next Jama'at calculation and countdown.
- Five prayer cards.
- Announcement preview.
- Ramadan card conditional rendering.
- Unit tests for time logic.

**Exit:** no hardcoded production timetable; countdown handles edge cases.

## Milestone 3 — Backend and database
- FastAPI health and public endpoints.
- Supabase migrations and RLS.
- Typed DTOs and repositories.
- Configured masjid seed record only; no invented timings.
- Cache and sync metadata.

**Exit:** app fetches published test data from secured backend.

## Milestone 4 — Namaz and calendar
- Daily and date-range schedules.
- Juma slots.
- Prayer periods.
- Hijri display, adjustment, and overrides.
- Islamic/masjid events.

**Exit:** committee-approved semantics and test coverage.

## Milestone 5 — Admin security and workflows
- Supabase Auth.
- Role mapping and backend authorization.
- In-app admin dashboard.
- Draft/preview/publish flows.
- Audit log.
- Admin schedule and content editors.

**Exit:** RLS and authorization tests pass; no client privileged secrets.

## Milestone 6 — Notifications and announcements
- Permission education and settings.
- Local reminder scheduling/rescheduling.
- Push registration and APNs setup.
- Announcements and change alerts.
- Offline/reconnect reconciliation.

**Exit:** real-device tests pass; delivery limitations documented.

## Milestone 7 — Azaan and Qibla
- Audio playback and lifecycle handling.
- iOS Auto Play feasibility spike and product decision.
- Qibla bearing, heading, location, offline cache, haptics.
- Accessibility and permission-denied states.

**Exit:** no unsupported promise about background auto-start.

## Milestone 8 — Ramadan and content completion
- Ramadan mode.
- 30-day schedule.
- Masjid details and live links.
- About App and update banner.

**Exit:** committee content review passed.

## Move to Supabase only (no separately hosted server)
Decided on 2 December 2026 so that v1 runs on Supabase's free plan. One step at a time; each step keeps every security rule and is tested before the next begins.

1. Public reads straight from Supabase, with a content version so phones download only when something changed. **Done.**
2. Admin actions (timings, Juma, periods, Hijri, events, announcements, Ramadan, masjid profile, app settings, admin accounts) with role checks, validation and audit log inside Supabase. The former service's authorization tests are re-created for them in `database/tests`. **Done.**
3. Push registration, retention clean-up and push sending inside Supabase. **Done.**
4. Retire the FastAPI service from the app and update the privacy page wording. **Done.** `backend/` now holds only the operator's command-line tools.
5. Database export (the free plan has no automatic backups) and a check on the plan limits: `python -m scripts.backup` and `python -m scripts.check_supabase` from `backend/`. **Done.** The operator must run them regularly; nothing runs them automatically.

**Exit:** a release build needs no server other than Supabase; RLS and authorization tests pass; no client privileged secrets.

Still to be confirmed on a real iPhone with a development or TestFlight build: admin sign-in and each admin screen against the live project, and a push arriving after a publish.

## Milestone 9 — iOS hardening and release
- Device matrix and accessibility review.
- Privacy and App Store compliance.
- Crash/error monitoring.
- EAS production build.
- TestFlight committee UAT.
- App Store submission or chosen private distribution method.

**Exit:** release sign-off.

## Working Agreement
- Work one milestone at a time.
- Before editing, inspect relevant files and explain the intended change.
- Keep changes small and test after each meaningful step.
- Never overwrite user work without asking.
- Do not claim a build/test passed unless it was actually run and its output checked.
