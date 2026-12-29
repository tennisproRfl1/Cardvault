import SwiftUI

@main
struct CardTrellisApp: App {
    @StateObject private var collection = CollectionStore()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(collection)
                .preferredColorScheme(.light)
        }
    }
}
