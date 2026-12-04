# iOS Platform Requirements — Al-Falaah

## 1. Absolute Product Rule

**Build this as an iOS app first.** iPhone is the reference device and iOS Human Interface Guidelines are the design baseline. Do not create Android-first layouts, Material Design patterns, Android permission assumptions, or generic cross-platform compromises.

The code may use React Native/Expo, but product decisions must be iOS-native in behavior and presentation. Any cross-platform abstraction must be validated against iOS behavior.

## 2. Design
- Follow current Apple Human Interface Guidelines.
- Respect safe areas, status bar, home indicator, tab bar, navigation bars, sheets, alerts, and keyboard behavior.
- Support current and reasonably recent iOS versions selected during project setup.
- Support Dynamic Type and VoiceOver.
- Respect system appearance and provide a well-designed dark theme.
- Use SF Symbols where appropriate, subject to licensing and available tooling.
- Do not imitate Android Material components.

## 3. Notifications
- Use iOS notification authorization flow.
- Explain the benefit before requesting permission.
- Support provisional/denied states appropriately where relevant.
- Use local notifications for known scheduled reminders where supported.
- Use APNs-backed remote push for server-originated announcements and changes.
- Reconcile local schedules after timetable updates, preference changes, app launch, and app resume.
- Verify pending-notification limits and exact API behavior for the selected SDK.
- A notification may be delayed, suppressed, grouped, or unavailable due to Focus, device settings, connectivity, or OS policy. Do not promise exact delivery.
- Notification sounds are not equivalent to unrestricted background audio playback.

## 4. Azaan Audio — Feasibility Gate
This feature must be validated on a physical iPhone before the UI or marketing copy promises behavior.

- Audio playback while the app is active is a baseline requirement.
- Background playback after playback has begun may be possible with a correctly configured iOS audio session and background audio capability, subject to Apple's rules.
- iOS does not provide a general guarantee that an app can wake from a terminated/suspended state at an arbitrary scheduled prayer time and autonomously start a long audio track.
- A local notification sound has platform restrictions and is not a substitute for full-length Azaan playback.
- Auto Play must be described honestly. If reliable scheduled auto-start cannot be achieved within Apple's allowed behavior, implement Notify Only as the dependable mode and keep Auto Play clearly qualified or remove it from release scope after product-owner approval.
- Stop playback at the configured duration/end.
- Handle interruptions, route changes, lock screen, Bluetooth, headphones, and audio focus/session transitions.
- Never bypass user mute, system restrictions, or explicit user choice.

## 5. Qibla and Location
- Ask for location only when needed and explain its purpose.
- Prefer the least intrusive permission level sufficient for the feature.
- Use the device's heading sensor and location-based bearing through supported iOS APIs.
- Explain that magnetic interference and calibration can affect compass accuracy.
- Cache coordinates/bearing so a previously configured direction can be shown offline.
- If location permission is denied, offer a clear recovery path or a masjid-coordinate fallback if the product owner approves that behavior.
- Do not track location in the background.

## 6. Background and Lifecycle
- Assume iOS may suspend the app.
- Recompute countdowns and refresh data on foreground/resume.
- Do not depend on continuous background timers.
- Do not claim background refresh is immediate or guaranteed.
- Handle process termination and restoration gracefully.

## 7. Build and Distribution from Windows
- Use EAS cloud build for iOS compilation.
- No local Mac/Xcode is required for cloud compilation, but physical iPhone testing remains necessary.
- Configure a unique bundle identifier and app display name.
- Manage signing credentials securely.
- Use development builds for native-module testing; Expo Go is not sufficient for every native capability.
- Use TestFlight for beta validation and App Store Connect for distribution.
- Verify current Apple Developer Program, App Store review, privacy manifest, permission purpose strings, and SDK requirements before submission.

## 8. Platform Verification Checklist
- [ ] iPhone safe areas and tab/navigation behavior.
- [ ] VoiceOver labels and Dynamic Type.
- [ ] Light and dark appearances.
- [ ] Notification permission granted/denied.
- [ ] Local notification schedule and rescheduling.
- [ ] Remote push on a real device.
- [ ] Audio foreground/background/interruption/lock-screen behavior.
- [ ] Qibla location and heading permissions.
- [ ] Offline cached schedule and resume refresh.
- [ ] EAS iOS development build.
- [ ] TestFlight build on physical iPhone.
