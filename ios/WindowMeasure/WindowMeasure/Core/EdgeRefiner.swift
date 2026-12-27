import Foundation

/// Яркость кадра. Камера отдаёт её отдельным слоем, цвет для поиска краёв не нужен.
public struct GrayImage: Sendable {
    public let width: Int
    public let height: Int
    public let px: [UInt8]
    public init(width: Int, height: Int, px: [UInt8]) {
        precondition(px.count == width * height)
        self.width = width; self.height = height; self.px = px
    }
    public func crop(x: Int, y: Int, width w: Int, height h: Int) -> GrayImage {
        var out = [UInt8]()
        out.reserveCapacity(w * h)
        for r in y..<(y + h) { out += px[(r * width + x)..<(r * width + x + w)] }
        return GrayImage(width: w, height: h, px: out)
    }
    @inline(__always)
    public func sample(_ x: Double, _ y: Double) -> Double? {
        guard x >= 0, y >= 0, x < Double(width - 1), y < Double(height - 1) else { return nil }
        let xi = Int(x), yi = Int(y)
        let fx = x - Double(xi), fy = y - Double(yi)
        let i = yi * width + xi
        let a = Double(px[i]), b = Double(px[i + 1]), c = Double(px[i + width]), d = Double(px[i + width + 1])
        return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
    }
}

public struct RefinedQuad: Sendable {
    public var quad: Quad
    /// Доля проверенных точек, которые легли на прямую: верх, право, низ, лево. 0 значит край не найден.
    public var support: [Double]
    public var worst: Double { support.min() ?? 0 }
}

/// Уточняет углы: ищет край вдоль каждой стороны с точностью до долей пикселя,
/// проводит прямые и берёт их пересечения. Закруглённые углы карты и штапика не мешают.
public struct EdgeRefiner: Sendable {
    public enum Preference: Sendable {
        /// Из нескольких параллельных краёв взять ближний к центру: видимое стекло, а не уплотнитель и рама.
        case innermost
        /// Самый заметный край: для карты и листа.
        case strongest
    }
    public var search: Double
    public var preference: Preference
    public var stations = 72
    public var minContrast = 3.0
    public init(search: Double, preference: Preference) { self.search = search; self.preference = preference }

    public func refine(_ quad: Quad, in image: GrayImage) -> RefinedQuad {
        let first = pass(quad, image, search, preference)
        // Второй проход рядом с найденными краями убирает остаток наклона.
        let second = pass(first.quad, image, min(3, search), .strongest)
        var support = first.support
        for i in 0..<4 where first.support[i] > 0 { support[i] = second.support[i] > 0 ? second.support[i] : first.support[i] }
        return RefinedQuad(quad: second.quad.isConvex ? second.quad : first.quad, support: support)
    }

    private func pass(_ quad: Quad, _ image: GrayImage, _ reach: Double, _ pref: Preference) -> RefinedQuad {
        let p = quad.points, c = quad.center
        // Не заходим за треть меньшей стороны, иначе у маленьких стёкол поиск перескочит на соседний край.
        let reach = min(reach, quad.minSide / 3)
        var lines: [(Pt, Pt)] = [], support: [Double] = []
        for i in 0..<4 {
            let a = p[i], b = p[(i + 1) % 4]
            if let r = refineSide(a, b, c, image, reach, pref) {
                lines.append((r.0, r.1)); support.append(r.2)
            } else {
                lines.append((a, b)); support.append(0)
            }
        }
        var out: [Pt] = []
        for i in 0..<4 {
            let prev = lines[(i + 3) % 4], cur = lines[i]
            out.append(Self.intersect(prev, cur) ?? p[i])
        }
        let q = Quad(out)
        // Углы не могли уехать дальше, чем мы искали.
        let limit = reach * 3
        for i in 0..<4 where out[i].distance(to: p[i]) > limit { return RefinedQuad(quad: quad, support: [0, 0, 0, 0]) }
        return q.isConvex ? RefinedQuad(quad: q, support: support) : RefinedQuad(quad: quad, support: [0, 0, 0, 0])
    }

    private struct Peak { var t, s: Double }

