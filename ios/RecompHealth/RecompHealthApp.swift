import SwiftUI
import UIKit

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_: UIApplication, didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        HealthSync.shared.registerBackgroundTasks()
        HealthSync.shared.startObserving()
        return true
    }
}

@main
struct RecompHealthApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

struct ContentView: View {
    @ObservedObject private var sync = HealthSync.shared
    @Environment(\.scenePhase) private var phase
    @State private var server = HealthSync.shared.server
    @State private var passphrase = Passphrase.load()
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://…workers.dev", text: $server)
                        .keyboardType(.URL)
                    SecureField("Sync passphrase", text: $passphrase)
                    Button("Connect") { run { await sync.connect(server: server, passphrase: passphrase) } }
                } header: {
                    Text("Same as Cloud sync in the gym app")
                } footer: {
                    if !passphrase.isEmpty && passphrase.count < 16 {
                        Text("Tip: use 16+ characters for a stronger passphrase. Your health numbers are encrypted before they leave this iPhone.")
                    } else {
                        Text("The passphrase stays on this iPhone. Your health numbers are encrypted before they are sent.")
                    }
                }
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()

                Section("Sync") {
                    LabeledContent("Last sync") {
                        if let date = sync.lastSync { Text(date, format: .dateTime.month().day().hour().minute()) } else { Text("Never") }
                    }
                    if !sync.server.isEmpty {
                        LabeledContent("Background sync") {
                            if !sync.backgroundRefreshAvailable {
                                Text("Off in Settings").foregroundStyle(.orange)
                            } else if sync.backgroundProblem != nil {
                                Text("Needs attention").foregroundStyle(.red)
                            } else if sync.backgroundReady {
                                Text("Active").foregroundStyle(.green)
                            } else {
                                Text("Starting…").foregroundStyle(.secondary)
                            }
                        }
                    }
                    Button("Sync now") { run { await sync.syncNow() } }
                    if !sync.backgroundRefreshAvailable {
                        Text("Turn on Background App Refresh for Recomp Health in iOS Settings → General → Background App Refresh so it can sync automatically.")
                            .foregroundStyle(.orange)
                    }
                    if let problem = sync.backgroundProblem {
                        Text("Automatic sync is off, so open this app to sync. (\(problem))").foregroundStyle(.red)
                    }
                    if !sync.status.isEmpty {
                        Text(sync.status).foregroundStyle(sync.failed ? .red : .secondary)
                    }
                }
            }
            .navigationTitle("Recomp Health")
            .disabled(busy)
            .overlay { if busy { ProgressView() } }
        }
        .onChange(of: phase, initial: true) { _, now in
            if now == .active {
                sync.refreshBackgroundStatus()
                if !sync.server.isEmpty {
                    sync.startObserving()
                    Task { await sync.syncNow() }
                }
            } else if now == .background {
                sync.scheduleBackgroundRefresh()
            }
        }
    }

    private func run(_ work: @escaping () async -> Void) {
        busy = true
        Task { await work(); busy = false }
    }
}
