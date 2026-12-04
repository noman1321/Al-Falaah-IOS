# Al-Falaah — Cursor Development Starter Pack

This pack is the product and engineering baseline for building **Al-Falaah**, an iOS-first masjid companion app for one masjid in Mumbai, India.

## Non-negotiable product direction

**We are building an iOS app first. We are not designing an Android app and then porting it.** The primary user experience, navigation, interaction patterns, accessibility, permissions, audio behavior, notifications, testing, and release decisions must be designed and validated for iOS.

The development machine is Windows. Use React Native + Expo and EAS cloud builds so the iOS app can be compiled without a local Mac. Windows is the development host; **iOS is the product target**.

Android support is not part of the initial acceptance criteria. Do not compromise iOS behavior to make Android implementation easier. If Android is added later, treat it as a separate platform adaptation.

## Documents

- `BRD.md` — Business Requirements Document.
- `PRD.md` — Product requirements, screens, and user stories.
- `TECHNICAL_ARCHITECTURE.md` — Proposed architecture and platform constraints.
- `DATA_MODEL.md` — Database entities and relationships.
- `API_CONTRACT.md` — Initial backend API contract.
- `IOS_PLATFORM_REQUIREMENTS.md` — iOS-specific design, permissions, notifications, audio, builds, and release rules.
- `SECURITY_AND_PRIVACY.md` — Authentication, authorization, data protection, and operational safeguards.
- `QA_AND_ACCEPTANCE.md` — Test strategy and release acceptance criteria.
- `ROADMAP.md` — Milestones and definition of done.
- `MASTER_PROMPT_CURSOR.md` — Master prompt to paste into Cursor Agent.
- `.cursor/rules/00-project-governance.mdc` — Persistent Cursor project rules.
- `.cursor/rules/10-ios-first.mdc` — iOS-first engineering rules.
- `.cursor/rules/20-architecture-and-quality.mdc` — Architecture and code-quality rules.
- `.cursor/rules/30-security.mdc` — Security rules.

## How to use

1. Create a new Git repository named `al-falaah`.
2. Extract this pack into the repository root.
3. Open the repository in Cursor.
4. Read `BRD.md`, `PRD.md`, `IOS_PLATFORM_REQUIREMENTS.md`, and `TECHNICAL_ARCHITECTURE.md`.
5. Paste `MASTER_PROMPT_CURSOR.md` into Cursor Agent.
6. Ask Cursor to begin with **Milestone 0: repository inspection and implementation plan**, then Milestone 1 only after the plan is reviewed.
7. Build in small, reviewable increments. Do not ask Cursor to generate the entire production app in one pass.

## Important implementation note

The initial app can use clearly marked development fixtures to render the screens. Never present fixture prayer times as official masjid timings. The committee must manually enter and publish the official timings through the secured admin workflow.

Before production, verify current Expo, Apple, Supabase, and App Store requirements against their official documentation. Platform capabilities and SDK behavior can change.
