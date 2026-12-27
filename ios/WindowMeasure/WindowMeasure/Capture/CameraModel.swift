import ARKit
import Combine
import SwiftUI

/// Камера: показывает найденные стёкла вживую и снимает серию кадров.
final class CameraModel: NSObject, ObservableObject, ARSessionDelegate {
    static var hasLidar: Bool { ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) }

    @Published var panes: [[CGPoint]] = []      // доли экрана
    @Published var reference: [CGPoint]?
    @Published var hint = "Встань напротив окна, чтобы оно вошло целиком"
    @Published var failure: String?
    @Published var shooting = false
    @Published var shoot: Shoot?

    let session = ARSession()
    var kind: Reference?
    var viewport = CGSize(width: 390, height: 844)
    private let opened = Date()
    private let work = DispatchQueue(label: "measure.detect", qos: .userInitiated)
    private let feed = DispatchQueue(label: "measure.frames", qos: .userInitiated)
    // Ниже всё трогает только очередь feed.
    private var busy = false
    private var lastDetect: TimeInterval = 0
    private var lastShot: TimeInterval = 0
    private var wanted = 0
    private var taken: [(frame: Frame, sharp: Double)] = []
    private var bestPhoto: (UIImage, Double)?

    func start() {
        guard ARWorldTrackingConfiguration.isSupported else { failure = "Этот телефон не поддерживает замер камерой."; return }
        session.delegate = self
        session.delegateQueue = feed
        let c = ARWorldTrackingConfiguration()
        c.worldAlignment = .gravity
        c.isAutoFocusEnabled = true
        if Self.hasLidar { c.frameSemantics.insert(.sceneDepth) }
        session.run(c, options: [.resetTracking, .removeExistingAnchors])
    }
    func stop() { session.pause() }

    func fire() {
        shooting = true
        feed.async { self.taken = []; self.bestPhoto = nil; self.lastShot = 0; self.wanted = 10 }
    }

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        if wanted > 0 {
            guard frame.timestamp - lastShot > 0.09, let f = Frame(frame, withDepth: true) else { return }
            lastShot = frame.timestamp
            let s = f.gray.sharpness
            taken.append((f, s))
            if bestPhoto == nil || s > bestPhoto!.1, let p = Photo.upright(frame.capturedImage) { bestPhoto = (p, s) }
            wanted -= 1
            if wanted == 0 { finish() }
            return
        }
        guard !busy, frame.timestamp - lastDetect > 0.25, let f = Frame(frame, withDepth: false) else { return }
        busy = true
        lastDetect = frame.timestamp
        let kind = self.kind, size = viewport
        let toView = frame.displayTransform(for: .portrait, viewportSize: size)
        let slow: Bool
        if case .limited(.excessiveMotion) = frame.camera.trackingState { slow = true } else { slow = false }
        work.async { [weak self] in
            let found = WindowFinder.find(in: f, reference: kind, quick: true)
            let w = Double(f.gray.width), h = Double(f.gray.height)
            func view(_ q: Quad) -> [CGPoint] { q.points.map { CGPoint(x: $0.x / w, y: $0.y / h).applying(toView) } }
            let panes = found.panes.map(view), ref = found.reference.map(view)
            DispatchQueue.main.async {
                guard let self else { return }
                self.panes = panes
                self.reference = ref
                self.hint = Self.advice(panes: panes.count, reference: ref != nil, kind: kind, slow: slow)
            }
            self?.feed.async { self?.busy = false }
        }
    }

    private static func advice(panes: Int, reference: Bool, kind: Reference?, slow: Bool) -> String {
        if slow { return "Держи телефон спокойнее" }
        if panes == 0 { return "Встань напротив окна, чтобы оно вошло целиком" }
        if let kind, !reference { return kind == .card ? "Стекло вижу. Карту найду на снимке или обведёшь сам" : "Стекло вижу. Лист найду на снимке или обведёшь сам" }
        return "Вижу стёкол: \(panes). Можно снимать"
    }

    private func finish() {
        guard let photo = bestPhoto?.0, let i = taken.indices.max(by: { taken[$0].sharp < taken[$1].sharp }) else { return }
        var frames = taken.map(\.frame)
        frames.insert(frames.remove(at: i), at: 0)
        taken = []; bestPhoto = nil
        let s = Shoot(frames: frames, photo: photo, started: opened)
        DispatchQueue.main.async { self.shooting = false; self.shoot = s }
    }

    func session(_ session: ARSession, didFailWithError error: Error) {
        let denied = (error as? ARError)?.code == .cameraUnauthorized
        DispatchQueue.main.async {
            self.failure = denied ? "Нет доступа к камере. Открой Настройки, найди «Замер» и включи камеру." : "Камера остановилась: \(error.localizedDescription)"
        }
    }
}
