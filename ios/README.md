# Recomp Health (iPhone)

Reads Apple Health and saves encrypted daily totals to your sync worker, where the gym app collects them. It sends the last 7 days of steps, active and resting calories, sleep, resting heart rate and HRV. It only reads Health data and never writes any.

## Install

You need a Mac with Xcode 16 or later, an iPhone on iOS 17 or later, and an Apple Account.

1. Open `ios/RecompHealth.xcodeproj` in Xcode.
2. Select the RecompHealth target, then **Signing & Capabilities**. Choose your team and change the bundle identifier to something unique. Do not commit either.
3. Select your iPhone and press Run.
4. In the app, enter the sync URL and passphrase from the gym app (More → Cloud sync), tap **Connect** and allow all Health items.
5. In the gym app, More → Apple Health sync → **Turn on automatic**.

With a free Apple Account the app stops opening after 7 days, until you run it from Xcode again. A paid Apple Developer Program membership extends that to about a year.

## Limits

- iOS decides when to wake the app: at most hourly for steps, and Health data cannot be read while the iPhone is locked. Opening the app always syncs.
- iOS does not tell an app that you denied a Health item; that value is simply missing.

`HealthPayload.swift` must match `src/sync.js` and `src/healthPull.js`; `tests/ios-health.test.mjs` checks it on macOS.
