import ARKit
import SwiftUI

private struct CameraFeed: UIViewRepresentable {
    let session: ARSession
    func makeUIView(context: Context) -> ARSCNView {
        let v = ARSCNView()
        v.session = session
        v.automaticallyUpdatesLighting = false
        v.rendersContinuously = true
        return v
    }
    func updateUIView(_ v: ARSCNView, context: Context) {}
}

struct QuadShape: Shape {
    var points: [CGPoint]
    func path(in rect: CGRect) -> Path {
        var p = Path()
        guard points.count == 4 else { return p }
        p.addLines(points); p.closeSubpath()
        return p
    }
}

struct CameraView: View {
    let source: ScaleSource
    let done: (Shoot) -> Void
    @StateObject private var camera = CameraModel()
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    var body: some View {
        GeometryReader { geo in
            ZStack {
                CameraFeed(session: camera.session)
                ForEach(Array(camera.panes.enumerated()), id: \.offset) { _, q in
                    QuadShape(points: scaled(q, geo.size)).fill(Theme.pane.opacity(0.14))
                    QuadShape(points: scaled(q, geo.size)).stroke(Theme.pane, lineWidth: 3)
                }
                if let r = camera.reference { QuadShape(points: scaled(r, geo.size)).stroke(Theme.reference, lineWidth: 3) }
            }
            .onAppear { camera.viewport = geo.size }
        }
        .ignoresSafeArea()
        .overlay(alignment: .top) {
            HStack(alignment: .top) {
                Text(camera.failure ?? camera.hint)
                    .font(.headline).foregroundStyle(Theme.ink)
                    .padding(12).background(.white.opacity(0.94), in: RoundedRectangle(cornerRadius: 12))
                Spacer()
                Button { dismiss() } label: {
                    Image(systemName: "xmark").font(.headline).foregroundStyle(Theme.ink)
                        .frame(width: 46, height: 46).background(.white.opacity(0.94), in: Circle())
                }.accessibilityLabel("Закрыть камеру")
            }.padding()
        }
        .overlay(alignment: .bottom) {
            Group {
                if camera.failure != nil {
                    Button("Открыть Настройки") { openURL(URL(string: UIApplication.openSettingsURLString)!) }
                } else {
                    Button(camera.shooting ? "Держи ровно…" : "Снять окно") { camera.fire() }.disabled(camera.shooting)
                }
            }.buttonStyle(MainButton()).padding()
        }
        .onAppear { camera.kind = source.reference; camera.start() }
        .onDisappear { camera.stop() }
        .onChange(of: camera.shoot?.id) { _, _ in if let s = camera.shoot { camera.stop(); done(s) } }
    }
    private func scaled(_ q: [CGPoint], _ s: CGSize) -> [CGPoint] { q.map { CGPoint(x: $0.x * s.width, y: $0.y * s.height) } }
}
