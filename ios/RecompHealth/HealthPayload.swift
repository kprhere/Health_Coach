// Encryption and formatting shared with the web app. No HealthKit or UI here,
// so tests/ios-health.test.mjs can compile it and check it against src/sync.js
// and src/healthPull.js. Change those files and this one together.
import CommonCrypto
import CryptoKit
import Foundation

private func pbkdf2Key(passphrase: String, salt: String, iterations: UInt32) throws -> SymmetricKey {
    var password = Array(passphrase.utf8).map { CChar(bitPattern: $0) }
    let saltBytes = Array(salt.utf8)
    var derived = [UInt8](repeating: 0, count: 32)
    defer {
        password.withUnsafeMutableBytes { if let ptr = $0.baseAddress { _ = memset_s(ptr, $0.count, 0, $0.count) } }
        derived.withUnsafeMutableBytes { if let ptr = $0.baseAddress { _ = memset_s(ptr, $0.count, 0, $0.count) } }
    }
    let status = CCKeyDerivationPBKDF(
        CCPBKDFAlgorithm(kCCPBKDF2), password, password.count, saltBytes, saltBytes.count,
        CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), iterations, &derived, derived.count)
    guard status == kCCSuccess else { throw CocoaError(.coderInvalidValue) }
    return SymmetricKey(data: derived)
}

func makeSyncURL(server: String, id: String) -> URL? {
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

// Hardened v2 sync secrets: PBKDF2-HMAC-SHA256 (600,000 iterations) master key
// expanded with HKDF-SHA256 into independent IDs, AES-GCM keys, and receipt key.
struct SyncSecrets: Sendable {
    static let prefix = "v2."
    let backupID: String
    let healthID: String
    private let backupKey: SymmetricKey
    private let healthKey: SymmetricKey
    private let receiptKey: SymmetricKey

    init(passphrase: String) throws {
        let master = try pbkdf2Key(passphrase: passphrase, salt: "acp-sync-master|v2", iterations: 600_000)
        let hkdfSalt = Data("acp-hkdf|v2".utf8)
        func derive(_ info: String, bytes: Int = 32) -> SymmetricKey {
            HKDF<SHA256>.deriveKey(
                inputKeyMaterial: master, salt: hkdfSalt,
                info: Data(info.utf8), outputByteCount: bytes)
        }
        func deriveID(_ info: String) -> String {
            let idKey = derive(info, bytes: 20)
            let hex = idKey.withUnsafeBytes { $0.map { String(format: "%02x", $0) }.joined() }
            return "v2-\(hex)"
        }
        backupID = deriveID("backup-id")
        healthID = deriveID("health-id")
        backupKey = derive("backup-enc")
        healthKey = derive("health-enc")
        receiptKey = derive("health-receipt")
    }

    func backupURL(server: String) -> URL? { makeSyncURL(server: server, id: backupID) }
    func healthURL(server: String, day: String) -> URL? { makeSyncURL(server: server, id: "\(healthID)-\(day)") }

    func backupAAD() -> Data { Data("acp-backup|v2|\(backupID)".utf8) }
    func healthAAD(day: String) -> Data { Data("acp-health|v2|\(healthID)|\(day)".utf8) }

    // Cache only a keyed receipt. Daily measurements stay out of preferences.
    func fingerprint(_ text: String) -> String {
        let tag = HMAC<SHA256>.authenticationCode(for: Data("health-receipt|\(text)".utf8), using: receiptKey)
        return Data(tag).base64EncodedString()
    }

    // "v2." + base64(iv + ciphertext + tag) of the JSON string, bound to healthID + day via AAD.
    func encrypt(_ text: String, day: String) throws -> String {
        let box = try AES.GCM.seal(JSONEncoder().encode(text), using: healthKey, authenticating: healthAAD(day: day))
        guard let combined = box.combined else { throw CocoaError(.coderInvalidValue) }
        return Self.prefix + combined.base64EncodedString()
    }

    func canDecrypt(_ cipher: String) -> Bool {
        guard cipher.hasPrefix(Self.prefix),
              let data = Data(base64Encoded: String(cipher.dropFirst(Self.prefix.count))),
              let box = try? AES.GCM.SealedBox(combined: data) else { return false }
        return (try? AES.GCM.open(box, using: backupKey, authenticating: backupAAD())) != nil
    }
}

// Legacy v1 read-only verifier used during Connect when an account's backup
// has not yet been upgraded from v1 to v2 by the web app.
struct LegacySyncSecrets: Sendable {
    let backupID: String
    private let key: SymmetricKey

    init(passphrase: String) throws {
        let hash = SHA256.hash(data: Data("\(passphrase)|acp-sync-id|v1".utf8))
        backupID = String(hash.map { String(format: "%02x", $0) }.joined().prefix(40))
        key = try pbkdf2Key(passphrase: passphrase, salt: "acp-sync-enc|v1", iterations: 120_000)
    }

    func backupURL(server: String) -> URL? { makeSyncURL(server: server, id: backupID) }

    func canDecrypt(_ cipher: String) -> Bool {
        guard !cipher.hasPrefix(SyncSecrets.prefix),
              let data = Data(base64Encoded: cipher),
              let box = try? AES.GCM.SealedBox(combined: data) else { return false }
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
