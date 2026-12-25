// Test driver for ios/RecompHealth/HealthPayload.swift. Prints one JSON object
// that tests/ios-health.test.mjs checks against the web app's own code.
import Foundation

let args = CommandLine.arguments // passphrase, server, v2 backup cipher, v1 backup cipher
let secrets = try SyncSecrets(passphrase: args[1])
let legacy = try LegacySyncSecrets(passphrase: args[1])
let hour = { (h: Double) in Date(timeIntervalSince1970: h * 3600) }
var calendar = Calendar(identifier: .gregorian)
calendar.timeZone = TimeZone(identifier: "UTC")!
let nights = HealthPayload.sleepByDay(
    [(hour(17.75), hour(19.25)), (hour(18.25), hour(19)), (hour(42), hour(44))],
    first: hour(0), end: hour(48), calendar: calendar)
let text = HealthPayload.text(day: "2026-12-23", values: [
    "steps": 9412.4, "active": 540.37, "basal": 1620, "sleep": 7.349, "rhr": 58, "hrv": 64.25,
    "bad": .nan,
])
let out: [String: Any] = [
    "backup": secrets.backupURL(server: args[2])!.absoluteString,
    "legacyBackup": legacy.backupURL(server: args[2])!.absoluteString,
    "day": secrets.healthURL(server: args[2], day: "2026-12-23")!.absoluteString,
    "cipher": try secrets.encrypt(text, day: "2026-12-23"),
    "text": text,
    "opensV2": secrets.canDecrypt(args[3]),
    "v2RejectsV1": !secrets.canDecrypt(args[4]),
    "opensV1": legacy.canDecrypt(args[4]),
    "v1RejectsV2": !legacy.canDecrypt(args[3]),
    "opensJunk": secrets.canDecrypt("not a backup"),
    // 0-2 and 1-3 overlap (Watch + iPhone), 5-6 is separate: 4 hours, not 5.
    "sleep": HealthPayload.unionHours([(hour(1), hour(3)), (hour(0), hour(2)), (hour(5), hour(6))]),
    "nights": nights,
    "fingerprint": secrets.fingerprint(text),
    "sameTotals": secrets.fingerprint(text) == secrets.fingerprint(text),
    "changedTotals": secrets.fingerprint(text) != secrets.fingerprint(text + "&exercise=3"),
    "differentAccount": try SyncSecrets(passphrase: "other").fingerprint(text) != secrets.fingerprint(text),
    "insecure": secrets.healthURL(server: "http://example.com", day: "2026-12-23") == nil,
    "uppercaseHttps": secrets.healthURL(server: "HTTPS://worker.test/sub/", day: "2026-12-23")?.absoluteString.hasPrefix("https://worker.test/sub/sync/v2-") == true,
    "rejectsUserinfo": secrets.healthURL(server: "https://user:pass@worker.test", day: "2026-12-23") == nil,
    "rejectsQuery": secrets.healthURL(server: "https://worker.test?x=1", day: "2026-12-23") == nil,
    "rejectsFragment": secrets.healthURL(server: "https://worker.test#frag", day: "2026-12-23") == nil,
    "rejectsEmptyHost": secrets.healthURL(server: "https://", day: "2026-12-23") == nil,
    "dayKey": HealthPayload.dayKey(Date(timeIntervalSince1970: 1_798_000_000), timeZone: TimeZone(identifier: "UTC")!),
]
print(String(data: try JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
