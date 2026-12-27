import Foundation

/// Нарисованное окно с точно известными размерами. Нужно для проверки расчёта
/// и для примера в приложении там, где нет камеры (симулятор).
public struct DemoScene: Sendable {
    public struct Rect: Sendable {
        public var x, y, w, h: Double // дюймы, от левого верхнего угла окна
        public init(_ x: Double, _ y: Double, _ w: Double, _ h: Double) { self.x = x; self.y = y; self.w = w; self.h = h }
    }
    public var panes: [Rect]
    public var reference: (kind: Reference, x: Double, y: Double, angle: Double)?
    public var distance = 1.6       // метры до стекла
    public var yaw = 6.0, pitch = -4.0, roll = 1.5 // градусы
    public var recess = 0.5         // дюймы, стекло глубже рамы
    public var noise = 2.0          // шум яркости
    public var depthNoise = 0.006   // метры
    public var width = 1920, height = 1440, focal = 1450.0

    public init(panes: [Rect], reference: (kind: Reference, x: Double, y: Double, angle: Double)? = nil) {
        self.panes = panes; self.reference = reference
    }

    var extent: (w: Double, h: Double) { (panes.map { $0.x + $0.w }.max() ?? 1, panes.map { $0.y + $0.h }.max() ?? 1) }

    /// Телефон держат вертикально: матрица при этом лежит на боку, её ось x смотрит вниз.
    func pose(jitter: Vec3) -> Pose {
        let rad = Double.pi / 180
        let y = yaw * rad, p = pitch * rad, r = roll * rad
        let fwd = vnorm(Vec3(sin(y) * cos(p), sin(p), -cos(y) * cos(p)))
        var right = vnorm(vcross(fwd, Vec3(0, 1, 0)))
        var up = vcross(right, fwd)
        let r2 = right * cos(r) + up * sin(r)
        up = up * cos(r) - right * sin(r); right = r2
        // Камера смотрит в середину окна (начало координат мира).
        return Pose(cx: up * -1, cy: right, cz: fwd * -1, t: fwd * -distance + jitter)
    }
    /// Дюймы на схеме → точка мира (стекло в плоскости z = 0).
    func world(_ x: Double, _ y: Double) -> Vec3 {
        Vec3((x - extent.w / 2) * metresPerInch, (extent.h / 2 - y) * metresPerInch, 0)
    }
    var k: Intrinsics { Intrinsics(fx: focal, fy: focal, cx: Double(width) / 2 + 4, cy: Double(height) / 2 - 3) }

    public func trueQuads(jitter: Vec3 = Vec3(0, 0, 0)) -> [Quad] {
        let ps = pose(jitter: jitter)
        return panes.map { r in
            Quad([(r.x, r.y), (r.x + r.w, r.y), (r.x + r.w, r.y + r.h), (r.x, r.y + r.h)].map { k.project(ps.toCamera(world($0.0, $0.1)))! })
        }
    }
    func referenceCorners() -> [(Double, Double)]? {
        guard let q = reference else { return nil }
        let a = q.angle * .pi / 180, l = q.kind.size.long / 2, s = q.kind.size.short / 2
        return [(-l, -s), (l, -s), (l, s), (-l, s)].map { (q.x + $0.0 * cos(a) - $0.1 * sin(a), q.y + $0.0 * sin(a) + $0.1 * cos(a)) }
    }
    public func trueReference(jitter: Vec3 = Vec3(0, 0, 0)) -> Quad? {
        let ps = pose(jitter: jitter)
        guard let c = referenceCorners() else { return nil }
        let up = Frame(gray: GrayImage(width: 1, height: 1, px: [0]), k: k, pose: ps).upInImage
        return MeasureEngine.orderQuad(c.map { k.project(ps.toCamera(world($0.0, $0.1)))! }, up: up)
    }

