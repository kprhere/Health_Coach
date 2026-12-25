import Foundation
import HealthKit
import Security

enum SyncError: LocalizedError {
    case notSetUp, badServer, noBackup, wrongPassphrase, server(Int), noHealthData, locked

    var errorDescription: String? {
        switch self {
        case .notSetUp: "Enter your sync URL and passphrase first."
        case .badServer: "The sync URL must be a plain https:// address."
        case .noBackup: "No backup found for this passphrase. Check it, and make sure cloud sync works in the gym app."
        case .wrongPassphrase: "The passphrase does not open your backup."
        case .server(let code): "The sync server answered with error \(code)."
        case .noHealthData: "Apple Health returned nothing. In the Health app, tap your picture, Apps, Recomp Health, and turn everything on."
        case .locked: "Health data is locked. Unlock the iPhone and try again."
        }
    }
}

// The passphrase, in the Keychain. Readable after the first unlock, so that
// background syncs work, and never copied to another device.
enum Passphrase {
    private static let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "RecompHealth", kSecAttrAccount: "sync-passphrase",
    ]

    static func load() -> String {
        var item: CFTypeRef?
        let find = query.merging([kSecReturnData: true]) { $1 }
        guard SecItemCopyMatching(find as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return "" }
        return String(decoding: data, as: UTF8.self)
    }

    static func save(_ value: String) throws {
        let attributes: [CFString: Any] = [
            kSecValueData: Data(value.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            let add = query.merging(attributes) { $1 }
            status = SecItemAdd(add as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
    }
}

@MainActor
final class HealthSync: ObservableObject {
    static let shared = HealthSync()

    @Published private(set) var status = ""
    @Published private(set) var failed = false
    // Kept apart from status, which every successful sync clears.
    @Published private(set) var backgroundProblem: String?
    @Published private(set) var lastSync = UserDefaults.standard.object(forKey: "lastSync") as? Date

    var server: String { UserDefaults.standard.string(forKey: "server") ?? "" }

    private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
        func urlSession(_: URLSession, task _: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse,
                        newRequest _: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private let store = HKHealthStore()
    private let sessionDelegate = NoRedirectDelegate()
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 30
        return URLSession(configuration: config, delegate: sessionDelegate, delegateQueue: nil)
    }()
    private var running: Task<Void, Error>?
    private var observing = false
    private var cachedV2: (passphrase: String, secrets: SyncSecrets)?

    // Name in the web app, HealthKit type, unit, and whether it adds up in a day.
    private static let quantities: [(name: String, type: HKQuantityType, unit: HKUnit, isTotal: Bool)] = [
        ("steps", HKQuantityType(.stepCount), .count(), true),
        ("active", HKQuantityType(.activeEnergyBurned), .kilocalorie(), true),
        ("basal", HKQuantityType(.basalEnergyBurned), .kilocalorie(), true),
        ("rhr", HKQuantityType(.restingHeartRate), .count().unitDivided(by: .minute()), false),
        ("hrv", HKQuantityType(.heartRateVariabilitySDNN), .secondUnit(with: .milli), false),
    ]
    private static let sleepType = HKCategoryType(.sleepAnalysis)
    private static let allTypes: [HKSampleType] = quantities.map(\.type) + [sleepType]

    // MARK: Setup

    private nonisolated static func deriveV2(_ passphrase: String) async throws -> SyncSecrets {
        try await Task.detached(priority: .userInitiated) { try SyncSecrets(passphrase: passphrase) }.value
    }

    private nonisolated static func deriveV1(_ passphrase: String) async throws -> LegacySyncSecrets {
        try await Task.detached(priority: .userInitiated) { try LegacySyncSecrets(passphrase: passphrase) }.value
    }

    private func secretsV2(for passphrase: String) async throws -> SyncSecrets {
        if let cached = cachedV2, cached.passphrase == passphrase { return cached.secrets }
        let derived = try await Self.deriveV2(passphrase)
        cachedV2 = (passphrase, derived)
        return derived
    }

    // Checks the passphrase against the real backup (v2 first, legacy v1 fallback)
    // before saving anything: a typo would otherwise upload to an address the gym app never reads.
    func connect(server: String, passphrase: String) async {
        await report {
            let cleanServer = server.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleanServer.isEmpty, !passphrase.isEmpty else { throw SyncError.notSetUp }
            let secrets = try await self.secretsV2(for: passphrase)
            guard let url = secrets.backupURL(server: cleanServer) else { throw SyncError.badServer }
            let (data, response) = try await self.session.data(for: URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
            try Self.check(response)
            if let cipher = try JSONDecoder().decode(Backup.self, from: data).cipher {
                guard secrets.canDecrypt(cipher) else { throw SyncError.wrongPassphrase }
            } else {
                let legacy = try await Self.deriveV1(passphrase)
                guard let legacyURL = legacy.backupURL(server: cleanServer) else { throw SyncError.badServer }
                let (legacyData, legacyResponse) = try await self.session.data(for: URLRequest(url: legacyURL, cachePolicy: .reloadIgnoringLocalCacheData))
                try Self.check(legacyResponse)
                guard let legacyCipher = try JSONDecoder().decode(Backup.self, from: legacyData).cipher else { throw SyncError.noBackup }
                guard legacy.canDecrypt(legacyCipher) else { throw SyncError.wrongPassphrase }
            }

            try await self.store.requestAuthorization(toShare: [], read: Set(Self.allTypes))
            // Finish any old upload before replacing its credentials and receipts.
            // The task clears running before it completes, including on failure.
            while let upload = self.running { _ = await upload.result }
            try Passphrase.save(passphrase)
            UserDefaults.standard.set(cleanServer, forKey: "server")
            UserDefaults.standard.removeObject(forKey: "sent")
            UserDefaults.standard.removeObject(forKey: "sentV2")
            self.lastSync = nil
            UserDefaults.standard.removeObject(forKey: "lastSync")
            self.startObserving()
            try await self.sync()
        }
    }

    func syncNow() async { await report { try await self.sync() } }

    // Must run on every launch, including launches iOS makes in the background.
    func startObserving() {
        guard !observing, HKHealthStore.isHealthDataAvailable(), !server.isEmpty else { return }
        observing = true
        backgroundProblem = nil
        for type in Self.allTypes {
            store.execute(HKObserverQuery(sampleType: type, predicate: nil) { _, done, error in
                Task { @MainActor in
                    if error == nil { await HealthSync.shared.syncNow() }
                    done() // on every path, or iOS stops waking the app
                }
            })
            store.enableBackgroundDelivery(for: type, frequency: .hourly) { ok, error in
                guard !ok else { return }
                Task { @MainActor in
                    HealthSync.shared.backgroundProblem = error?.localizedDescription ?? "unknown reason"
                }
            }
        }
    }

    private func report(_ work: @escaping () async throws -> Void) async {
        do {
            try await work()
            show("", failed: false)
        } catch let error as SyncError {
            show(error.localizedDescription, failed: true)
        } catch is URLError {
            show("Could not reach the sync server. Check your connection and try again.", failed: true)
        } catch {
            show("Sync failed. Check your settings and try again.", failed: true)
        }
    }

    private func show(_ message: String, failed: Bool) {
        status = message
        self.failed = failed
    }

    // MARK: Sync

    // Several observers fire together; they share one run.
    private func sync() async throws {
        if let running { return try await running.value }
        let task = Task {
            defer { self.running = nil }
            try await self.upload()
        }
        running = task
        try await task.value
    }

    private func upload() async throws {
        let server = self.server
        let passphrase = Passphrase.load()
        guard !server.isEmpty, !passphrase.isEmpty else { throw SyncError.notSetUp }
        let secrets = try await self.secretsV2(for: passphrase)
        let days = try await readDays()
        guard !days.isEmpty else { throw SyncError.noHealthData }

        var sent = UserDefaults.standard.dictionary(forKey: "sentV2") as? [String: String] ?? [:]
        for (day, values) in days {
            let text = HealthPayload.text(day: day, values: values)
            let receipt = secrets.fingerprint(text)
            guard sent[day] != receipt else { continue }
            guard let url = secrets.healthURL(server: server, day: day) else { throw SyncError.badServer }
            var request = URLRequest(url: url)
            request.httpMethod = "PUT"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(Backup(cipher: secrets.encrypt(text, day: day)))
            let (_, response) = try await self.session.data(for: request)
            try Self.check(response)
            sent[day] = receipt
            UserDefaults.standard.set(sent.filter { days[$0.key] != nil }, forKey: "sentV2")
        }
        UserDefaults.standard.removeObject(forKey: "sent")
        lastSync = Date()
        UserDefaults.standard.set(lastSync, forKey: "lastSync")
    }

    private struct Backup: Codable { var cipher: String? }

    private static func check(_ response: URLResponse) throws {
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw SyncError.server(code) }
    }

    // MARK: Apple Health

    // The last 7 days, as the web app collects. Days without data are left out.
    private func readDays() async throws -> [String: [String: Double]] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        guard let first = calendar.date(byAdding: .day, value: -6, to: today),
              let end = calendar.date(byAdding: .day, value: 1, to: today) else { return [:] }
        var days: [String: [String: Double]] = [:]
        do {
            for item in Self.quantities {
                // Statistics merge iPhone and Watch, so nothing is counted twice.
                let query = HKStatisticsCollectionQueryDescriptor(
                    predicate: .quantitySample(type: item.type, predicate: HKQuery.predicateForSamples(withStart: first, end: end)),
                    options: item.isTotal ? .cumulativeSum : .discreteAverage,
                    anchorDate: first, intervalComponents: DateComponents(day: 1))
                try await query.result(for: store).enumerateStatistics(from: first, to: end) { stats, _ in
                    guard let quantity = item.isTotal ? stats.sumQuantity() : stats.averageQuantity() else { return }
                    days[HealthPayload.dayKey(stats.startDate), default: [:]][item.name] = quantity.doubleValue(for: item.unit)
                }
            }
            for (day, hours) in try await sleepHours(from: first, to: end, calendar) {
                days[day, default: [:]]["sleep"] = hours
            }
        } catch let error as HKError where error.code == .errorDatabaseInaccessible {
            throw SyncError.locked
        }
        return days
    }

    // Sleep belongs to the day you wake up: 6 pm the evening before to 6 pm.
    private func sleepHours(from first: Date, to end: Date, _ calendar: Calendar) async throws -> [String: Double] {
        guard let start = calendar.date(byAdding: .hour, value: -6, to: first) else { return [:] }
        let samples = try await HKSampleQueryDescriptor(
            predicates: [.categorySample(type: Self.sleepType, predicate: HKQuery.predicateForSamples(withStart: start, end: end))],
            sortDescriptors: []).result(for: store)
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        let intervals = samples.filter { asleep.contains($0.value) }.map { ($0.startDate, $0.endDate) }
        return HealthPayload.sleepByDay(intervals, first: first, end: end, calendar: calendar)
    }
}
