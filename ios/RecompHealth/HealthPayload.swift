// Encryption and formatting shared with the web app. No HealthKit or UI here,
// so tests/ios-health.test.mjs can compile it and check it against src/sync.js
// and src/healthPull.js. Change those files and this one together.
import CommonCrypto
import CryptoKit
import Foundation

struct SyncSecrets {
    let backupID: String
    let healthID: String
    private let key: SymmetricKey

    init(passphrase: String) throws {
        func id(_ purpose: String) -> String {
            let hash = SHA256.hash(data: Data("\(passphrase)|\(purpose)|v1".utf8))
            return String(hash.map { String(format: "%02x", $0) }.joined().prefix(40))
        }
        backupID = id("acp-sync-id")
        healthID = id("acp-health-id")

        let password = Array(passphrase.utf8).map { CChar(bitPattern: $0) }
        let salt = Array("acp-sync-enc|v1".utf8)
        var derived = [UInt8](repeating: 0, count: 32)
        defer { derived.withUnsafeMutableBytes { if let ptr = $0.baseAddress { _ = memset_s(ptr, $0.count, 0, $0.count) } } }
        let status = CCKeyDerivationPBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2), password, password.count, salt, salt.count,
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 120_000, &derived, derived.count)
        guard status == kCCSuccess else { throw CocoaError(.coderInvalidValue) }
        key = SymmetricKey(data: derived)
    }

    func backupURL(server: String) -> URL? { url(server, backupID) }

    // Cache only a keyed receipt. Daily measurements stay out of preferences.
    func fingerprint(_ text: String) -> String {
        let tag = HMAC<SHA256>.authenticationCode(for: Data("health-receipt|\(text)".utf8), using: key)
        return Data(tag).base64EncodedString()
    }
    func healthURL(server: String, day: String) -> URL? { url(server, "\(healthID)-\(day)") }

    private func url(_ server: String, _ id: String) -> URL? {
        var base = server.trimmingCharacters(in: .whitespacesAndNewlines)
        while base.hasSuffix("/") { base.removeLast() }
        guard var parts = URLComponents(string: base),
              parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil else { return nil }
        parts.scheme = "https"
        parts.path = "\(parts.path)/sync/\(id)"
        return parts.url
    }

    // base64(iv + ciphertext + tag) of the JSON string, as decryptJSON expects.
    func encrypt(_ text: String) throws -> String {
        let box = try AES.GCM.seal(JSONEncoder().encode(text), using: key)
        guard let combined = box.combined else { throw CocoaError(.coderInvalidValue) }
        return combined.base64EncodedString()
    }

    func canDecrypt(_ cipher: String) -> Bool {
        guard let data = Data(base64Encoded: cipher), let box = try? AES.GCM.SealedBox(combined: data) else { return false }
        return (try? AES.GCM.open(box, using: key)) != nil
    }
}

enum HealthPayload {
    static func dayKey(_ date: Date, timeZone: TimeZone = .current) -> String {
        let format = DateFormatter()
        format.calendar = Calendar(identifier: .gregorian)
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = timeZone
        format.dateFormat = "yyyy-MM-dd"
        return format.string(from: date)
    }

    // Names are the web app's HEALTH_PARAM_MAP keys. A value that is missing
    // here is left out, never sent as 0. Sorted, so equal totals give equal text.
    static func text(day: String, values: [String: Double]) -> String {
        let pairs = values.filter { $0.value.isFinite }.sorted { $0.key < $1.key }.map { name, value -> String in
            let rounded = (value * 10).rounded() / 10
            let whole = rounded == rounded.rounded()
            return "\(name)=" + String(format: whole ? "%.0f" : "%.1f", locale: Locale(identifier: "en_US_POSIX"), rounded)
        }
        return (["date=\(day)"] + pairs).joined(separator: "&")
    }

    // Each wake date covers 6 pm the previous evening through 6 pm local time.
    // Clip before merging so samples crossing the cutoff cannot overlap twice.
    static func sleepByDay(_ intervals: [(Date, Date)], first: Date, end: Date,
                           calendar: Calendar) -> [String: Double] {
        var result: [String: Double] = [:]
        var day = first
        while day < end {
            guard let stop = calendar.date(bySettingHour: 18, minute: 0, second: 0, of: day),
                  let start = calendar.date(byAdding: .day, value: -1, to: stop),
                  let tomorrow = calendar.date(byAdding: .day, value: 1, to: day) else { break }
            let hours = unionHours(intervals.compactMap { from, to in
                guard to > start, from < stop, to > from else { return nil }
                return (max(from, start), min(to, stop))
            })
            if hours > 0 { result[dayKey(day, timeZone: calendar.timeZone)] = hours }
            day = tomorrow
        }
        return result
    }

    // Watch and iPhone can both record the same sleep; count each hour once.
    static func unionHours(_ intervals: [(Date, Date)]) -> Double {
        var total: TimeInterval = 0
        var end = Date.distantPast
        for (start, stop) in intervals.sorted(by: { $0.0 < $1.0 }) where stop > end {
            total += stop.timeIntervalSince(max(start, end))
            end = stop
        }
        return total / 3600
    }
}
