import SwiftUI

struct ScanView: View {
    @StateObject private var camera = CameraService()

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            CameraPreview(session: camera.session).ignoresSafeArea()
            VStack(spacing: 0) {
                HStack {
                    Text("LIVE SCANNER").font(.caption.weight(.bold)).tracking(2)
                    Spacer()
                    Label("On-device", systemImage: "iphone").font(.caption.weight(.semibold))
                }.padding().background(.ultraThinMaterial)
                Spacer()
                RoundedRectangle(cornerRadius: 18).stroke(.white.opacity(0.9), style: StrokeStyle(lineWidth: 2, dash: [9, 6]))
                    .frame(width: 245, height: 340)
                    .overlay(alignment: .top) {
                        Text("CARD AREA").font(.caption2.weight(.bold)).tracking(1).padding(8)
                            .background(.black.opacity(0.55), in: Capsule()).offset(y: -18)
                    }
                Spacer()
                VStack(spacing: 8) {
                    Text(camera.guidance).font(.headline).multilineTextAlignment(.center)
                    Text("Live camera frames stay on this iPhone. Card identity matching is not enabled in this starter.")
                        .font(.caption).multilineTextAlignment(.center).foregroundStyle(.secondary)
                }
                .foregroundStyle(.primary).padding(16).frame(maxWidth: .infinity)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18)).padding()
            }
        }
        .navigationTitle("Scanner")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .onAppear { camera.start() }
        .onDisappear { camera.stop() }
    }
}
