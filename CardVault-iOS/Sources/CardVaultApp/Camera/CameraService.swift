import AVFoundation
import Combine
import Vision

@MainActor
final class CameraService: NSObject, ObservableObject {
    @Published private(set) var guidance = "Starting camera…"
    @Published private(set) var cardBounds: CGRect?
    @Published private(set) var cameraReady = false

    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "com.cardvault.camera")
    private let videoOutput = AVCaptureVideoDataOutput()
    private var configured = false
    private var lastAnalysis = Date.distantPast

    func start() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: configureAndStart()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                Task { @MainActor in
                    guard let self else { return }
                    if granted { self.configureAndStart() }
                    else { self.guidance = "Camera access is disabled. Allow it in Settings." }
                }
            }
        default:
            guidance = "Camera access is disabled. Allow it in Settings."
        }
    }

    func stop() {
        queue.async { [session] in if session.isRunning { session.stopRunning() } }
        cameraReady = false
    }

    private func configureAndStart() {
        queue.async { [weak self] in
            guard let self else { return }
            if !self.configured {
                self.session.beginConfiguration()
                self.session.sessionPreset = .high
                guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                      let input = try? AVCaptureDeviceInput(device: camera),
                      self.session.canAddInput(input) else {
                    self.session.commitConfiguration()
                    Task { @MainActor in self.guidance = "The rear camera is unavailable." }
                    return
                }
                self.session.addInput(input)
                self.videoOutput.alwaysDiscardsLateVideoFrames = true
                self.videoOutput.videoSettings = [
                    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
                ]
                self.videoOutput.setSampleBufferDelegate(self, queue: self.queue)
                if self.session.canAddOutput(self.videoOutput) {
                    self.session.addOutput(self.videoOutput)
                } else {
                    self.session.commitConfiguration()
                    Task { @MainActor in self.guidance = "Could not configure live camera analysis." }
                    return
                }
                self.session.commitConfiguration()
                self.configured = true
            }
            if !self.session.isRunning { self.session.startRunning() }
            Task { @MainActor in
                self.cameraReady = true
                self.guidance = "Place one card fully inside the view."
            }
        }
    }

    // This detects card-shaped rectangles only. It does not identify Pokémon artwork.
    private func analyse(_ pixelBuffer: CVPixelBuffer) {
        let now = Date()
        guard now.timeIntervalSince(lastAnalysis) > 0.5 else { return }
        lastAnalysis = now
        let request = VNDetectRectanglesRequest()
        request.minimumConfidence = 0.55
        request.minimumSize = 0.12
        request.maximumObservations = 1
        request.minimumAspectRatio = 0.52
        request.maximumAspectRatio = 0.86
        do {
            try VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: .right).perform([request])
            let box = request.results?.first?.boundingBox
            Task { @MainActor in
                self.cardBounds = box
                guard let box else {
                    self.guidance = "Move a single card into the camera view."
                    return
                }
                if box.width < 0.23 {
                    self.guidance = "Card found — move a little closer."
                } else if box.width > 0.78 {
                    self.guidance = "Card found — move a little farther away."
                } else {
                    self.guidance = "Card edges found. Visual identification model not connected yet."
                }
            }
        } catch {
            Task { @MainActor in self.guidance = "Camera analysis is temporarily unavailable." }
        }
    }
}

extension CameraService: AVCaptureVideoDataOutputSampleBufferDelegate {
    nonisolated func captureOutput(
        _ output: AVCaptureOutput,
        didOutput sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        Task { @MainActor [weak self] in self?.analyse(pixelBuffer) }
    }
}
