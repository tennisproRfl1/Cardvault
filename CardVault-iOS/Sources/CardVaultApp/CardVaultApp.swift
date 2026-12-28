import SwiftUI

@main
struct CardVaultApp: App {
    @StateObject private var collection = CollectionStore()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(collection)
                .preferredColorScheme(.light)
        }
    }
}
