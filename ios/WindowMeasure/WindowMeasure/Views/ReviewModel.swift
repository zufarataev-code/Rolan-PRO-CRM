import SwiftUI

/// Расчёт по снятой серии и правка рамок рукой.
@MainActor
final class ReviewModel: ObservableObject {
    let shoot: Shoot
    let source: ScaleSource
    let recess: Double
    @Published var panes: [Quad] = []
    @Published var reference: Quad?
    @Published var result: WindowResult?
    @Published var error: String?
    @Published var working = true
    @Published var snap = true { didSet { if snap != oldValue { measure() } } }
    private(set) var seconds: Double?
    private var turn = 0

    var gray: GrayImage { shoot.frames[0].gray }

    init(shoot: Shoot, source: ScaleSource, recess: Double) {
        self.shoot = shoot; self.source = source; self.recess = recess
        let f = shoot.frames[0], kind = source.reference
        Task {
            let found = await Task.detached(priority: .userInitiated) {
                PaneSelector.select(RectangleDetector.find(in: f.gray, up: f.upInImage), k: f.k, reference: kind)
            }.value
            panes = found.panes
            reference = found.reference
            measure()
        }
    }

    func measure() {
        turn += 1
        let mine = turn
        guard !panes.isEmpty else { result = nil; working = false; error = MeasureError.noPane.text; return }
        working = true
        let engine = MeasureEngine(glassRecess: recess, snapToEdges: snap)
        let frames = shoot.frames, kind = source.reference, ref = reference
        let up = frames[0].upInImage
        let quads = PaneSelector.sortForReading(panes.map { MeasureEngine.orderQuad($0.points, up: up) })
        Task {
            let r = await Task.detached(priority: .userInitiated) {
                Result { try engine.measure(frames: frames, panes: quads, reference: kind == nil ? nil : ref, kind: kind) }
            }.value
            guard mine == turn else { return }
            working = false
            switch r {
            case .success(let v):
                result = v.result; panes = v.quads; error = nil
                if let q = v.reference { reference = q }
                if seconds == nil { seconds = Date().timeIntervalSince(shoot.started) }
            case .failure(let e):
                result = nil
                error = (e as? MeasureError)?.text ?? "Размер не посчитался. Сними ещё раз."
            }
        }
    }

    /// Рамка по середине снимка, её ставят пальцем.
    private func middle(_ share: Double) -> Quad {
        let w = Double(gray.width), h = Double(gray.height), dx = w * share, dy = h * share
        let p = [Pt(w / 2 - dx, h / 2 - dy), Pt(w / 2 + dx, h / 2 - dy), Pt(w / 2 + dx, h / 2 + dy), Pt(w / 2 - dx, h / 2 + dy)]
        return MeasureEngine.orderQuad(p, up: shoot.frames[0].upInImage)
    }
    func addPane() { panes.append(middle(0.2)); result = nil; error = "Поставь углы новой рамки на края стекла." }
    func addReference() { reference = middle(0.06); result = nil; error = "Поставь жёлтую рамку точно по краям." }
    func removePane(_ i: Int) { if panes.indices.contains(i) { panes.remove(at: i); measure() } }
    func move(pane: Int?, corner: Int, to p: Pt) {
        func set(_ q: Quad) -> Quad { var a = q.points; a[corner] = p; return Quad(a) }
        if let i = pane { if panes.indices.contains(i) { panes[i] = set(panes[i]) } } else if let r = reference { reference = set(r) }
    }
}
