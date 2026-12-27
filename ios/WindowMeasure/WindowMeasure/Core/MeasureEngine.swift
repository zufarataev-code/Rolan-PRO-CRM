import Foundation

public let metresPerInch = 0.0254

/// Предмет известного размера, который крепят на стекло.
public enum Reference: String, Codable, CaseIterable, Sendable {
    case card, letter
    /// Длинная и короткая стороны, дюймы. Карта: ISO/IEC 7810 ID-1, 85.60 × 53.98 мм.
    public var size: (long: Double, short: Double) {
        switch self {
        case .card: return (85.60 / 25.4, 53.98 / 25.4)
        case .letter: return (11, 8.5)
        }
    }
    /// Насколько настоящий размер может отличаться от номинала (доля).
    var tolerance: Double { self == .card ? 0.0015 : 0.003 }
}

public struct DepthMap: Sendable {
    public let width: Int
    public let height: Int
    public let metres: [Float]
    public let confidence: [UInt8] // 0 низкая, 1 средняя, 2 высокая
    public init(width: Int, height: Int, metres: [Float], confidence: [UInt8]) {
        self.width = width; self.height = height; self.metres = metres; self.confidence = confidence
    }
    func at(_ p: Pt, imageWidth: Int, imageHeight: Int) -> Double? {
        let x = Int(p.x / Double(imageWidth) * Double(width)), y = Int(p.y / Double(imageHeight) * Double(height))
        guard x >= 0, y >= 0, x < width, y < height else { return nil }
        let i = y * width + x
        guard confidence[i] >= 2 else { return nil }
        let z = Double(metres[i])
        return z.isFinite && z > 0.2 && z < 5 ? z : nil
    }
}

public struct Frame: Sendable {
    public var gray: GrayImage
    public var k: Intrinsics
    public var pose: Pose
    public var depth: DepthMap?
    public init(gray: GrayImage, k: Intrinsics, pose: Pose, depth: DepthMap? = nil) {
        self.gray = gray; self.k = k; self.pose = pose; self.depth = depth
    }
    /// Куда в кадре смотрит «вверх». По гравитации, а для стекла над головой по верху экрана.
    public var upInImage: Pt {
        let up = pose.dirToCamera(Vec3(0, 1, 0))
        let l = (up.x * up.x + up.y * up.y).squareRoot()
        return l > 0.35 ? Pt(up.x / l, -up.y / l) : Pt(-1, 0)
    }
}

public enum Method: String, Codable, Sendable { case card, letter, lidar }

public struct PaneSize: Codable, Equatable, Sendable {
    /// Ширина сверху, посередине, снизу и высота слева, посередине, справа, дюймы.
    public var widths: [Double]
    public var heights: [Double]
    public var diag1: Double
    public var diag2: Double
    /// Левый верхний угол на схеме окна, дюймы.
    public var x: Double
    public var y: Double
    public var width: Double { widths[1] }
    public var height: Double { heights[1] }
}

public struct PaneResult: Codable, Equatable, Sendable {
    public var no: Int
    public var size: PaneSize
    /// Разброс между кадрами одной съёмки, дюймы.
    public var spread: Double
    /// Ожидаемая полная погрешность (±), с учётом масштаба. Оценка, её проверяет тест с рулеткой.
    public var uncertainty: Double
    public var framesUsed: Int
    public var edgeQuality: Double
    /// Размер того же стекла по лидару, если масштаб взят по карте, а лидар в телефоне есть.
    public var lidarWidth: Double?
    public var lidarHeight: Double?
}

public struct WindowResult: Codable, Equatable, Sendable {
    public var method: Method
    public var panes: [PaneResult]
    public var warnings: [String]
    public var distanceMetres: Double
    public var tiltDegrees: Double
}

public enum MeasureError: Error, Equatable {
    case noPane
    case noScale
    case referenceDistorted
    case tooClose
    public var text: String {
        switch self {
        case .noPane: return "Не нашёл стекло. Поставь углы рамки на края стекла пальцем."
        case .noScale: return "Нет масштаба. Закрепи карту или лист на стекле и сними ещё раз."
        case .referenceDistorted: return "Карта или лист видны плохо. Прижми ровно к стеклу и поставь жёлтую рамку точно по краям."
        case .tooClose: return "Рамка слишком маленькая или перекручена. Поправь углы."
        }
    }
}

public struct MeasureEngine: Sendable {
    /// Насколько стекло утоплено от лицевой стороны рамы, дюймы. Нужно только лидару: стекла он не видит, видит раму.
    public var glassRecess: Double
    public var snapToEdges: Bool
    public init(glassRecess: Double = 0.5, snapToEdges: Bool = true) {
        self.glassRecess = glassRecess; self.snapToEdges = snapToEdges
    }

