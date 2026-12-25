# Recomp Health (iPhone)

Reads Apple Health and saves encrypted daily totals to your sync worker, where the gym app collects them. It sends the last 7 days of steps, active and resting calories, sleep, resting heart rate and HRV. It only reads Health data and never writes any.

## Install

You need a Mac with Xcode 16 or later, an iPhone on iOS 17 or later, and an Apple Account.

1. Create a gitignored `ios/Local.xcconfig` with your personal signing settings (or pick them under **Signing & Capabilities** in Xcode without committing `project.pbxproj`):
   ```
   DEVELOPMENT_TEAM = YOUR_TEAM_ID
   PRODUCT_BUNDLE_IDENTIFIER = com.yourname.recomphealth
   ```
2. Open `ios/RecompHealth.xcodeproj` in Xcode.
3. Select your iPhone and press Run.
4. In the gym app, open More → Cloud sync. Save the URL and passphrase, then use **Push to cloud** to create the encrypted backup that Recomp Health checks.
5. Enter the same URL and passphrase in Recomp Health. Tap **Connect**, allow the Health items you want to share and check that **Last sync** shows a time.
6. In the gym app, open More → Apple Health sync → **Turn on automatic**. Tap **Check now** after a new upload. Compare the readings in Body → Apple Health & Watch with the Health app on your iPhone.

With a free Apple Account the app stops opening after 7 days, until you run it from Xcode again. A paid Apple Developer Program membership extends that to about a year.

## Limits

- iOS decides when to wake the app: immediately for sleep/RHR/HRV, at most hourly for steps/calories, plus periodic Background App Refresh (~30–60 min) and automatic catch-up when the iPhone is unlocked after a locked-screen attempt. Keep **Settings → General → Background App Refresh** on for Recomp Health and avoid force-swiping the app closed from the app switcher. Opening the app always syncs.
- iOS does not tell an app that you denied a Health item; that value is simply missing.

`HealthPayload.swift` must match `src/sync.js` and `src/healthPull.js`; `tests/ios-health.test.mjs` checks it on macOS.