    /// Яркость точки окна: улица, штапик, рама, стена.
    func shade(_ x: Double, _ y: Double) -> Double {
        if let r = reference {
            let a = -r.angle * .pi / 180, dx = x - r.x, dy = y - r.y
            let u = abs(dx * cos(a) - dy * sin(a)), v = abs(dx * sin(a) + dy * cos(a))
            let l = r.kind.size.long / 2, s = r.kind.size.short / 2
            if u <= l && v <= s {
                let rad = r.kind == .card ? 3.18 / 25.4 : 0
                let cu = u - (l - rad), cv = v - (s - rad)
                if !(cu > 0 && cv > 0 && cu * cu + cv * cv > rad * rad) { return r.kind == .card ? 60 : 232 }
            }
        }
        for p in panes where x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h {
            // Небо сверху, деревья и дома с резкими краями снизу.
            let sky = 205 - 0.4 * y
            let tree = sin(x * 0.9 + 2 * sin(y * 0.31)) + sin(y * 0.7 + x * 0.23)
            if y > extent.h * 0.45 && tree > 0.5 { return 118 + 14 * sin(x * 2.1) }
            if x > extent.w * 0.62 && y > extent.h * 0.3 && x < extent.w * 0.8 { return 168 }
            return sky
        }
        let gasket = 0.28
        for p in panes where x >= p.x - gasket && x <= p.x + p.w + gasket && y >= p.y - gasket && y <= p.y + p.h + gasket { return 48 }
        if x > -2.4 && y > -2.4 && x < extent.w + 2.4 && y < extent.h + 2.4 { return 238 }
        return 150
    }

    public func render(jitter: Vec3 = Vec3(0, 0, 0), seed: UInt64 = 1, depth: Bool = true) -> Frame {
        let ps = pose(jitter: jitter), k = self.k, e = extent
        var out = [UInt8](repeating: 0, count: width * height)
        var rng = SeededRandom(seed: seed)
        func plane(_ px: Double, _ py: Double, z: Double) -> (Double, Double, Double) {
            let r = ps.dirToWorld(k.ray(Pt(px, py)))
            let s = (z - ps.t.z) / r.z
            let w = ps.t + r * s
            return (w.x / metresPerInch + e.w / 2, e.h / 2 - w.y / metresPerInch, s)
        }
        for y in 0..<height {
            for x in 0..<width {
                var v = 0.0
                for sy in 0..<3 { for sx in 0..<3 {
                    let p = plane(Double(x) + (Double(sx) - 1) / 3, Double(y) + (Double(sy) - 1) / 3, z: 0)
                    v += shade(p.0, p.1)
                } }
                out[y * width + x] = UInt8(max(0, min(255, v / 9 + noise * rng.gauss())))
            }
        }
        var map: DepthMap?
        if depth {
            let w = 256, h = 192
            var m = [Float](repeating: 0, count: w * h), c = [UInt8](repeating: 2, count: w * h)
            for y in 0..<h { for x in 0..<w {
                let p = plane((Double(x) + 0.5) * Double(width) / Double(w), (Double(y) + 0.5) * Double(height) / Double(h), z: recess * metresPerInch)
                let glass = panes.contains { p.0 > $0.x && p.0 < $0.x + $0.w && p.1 > $0.y && p.1 < $0.y + $0.h }
                m[y * w + x] = Float(glass ? 4.5 + 0.3 * rng.unit() : p.2 + depthNoise * rng.gauss())
                if glass { c[y * w + x] = 0 }
            } }
            map = DepthMap(width: w, height: h, metres: m, confidence: c)
        }
        return Frame(gray: GrayImage(width: width, height: height, px: out), k: k, pose: ps, depth: map)
    }

    /// Серия кадров с дрожанием руки.
    public func burst(_ n: Int, depth: Bool = true) -> [Frame] {
        var rng = SeededRandom(seed: 5)
        return (0..<n).map { i in
            let j = i == 0 ? Vec3(0, 0, 0) : Vec3(0.004 * rng.gauss(), 0.004 * rng.gauss(), 0.003 * rng.gauss())
            return render(jitter: j, seed: UInt64(i + 1), depth: depth)
        }
    }

    public static let sample: DemoScene = {
        var s = DemoScene(panes: [Rect(0, 0, 34.5, 22.25), Rect(0, 25.25, 34.5, 28.75)], reference: (.card, 17, 11, 4))
        s.distance = 1.75
        return s
    }()
}