    // MARK: Порядок углов

    public static func orderQuad(_ p: [Pt], up: Pt) -> Quad {
        let c = Quad(p).center
        let right = Pt(-up.y, up.x)
        let local = p.map { q -> (q: Pt, r: Double, u: Double) in
            let dx = q.x - c.x, dy = q.y - c.y
            return (q, dx * right.x + dy * right.y, dx * up.x + dy * up.y)
        }
        // По часовой стрелке для смотрящего.
        let ring = local.sorted { atan2($0.r, $0.u) < atan2($1.r, $1.u) }
        let start = ring.indices.max { ring[$0].u - ring[$0].r < ring[$1].u - ring[$1].r }!
        return Quad((0..<4).map { ring[(start + $0) % 4].q })
    }

    // MARK: Наклон стекла

    /// Направления «вправо» и «вверх» по стеклу. Стороны стекла параллельны, поэтому наклон виден
    /// по схождению линий; линии всех стёкол окна работают вместе.
    static func axes(_ quads: [Quad], _ k: Intrinsics) -> (right: Vec3, up: Vec3, normal: Vec3, skew: Double)? {
        func direction(_ sides: [(Pt, Pt)]) -> Vec3 {
            var m = [[Double]](repeating: [0, 0, 0], count: 3)
            for (a, b) in sides {
                let v = vnorm(vcross(vnorm(k.ray(a)), vnorm(k.ray(b))))
                let w = a.distance(to: b)
                let r = [v.x, v.y, v.z]
                for i in 0..<3 { for j in 0..<3 { m[i][j] += w * w * r[i] * r[j] } }
            }
            return eigenVector3(m)
        }
        guard !quads.isEmpty else { return nil }
        var right = direction(quads.flatMap { [($0.tl, $0.tr), ($0.bl, $0.br)] })
        var up = direction(quads.flatMap { [($0.bl, $0.tl), ($0.br, $0.tr)] })
        let q = quads[0]
        // Знаки по картинке.
        if vdot(right, k.ray(q.tr) - k.ray(q.tl)) < 0 { right = right * -1 }
        if vdot(up, k.ray(q.tl) - k.ray(q.bl)) < 0 { up = up * -1 }
        let c = vdot(right, up)
        guard abs(c) < 0.35 else { return nil }
        let skew = asin(max(-1, min(1, c))) * 180 / .pi
        var n = vnorm(vcross(right, up))
        if vdot(n, k.ray(q.center)) < 0 { n = n * -1 }
        return (right, up, n, skew)
    }

    // MARK: Масштаб

    /// Множитель d плоскости (метры) по предмету известного размера.
    static func scale(reference q: Quad, kind: Reference, normal: Vec3, k: Intrinsics) throws -> (d: Double, rel: Double) {
        let unit = Plane(n: normal, d: 1)
        let p = q.points.compactMap { unit.hit(k.ray($0)) }
        guard p.count == 4 else { throw MeasureError.referenceDistorted }
        let a = (vlen(p[1] - p[0]) + vlen(p[2] - p[3])) / 2
        let b = (vlen(p[3] - p[0]) + vlen(p[2] - p[1])) / 2
        let e = (vlen(p[2] - p[0]) + vlen(p[3] - p[1])) / 2
        let s = kind.size, diag = (s.long * s.long + s.short * s.short).squareRoot()
        let ratio = (max(a, b) / min(a, b)) / (s.long / s.short)
        guard abs(ratio - 1) < 0.07 else { throw MeasureError.referenceDistorted }
        let d = (s.long + s.short + diag) * metresPerInch / (a + b + e)
        let pxLong = max(q.tl.distance(to: q.tr), q.tl.distance(to: q.bl))
        let edge = 0.3 / max(pxLong, 1)
        return (d, (edge * edge + kind.tolerance * kind.tolerance).squareRoot())
    }

    /// Плоскость рамы по лидару: точки берутся полосой 10–35 мм снаружи от края стекла.
    static func framePlane(_ quads: [Quad], _ f: Frame) -> (plane: Plane, count: Int)? {
        guard let depth = f.depth else { return nil }
        let w = f.gray.width, h = f.gray.height
        var pts: [Vec3] = []
        for q in quads {
            let c = q.center, p = q.points
            for i in 0..<4 {
                let a = p[i], b = p[(i + 1) % 4], len = a.distance(to: b)
                guard len > 8 else { continue }
                var nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len
                if (c.x - a.x) * nx + (c.y - a.y) * ny > 0 { nx = -nx; ny = -ny }
                for t in stride(from: 0.03, through: 0.97, by: 0.02) {
                    let base = a.lerp(b, t)
                    guard let z0 = depth.at(Pt(base.x + nx * 0.02 * f.k.fx / 1.5, base.y + ny * 0.02 * f.k.fx / 1.5), imageWidth: w, imageHeight: h) else { continue }
                    for mm in stride(from: 10.0, through: 35.0, by: 5.0) {
                        let off = mm / 1000 * f.k.fx / z0
                        let s = Pt(base.x + nx * off, base.y + ny * off)
                        if let z = depth.at(s, imageWidth: w, imageHeight: h) { pts.append(f.k.ray(s) * z) }
                    }
                }
            }
        }
        guard pts.count >= 60, let fit = fitPlane(pts), Double(fit.inliers) >= 0.45 * Double(pts.count) else { return nil }
        return (fit.plane, fit.inliers)
    }