    private func refineSide(_ a: Pt, _ b: Pt, _ c: Pt, _ image: GrayImage, _ reach: Double, _ pref: Preference)
        -> (Pt, Pt, Double)?
    {
        let len = a.distance(to: b)
        guard len > 12, reach >= 1 else { return nil }
        let tx = (b.x - a.x) / len, ty = (b.y - a.y) / len
        var nx = -ty, ny = tx
        if (c.x - a.x) * nx + (c.y - a.y) * ny < 0 { nx = -nx; ny = -ny } // нормаль внутрь стекла
        let step = 0.5, half = Int((reach / step).rounded()) + 2
        let n = min(stations, Int(len / 2))
        var peaks: [[Peak]] = []
        var used = 0
        var prof = [Double](repeating: 0, count: 2 * half + 1)
        var grad = prof
        for k in 0..<n {
            let t = 0.08 + 0.84 * (Double(k) + 0.5) / Double(n)
            let bx = a.x + (b.x - a.x) * t, by = a.y + (b.y - a.y) * t
            var ok = true
            for j in -half...half {
                let s = Double(j) * step
                var v = 0.0
                for w in -1...1 {
                    guard let g = image.sample(bx + nx * s + tx * Double(w), by + ny * s + ty * Double(w)) else { ok = false; break }
                    v += g
                }
                if !ok { break }
                prof[j + half] = v / 3
            }
            guard ok else { continue }
            used += 1
            var top = 0.0
            for j in 2..<(2 * half - 1) {
                grad[j] = abs(prof[j + 2] + prof[j + 1] - prof[j - 1] - prof[j - 2]) / 3 // примерно на пиксель
                top = max(top, grad[j])
            }
            var here: [Peak] = []
            if top >= minContrast {
                for j in 3..<(2 * half - 2) where grad[j] >= max(minContrast, top * 0.3) && grad[j] >= grad[j - 1] && grad[j] > grad[j + 1] {
                    let l = grad[j - 1], m = grad[j], r = grad[j + 1]
                    let den = l - 2 * m + r
                    let off = abs(den) > 1e-9 ? 0.5 * (l - r) / den : 0
                    here.append(Peak(t: t, s: (Double(j - half) + min(0.5, max(-0.5, off))) * step))
                }
            }
            peaks.append(here)
        }
        guard used >= 10 else { return nil }
        let full = peaks.filter { !$0.isEmpty }
        guard full.count >= max(8, used * 35 / 100) else { return nil }

        // Прямая s = u + v·t, которую поддерживает больше всего точек.
        func count(_ u: Double, _ v: Double) -> Int {
            var k = 0
            for h in full { for q in h where abs(q.s - u - v * q.t) < 0.8 { k += 1; break } }
            return k
        }
        var rng = SeededRandom(seed: 11)
        var tried: [(u: Double, v: Double, k: Int)] = []
        for _ in 0..<260 {
            let h1 = full[rng.int(full.count)], h2 = full[rng.int(full.count)]
            let p1 = h1[rng.int(h1.count)], p2 = h2[rng.int(h2.count)]
            guard abs(p1.t - p2.t) > 0.25 else { continue }
            let v = (p2.s - p1.s) / (p2.t - p1.t), u = p1.s - v * p1.t
            guard abs(u) <= reach + 1, abs(u + v) <= reach + 1 else { continue }
            tried.append((u, v, count(u, v)))
        }
        guard var best = tried.max(by: { $0.k < $1.k }) else { return nil }
        if pref == .innermost {
            let need = max(Int(Double(best.k) * 0.72), used * 45 / 100)
            let strong = tried.filter { $0.k >= need }
            if let inner = strong.max(by: { $0.u + $0.v / 2 < $1.u + $1.v / 2 }) {
                // Из почти одинаковых прямых берём ту, у которой больше точек.
                let near = strong.filter { abs(($0.u + $0.v / 2) - (inner.u + inner.v / 2)) < 1.2 }
                best = near.max(by: { $0.k < $1.k }) ?? inner
            }
        }
        guard best.k >= max(8, used * 35 / 100) else { return nil }
        // Наименьшие квадраты по поддержавшим точкам.
        var u = best.u, v = best.v, kept = 0
        for _ in 0..<3 {
            var s0 = 0.0, s1 = 0.0, s2 = 0.0, y0 = 0.0, y1 = 0.0
            kept = 0
            for h in full {
                guard let q = h.min(by: { abs($0.s - u - v * $0.t) < abs($1.s - u - v * $1.t) }), abs(q.s - u - v * q.t) < 0.8 else { continue }
                kept += 1; s0 += 1; s1 += q.t; s2 += q.t * q.t; y0 += q.s; y1 += q.s * q.t
            }
            let den = s0 * s2 - s1 * s1
            guard kept >= 8, abs(den) > 1e-9 else { return nil }
            v = (s0 * y1 - s1 * y0) / den; u = (y0 - v * s1) / s0
        }
        let e = u + v
        return (Pt(a.x + nx * u, a.y + ny * u), Pt(b.x + nx * e, b.y + ny * e), Double(kept) / Double(used))
    }

    static func intersect(_ l: (Pt, Pt), _ m: (Pt, Pt)) -> Pt? {
        let a = l.0, b = l.1, c = m.0, d = m.1
        let den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x)
        guard abs(den) > 1e-6 else { return nil }
        let p = a.x * b.y - a.y * b.x, q = c.x * d.y - c.y * d.x
        return Pt((p * (c.x - d.x) - (a.x - b.x) * q) / den, (p * (c.y - d.y) - (a.y - b.y) * q) / den)
    }
}
