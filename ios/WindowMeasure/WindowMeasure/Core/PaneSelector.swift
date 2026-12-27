import Foundation

/// Разбирает прямоугольники, которые нашла камера: где стёкла, где карта, а где рама и вид за окном.
public enum PaneSelector {
    public struct Selection: Equatable, Sendable {
        public var panes: [Quad]
        public var reference: Quad?
    }

    /// `image` нужен, чтобы отбросить прямоугольники, которых на снимке нет: у настоящего края яркость меняется вдоль всей стороны.
    public static func select(_ found: [Quad], image: GrayImage? = nil, k: Intrinsics, reference kind: Reference?) -> Selection {
        var quads: [Quad] = []
        // Повторы одного и того же прямоугольника.
        for q in real(found, image, .innermost).sorted(by: { $0.area > $1.area }) {
            let size = q.area.squareRoot()
            if quads.contains(where: { $0.center.distance(to: q.center) < 0.03 * size && q.area / $0.area > 0.93 }) { continue }
            quads.append(q)
        }
        guard let main = quads.first, let ax = MeasureEngine.axes([main], k) else { return Selection(panes: [], reference: nil) }

        // Все стёкла одного окна параллельны самому большому прямоугольнику. Косое на стене или за окном не берём.
        let straight = quads.filter { $0.area > 0.015 * main.area && isStraight($0, ax, k) }
        let ref = kind.flatMap { reference(among: found, panes: straight, image: image, k: k, kind: $0) }
        let rest = straight.filter { q in
            guard let r = ref else { return true }
            return !(q.center.distance(to: r.center) < 0.3 * r.minSide && q.area < 1.6 * r.area) // это сама карта
        }
        var panes: [Quad] = []
        for q in rest { // от больших к маленьким
            if panes.contains(where: { $0.contains(q.center) }) { continue } // предмет за окном или отражение
            let kids = rest.filter { inside($0, q) }
            let top = kids.filter { k in !kids.contains { inside(k, $0) } }
            let filled = top.reduce(0) { $0 + $1.area } / q.area
            if filled >= 0.55 { continue } // это рама, стёкла внутри
            panes.append(q)
        }
        return Selection(panes: sortForReading(panes), reference: ref)
    }

    /// Карта или лист среди прямоугольников: лежит на стекле, занимает малую его часть и имеет нужные пропорции.
    public static func reference(among found: [Quad], panes: [Quad], image: GrayImage? = nil, k: Intrinsics, kind: Reference) -> Quad? {
        let want = kind.size.long / kind.size.short
        var best: Quad?, bestErr = 0.07
        for q in real(found, image, .strongest) {
            guard let host = panes.filter({ inside(q, $0) }).min(by: { $0.area < $1.area }), q.area < 0.35 * host.area,
                  let ax = MeasureEngine.axes([host], k), let p = flat(q, ax.normal, k) else { continue }
            let w = p[1] - p[0], w2 = p[2] - p[3], h = p[3] - p[0], h2 = p[2] - p[1]
            let a = (vlen(w) + vlen(w2)) / 2, b = (vlen(h) + vlen(h2)) / 2
            guard abs(vlen(w) - vlen(w2)) < 0.08 * a, abs(vlen(h) - vlen(h2)) < 0.08 * b,
                  abs(vdot(vnorm(w), vnorm(h))) < 0.1 else { continue } // на стекле углы карты прямые
            // Какого размера вышло бы стекло, если это карта. Невозможные размеры отбрасываем.
            guard let g = flat(host, ax.normal, k) else { continue }
            let inch = kind.size.long / max(a, b), side = [vlen(g[1] - g[0]) * inch, vlen(g[3] - g[0]) * inch]
            guard side.min()! > 5, side.max()! < 200 else { continue }
            let err = abs(max(a, b) / min(a, b) / want - 1)
            if err < bestErr { bestErr = err; best = q }
        }
        return best
    }

    /// Весь кадр внахлёст: в уменьшенном кадре мелкая расстекловка сливается в одно окно.
    static func overview(width: Int, height: Int) -> [(x: Int, y: Int, side: Int)] {
        let side = min(width, height) / 2
        var out: [(x: Int, y: Int, side: Int)] = []
        for y in stride(from: 0, through: height - side, by: side / 2) { for x in stride(from: 0, through: width - side, by: side / 2) { out.append((x, y, side)) } }
        return out
    }

    /// Квадраты, внутри которых карта видна крупно.
    static func tiles(over panes: [Quad], width: Int, height: Int) -> [(x: Int, y: Int, side: Int)] {
        var out: [(x: Int, y: Int, side: Int)] = []
        for q in panes.sorted(by: { $0.area > $1.area }).prefix(8) {
            let xs = q.points.map(\.x), ys = q.points.map(\.y)
            let x0 = max(0, xs.min()!), x1 = min(Double(width), xs.max()!), y0 = max(0, ys.min()!), y1 = min(Double(height), ys.max()!)
            let side = min(Double(min(width, height)), max(240, min(x1 - x0, y1 - y0) / 2))
            func starts(_ a: Double, _ b: Double, _ limit: Int) -> [Int] {
                let n = max(1, Int(((b - a - side) / (side * 0.6)).rounded(.up)) + 1)
                return (0..<n).map { i in
                    let s = n == 1 ? (a + b - side) / 2 : a + (b - a - side) * Double(i) / Double(n - 1)
                    return max(0, min(limit - Int(side), Int(s)))
                }
            }
            for y in starts(y0, y1, height) { for x in starts(x0, x1, width) { out.append((x, y, Int(side))) } }
        }
        return Array(out.prefix(48))
    }

    /// Прижимает рамку к краю на снимке и выбрасывает те, у которых края нет хотя бы с одной стороны.
    /// У стекла берём внутренний край: Vision часто обводит раму снаружи.
    private static func real(_ found: [Quad], _ image: GrayImage?, _ edge: EdgeRefiner.Preference) -> [Quad] {
        let ok = found.filter { $0.isConvex && $0.minSide > 14 }
        guard let image else { return ok }
        return ok.compactMap { q in
            let reach = max(8, min(edge == .innermost ? 48 : 20, 0.07 * q.minSide))
            let r = EdgeRefiner(search: reach, preference: edge).refine(q, in: image)
            return r.worst >= 0.4 && r.quad.isConvex && r.quad.minSide > 14 ? r.quad : nil
        }
    }

    /// Целиком внутри, с небольшим допуском на неточную рамку.
    private static func inside(_ b: Quad, _ a: Quad) -> Bool {
        let c = a.center, wide = Quad(a.points.map { c.lerp($0, 1.03) })
        return a.area > 1.07 * b.area && b.points.allSatisfy { wide.contains($0) }
    }

    private static func flat(_ q: Quad, _ n: Vec3, _ k: Intrinsics) -> [Vec3]? {
        let p = q.points.compactMap { Plane(n: n, d: 1).hit(k.ray($0)) }
        return p.count == 4 ? p : nil
    }

    private static func isStraight(_ q: Quad, _ ax: (right: Vec3, up: Vec3, normal: Vec3, skew: Double), _ k: Intrinsics) -> Bool {
        guard let p = flat(q, ax.normal, k) else { return false }
        let limit = cos(7 * Double.pi / 180)
        return abs(vdot(vnorm(p[1] - p[0]), ax.right)) > limit && abs(vdot(vnorm(p[2] - p[3]), ax.right)) > limit
            && abs(vdot(vnorm(p[3] - p[0]), ax.up)) > limit && abs(vdot(vnorm(p[2] - p[1]), ax.up)) > limit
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