    // MARK: Один кадр

    struct Shot {
        var sizes: [PaneSize]
        var plane: Plane
        var rel: Double
        var quads: [Quad]
        var reference: Quad?
        var quality: [Double]
        var skew: Double
        var lidarSizes: [PaneSize]?
        var lidarAngle: Double?
        var pxPerInch: Double
    }

    static func sizes(_ quads: [Quad], _ k: Intrinsics, _ plane: Plane, right: Vec3) -> [PaneSize]? {
        // Оси схемы: вправо по стеклу и вниз.
        let r = vnorm(right - plane.n * vdot(right, plane.n))
        var down = vcross(plane.n, r)
        let all = quads.map { q in q.points.compactMap { plane.hit(k.ray($0)) } }
        guard all.allSatisfy({ $0.count == 4 }) else { return nil }
        if vdot(down, all[0][3] - all[0][0]) < 0 { down = down * -1 }
        let inch = { (v: Vec3) in vlen(v) / metresPerInch }
        var out = all.map { p -> PaneSize in
            let top = p[1] - p[0], bottom = p[2] - p[3], left = p[3] - p[0], rightSide = p[2] - p[1]
            let mw = (p[1] + p[2]) / 2 - (p[0] + p[3]) / 2, mh = (p[3] + p[2]) / 2 - (p[0] + p[1]) / 2
            return PaneSize(
                widths: [inch(top), inch(mw), inch(bottom)], heights: [inch(left), inch(mh), inch(rightSide)],
                diag1: inch(p[2] - p[0]), diag2: inch(p[3] - p[1]),
                x: min(vdot(p[0], r), vdot(p[3], r)) / metresPerInch, y: min(vdot(p[0], down), vdot(p[1], down)) / metresPerInch)
        }
        let x0 = out.map(\.x).min() ?? 0, y0 = out.map(\.y).min() ?? 0
        for i in out.indices { out[i].x -= x0; out[i].y -= y0 }
        return out
    }

    func shot(_ f: Frame, panes: [Quad], reference: Quad?, kind: Reference?, search: Double) throws -> Shot {
        guard !panes.isEmpty else { throw MeasureError.noPane }
        guard panes.allSatisfy({ $0.isConvex && $0.minSide > 14 }) else { throw MeasureError.tooClose }
        var quads = panes, quality = [Double](repeating: 1, count: panes.count), ref = reference
        if snapToEdges {
            let e = EdgeRefiner(search: search, preference: .innermost)
            for i in panes.indices {
                let r = e.refine(panes[i], in: f.gray)
                quads[i] = r.quad; quality[i] = r.worst
            }
            if let r0 = reference { ref = EdgeRefiner(search: min(search, 8), preference: .strongest).refine(r0, in: f.gray).quad }
        }
        guard let ax = Self.axes(quads, f.k) else { throw MeasureError.tooClose }

        let frame = Self.framePlane(quads, f)
        var lidar: Plane?, angle: Double?
        if let fp = frame {
            angle = acos(min(1, abs(vdot(fp.plane.n, ax.normal)))) * 180 / .pi
            var cx = 0.0, cy = 0.0
            for q in quads { cx += q.center.x; cy += q.center.y }
            let ray = f.k.ray(Pt(cx / Double(quads.count), cy / Double(quads.count)))
            if let p0 = fp.plane.hit(ray) {
                lidar = Plane(n: ax.normal, d: vdot(ax.normal, p0) + glassRecess * metresPerInch)
            }
        }
        let plane: Plane, rel: Double
        if let rq = ref, let kind {
            let s = try Self.scale(reference: rq, kind: kind, normal: ax.normal, k: f.k)
            plane = Plane(n: ax.normal, d: s.d); rel = s.rel
        } else if let l = lidar {
            plane = l
            rel = ((0.008 * 0.008 + 0.004 * 0.004).squareRoot()) / max(l.d, 0.3)
        } else {
            throw MeasureError.noScale
        }
        guard plane.d > 0.15, plane.d < 12, let sizes = Self.sizes(quads, f.k, plane, right: ax.right) else { throw MeasureError.tooClose }
        var ls: [PaneSize]?
        if kind != nil, let l = lidar { ls = Self.sizes(quads, f.k, l, right: ax.right) }
        return Shot(sizes: sizes, plane: plane, rel: rel, quads: quads, reference: ref, quality: quality, skew: ax.skew,
                    lidarSizes: ls, lidarAngle: angle, pxPerInch: f.k.fx * metresPerInch / plane.d)
    }

