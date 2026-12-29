import SwiftUI
import UniformTypeIdentifiers

struct ContentView: View {
    @EnvironmentObject private var collection: CollectionStore
    @State private var selectedTab = 0
    @State private var showingImporter = false
    @State private var importMessage: String?

    var body: some View {
        TabView(selection: $selectedTab) {
            NavigationStack {
                DashboardView(onScan: { selectedTab = 1 }, onImport: { showingImporter = true })
            }
            .tabItem { Label("Home", systemImage: "square.grid.2x2") }
            .tag(0)

            NavigationStack { ScanView() }
                .tabItem { Label("Scan", systemImage: "viewfinder") }
                .tag(1)

            NavigationStack { CollectionView() }
                .tabItem { Label("Collection", systemImage: "rectangle.stack") }
                .tag(2)

            NavigationStack {
                SettingsView(onImport: { showingImporter = true }, importMessage: importMessage)
            }
            .tabItem { Label("Settings", systemImage: "gearshape") }
            .tag(3)
        }
        .tint(Color(red: 0.20, green: 0.34, blue: 0.52))
        .fileImporter(isPresented: $showingImporter, allowedContentTypes: [.json], allowsMultipleSelection: false) { result in
            do {
                guard let url = try result.get().first else { return }
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                let data = try Data(contentsOf: url)
                let count = try collection.importCardVaultBackup(data)
                importMessage = "Imported \\(count) cards. Existing entries were kept."
            } catch {
                importMessage = "Import failed: \\(error.localizedDescription)"
            }
        }
        .alert("Collection backup", isPresented: Binding(
            get: { importMessage != nil },
            set: { if !$0 { importMessage = nil } }
        )) {
            Button("OK", role: .cancel) { importMessage = nil }
        } message: {
            Text(importMessage ?? "")
        }
    }
}

private struct DashboardView: View {
    @EnvironmentObject private var collection: CollectionStore
    let onScan: () -> Void
    let onImport: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("CARDTRELLIS").font(.caption.weight(.bold)).tracking(2).foregroundStyle(.secondary)
                        Text("Your collection, clearly organised.").font(.largeTitle.bold())
                    }
                    Spacer()
                    Image(systemName: "square.stack.3d.up.fill")
                        .font(.title).foregroundStyle(Color(red: 0.72, green: 0.56, blue: 0.27))
                }
                HStack(spacing: 12) {
                    metric("Cards", value: "\\(collection.cards.reduce(0) { $0 + ($1.quantity ?? 1) })", icon: "rectangle.stack")
                    metric("Entries", value: "\\(collection.cards.count)", icon: "square.grid.2x2")
                }
                Button(action: onScan) {
                    Label("Start live scanner", systemImage: "viewfinder")
                        .font(.headline).frame(maxWidth: .infinity).padding()
                        .background(Color(red: 0.13, green: 0.20, blue: 0.30))
                        .foregroundStyle(.white).clipShape(RoundedRectangle(cornerRadius: 16))
                }
                VStack(alignment: .leading, spacing: 8) {
                    Text("Recognition status").font(.headline)
                    Text("The native camera and local card-boundary detection are being set up. The visual card-identification model is not connected yet; CardTrellis will not guess a card's identity.")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                .padding().background(.thinMaterial).clipShape(RoundedRectangle(cornerRadius: 16))
                if collection.cards.isEmpty {
                    ContentUnavailableView("Your collection starts here", systemImage: "rectangle.stack", description: Text("Scan cards when visual recognition is connected, or import a backup from the previous CardVault website."))
                    Button("Import existing CardVault backup", action: onImport).buttonStyle(.bordered)
                } else {
                    Text("Recently added").font(.headline)
                    ForEach(collection.cards.prefix(5)) { card in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(card.name ?? "Unnamed card").font(.headline)
                                Text([card.setName, card.localId].compactMap { $0 }.joined(separator: " · "))
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text("×\\(card.quantity ?? 1)").font(.subheadline.weight(.semibold))
                        }.padding(.vertical, 5)
                    }
                }
            }.padding()
        }
        .navigationBarHidden(true)
    }

    private func metric(_ title: String, value: String, icon: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Image(systemName: icon).foregroundStyle(.secondary)
            Text(value).font(.title.bold().monospacedDigit())
            Text(title).font(.caption).foregroundStyle(.secondary)
        }.frame(maxWidth: .infinity, alignment: .leading).padding()
            .background(.thinMaterial).clipShape(RoundedRectangle(cornerRadius: 16))
    }
}

private struct CollectionView: View {
    @EnvironmentObject private var collection: CollectionStore
    var body: some View {
        List {
            if collection.cards.isEmpty {
                ContentUnavailableView("No cards yet", systemImage: "rectangle.stack")
            }
            ForEach(collection.cards) { card in
                VStack(alignment: .leading, spacing: 4) {
                    Text(card.name ?? "Unnamed card").font(.headline)
                    Text([card.setName, card.localId, card.condition].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
        }.navigationTitle("Collection")
    }
}

private struct SettingsView: View {
    let onImport: () -> Void
    let importMessage: String?
    var body: some View {
        Form {
            Section("Collection") {
                Button("Import previous CardVault JSON backup", action: onImport)
                Text("The previous website stores its collection in Safari. Export a JSON backup there before moving to this native app.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Privacy") {
                Label("Camera frames are processed on this device", systemImage: "iphone")
                Text("The current starter does not upload camera frames. Online catalogue and price lookups, when added, are separate network requests.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Recognition") {
                Text("The local visual recognition model is not integrated in this starter build yet.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Credits") {
                Link("CardCorpus card data and documentation", destination: URL(string: "https://www.cardcorpus.com/docs")!)
            }
        }.navigationTitle("Settings")
    }
}
