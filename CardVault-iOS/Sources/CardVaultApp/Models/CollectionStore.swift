import Foundation
import Combine

struct CollectionCard: Codable, Identifiable {
    var key: String?
    var cardID: String?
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

    enum CodingKeys: String, CodingKey {
        case key, name, localId, setName, rarity, illustrator, image, price, quantity, variant, condition, addedAt
        case cardID = "id"
    }

    var id: String { key ?? cardID ?? UUID().uuidString }
    var stableID: String { id }
}

@MainActor
final class CollectionStore: ObservableObject {
    @Published private(set) var cards: [CollectionCard] = []
    private let storageKey = "cardvault_native_collection"

    init() {
        guard let data = UserDefaults.standard.data(forKey: storageKey),
              let saved = try? JSONDecoder().decode([CollectionCard].self, from: data) else { return }
        cards = saved
    }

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
        persist()
        return incoming.count
    }

    private func persist() {
        guard let data = try? JSONEncoder().encode(cards) else { return }
        UserDefaults.standard.set(data, forKey: storageKey)
    }

    enum ImportError: LocalizedError {
        case invalidFormat
        var errorDescription: String? { "This file is not a CardVault JSON backup with a collection array." }
    }
}