    // MARK: Вся съёмка

    /// Первый кадр главный, на нём стоят рамки. Остальные нужны, чтобы увидеть разброс.
    public func measure(frames: [Frame], panes: [Quad], reference: Quad?, kind: Reference?) throws
        -> (result: WindowResult, quads: [Quad], reference: Quad?)
    {
        guard let first = frames.first else { throw MeasureError.noPane }
        let main = try shot(first, panes: panes, reference: reference, kind: reference == nil ? nil : kind, search: 16)
        var shots = [main]
        for f in frames.dropFirst() {
            func move(_ q: Quad) -> Quad? {
                let p = q.points.compactMap { c -> Pt? in
                    guard let hit = main.plane.hit(first.k.ray(c)) else { return nil }
                    return f.k.project(f.pose.toCamera(first.pose.toWorld(hit)))
                }
                return p.count == 4 ? Quad(p) : nil
            }
            let moved = main.quads.compactMap(move)
            guard moved.count == main.quads.count else { continue }
            let ref = main.reference.flatMap(move)
            if main.reference != nil && ref == nil { continue }
            // Без привязки к краям кадры не дают новой информации, поэтому ищем край и здесь.
            var e = self
            e.snapToEdges = true
            guard let s = try? e.shot(f, panes: moved, reference: ref, kind: ref == nil ? nil : kind, search: 5) else { continue }
            if s.quality.min() ?? 0 >= 0.35 { shots.append(s) }
        }
        let method: Method = main.reference != nil ? (kind == .letter ? .letter : .card) : .lidar
        // Если рамку ставили руками без привязки, размер берём с главного кадра.
        let forSize = snapToEdges && shots.count >= 3 ? shots : [main]

        var results: [PaneResult] = []
        for i in main.quads.indices {
            func med(_ g: (PaneSize) -> Double) -> Double { median(forSize.map { g($0.sizes[i]) }) }
            func range(_ g: (PaneSize) -> Double) -> Double {
                let v = shots.map { g($0.sizes[i]) }
                return percentile(v, 0.95) - percentile(v, 0.05)
            }
            let size = PaneSize(
                widths: (0..<3).map { k in med { $0.widths[k] } }, heights: (0..<3).map { k in med { $0.heights[k] } },
                diag1: med(\.diag1), diag2: med(\.diag2), x: med(\.x), y: med(\.y))
            let spread = max(range(\.width), range(\.height))
            let big = max(size.width, size.height)
            let edge = 0.7 / main.pxPerInch
            let sigma = (pow(big * main.rel, 2) + edge * edge).squareRoot()
            var r = PaneResult(no: i + 1, size: size, spread: spread, uncertainty: 2 * sigma + spread / 2,
                               framesUsed: shots.count, edgeQuality: main.quality[i])
            let l = shots.compactMap { $0.lidarSizes?[i] }
            if !l.isEmpty { r.lidarWidth = median(l.map(\.width)); r.lidarHeight = median(l.map(\.height)) }
            results.append(r)
        }

        var warnings: [String] = []
        if snapToEdges, main.quality.contains(where: { $0 < 0.35 }) { warnings.append("Не все края стекла видны. Проверь рамку на снимке.") }
        if shots.count < 5 { warnings.append("Мало чётких кадров, сними ещё раз.") }
        if abs(main.skew) > 1.0 { warnings.append("Стекло похоже на перекошенное. Проверь диагонали рулеткой.") }
        if let a = main.lidarAngle, a > 6 { warnings.append("Лидар и снимок по-разному видят наклон. Сними прямее.") }
        if main.reference != nil, let r = results.max(by: { $0.size.width * $0.size.height < $1.size.width * $1.size.height }),
           let lw = r.lidarWidth, abs(lw / r.size.width - 1) > 0.05 {
            warnings.append("Карта и лидар дают разный размер. Проверь жёлтую рамку.")
        }
        let tilt = acos(min(1, abs(vdot(main.plane.n, vnorm(first.k.ray(Pt(first.k.cx, first.k.cy))))))) * 180 / .pi
        if tilt > 25 { warnings.append("Снято сильно сбоку. Встань напротив окна.") }
        return (WindowResult(method: method, panes: results, warnings: warnings, distanceMetres: main.plane.d, tiltDegrees: tilt),
                main.quads, main.reference)
    }
}
