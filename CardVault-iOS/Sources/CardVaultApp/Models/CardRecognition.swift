import CoreVideo
import Foundation

struct CardCandidate: Identifiable {
    let id: String
    let name: String
    let setName: String
    let collectorNumber: String
    let confidence: Double
}

protocol CardRecognitionEngine {
    // Implement with CardCorpus' local detector, image matcher, number reader and print verifier.
    // The pixel buffer is transient camera memory and must never be written to disk or uploaded.
    func recognize(_ pixelBuffer: CVPixelBuffer) async throws -> [CardCandidate]
}

enum RecognitionEngineState {
    case notIntegrated
    case ready
}
