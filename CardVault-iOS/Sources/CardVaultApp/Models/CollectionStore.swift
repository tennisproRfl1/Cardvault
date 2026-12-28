import Foundation
import Combine

struct CollectionCard: Codable, Identifiable {
    var key: String?
    var id: String?
    var name: String?
    var localId: String?
    var setName: String?
    var rarity: String?
    var illustrator: String?
    var image: String?
    var price: Double?
    var quantity: Int?
    var variant: String?
    var condition: String?
    var addedAt: String?

    var stableID: String { key ?? id ?? UUID().uuidString }
    var identifiableID: String { stableID }
}

extension CollectionCard {
    var displayID: String { identifiableID }
}

@MainActor
final class CollectionStore: ObservableObject {
    @Published private(set) var cards: [CollectionCard] = []
    private let storageKey = "cardvault_collection"

    func importCardVaultBackup(_ data: Data) throws -> Int {
        let root = try JSONSerialization.jsonObject(with: data)
        guard let object = root as? [String: Any],
              let rows = object["collection"] as? [[String: Any]] else {
            throw ImportError.invalidFormat
        }
        let payload = try JSONSerialization.data(withJSONObject: rows)
        let incoming = try JSONDecoder().decode([CollectionCard].self, from: payload)
        var merged = Dictionary(uniqueKeysWithValues: cards.map { ($0.stableID, $0) })
        for card in incoming { merged[card.stableID] = card }
        cards = Array(merged.values)
        return incoming.count
    }

    enum ImportError: LocalizedError {
        case invalidFormat
        var errorDescription: String? { "This file is not a CardVault JSON backup with a collection array." }
    }
}
