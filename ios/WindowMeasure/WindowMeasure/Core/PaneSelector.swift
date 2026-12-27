import Foundation

/// Разбирает прямоугольники, которые нашла камера: где стёкла, где карта, а где рама и вид за окном.
public enum PaneSelector {
    public struct Selection: Equatable, Sendable {
        public var panes: [Quad]
        public var reference: Quad?
    }

    public static func select(_ found: [Quad], k: Intrinsics, reference kind: Reference?) -> Selection {
        var quads: [Quad] = []
        // Повторы одного и того же прямоугольника.
        for q in found.sorted(by: { $0.area > $1.area }) where q.isConvex && q.minSide > 14 {
            let size = q.area.squareRoot()
            if quads.contains(where: { $0.center.distance(to: q.center) < 0.03 * size && q.area / $0.area > 0.93 }) { continue }
            quads.append(q)
        }
        func inside(_ b: Quad, _ a: Quad) -> Bool { a.area > b.area && b.points.allSatisfy { a.contains($0) } }

        var reference: Quad?
        if let kind {
            let want = kind.size.long / kind.size.short
            var bestErr = 0.09
            for q in quads {
                let hosts = quads.filter { inside(q, $0) }
                // Карта лежит на стекле и занимает малую его часть.
                guard let host = hosts.min(by: { $0.area < $1.area }), q.area < 0.35 * host.area,
                      let ax = MeasureEngine.axes([host], k) else { continue }
                let p = q.points.compactMap { Plane(n: ax.normal, d: 1).hit(k.ray($0)) }
                guard p.count == 4 else { continue }
                let a = (vlen(p[1] - p[0]) + vlen(p[2] - p[3])) / 2, b = (vlen(p[3] - p[0]) + vlen(p[2] - p[1])) / 2
                let err = abs(max(a, b) / min(a, b) / want - 1)
                if err < bestErr { bestErr = err; reference = q }
            }
        }
        let rest = quads.filter { $0 != reference }
        var panes: [Quad] = []
        for q in rest { // от больших к маленьким
            if panes.contains(where: { inside(q, $0) }) { continue } // предмет за окном или отражение
            let kids = rest.filter { inside($0, q) }
            let top = kids.filter { k in !kids.contains { inside(k, $0) } }
            let filled = top.reduce(0) { $0 + $1.area } / q.area
            if filled >= 0.55 { continue } // это рама, стёкла внутри
            panes.append(q)
        }
        return Selection(panes: sortForReading(panes), reference: reference)
    }

    /// Порядок как в тексте: ряд за рядом, слева направо. Углы уже упорядочены по «вверх».
    public static func sortForReading(_ q: [Quad]) -> [Quad] {
        guard let f = q.first else { return [] }
        let right = unit(f.tl, f.tr), down = unit(f.tl, f.bl)
        func r(_ p: Pt) -> Double { p.x * right.x + p.y * right.y }
        func d(_ p: Pt) -> Double { p.x * down.x + p.y * down.y }
        var left = q.sorted { d($0.center) < d($1.center) }, out: [Quad] = []
        while let head = left.first {
            let half = abs(d(head.bl) - d(head.tl)) / 2
            let row = left.filter { abs(d($0.center) - d(head.center)) < half }
            out += row.sorted { r($0.center) < r($1.center) }
            left.removeAll { row.contains($0) }
        }
        return out
    }
    private static func unit(_ a: Pt, _ b: Pt) -> Pt {
        let l = max(a.distance(to: b), 1e-9)
        return Pt((b.x - a.x) / l, (b.y - a.y) / l)
    }
}
