import Foundation

public typealias Vec3 = SIMD3<Double>

public func vdot(_ a: Vec3, _ b: Vec3) -> Double { a.x * b.x + a.y * b.y + a.z * b.z }
public func vcross(_ a: Vec3, _ b: Vec3) -> Vec3 {
    Vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
}
public func vlen(_ a: Vec3) -> Double { vdot(a, a).squareRoot() }
public func vnorm(_ a: Vec3) -> Vec3 {
    let l = vlen(a)
    return l > 1e-15 ? a / l : a
}

public struct Pt: Codable, Equatable, Hashable, Sendable {
    public var x: Double
    public var y: Double
    public init(_ x: Double, _ y: Double) { self.x = x; self.y = y }
    public func distance(to o: Pt) -> Double { ((x - o.x) * (x - o.x) + (y - o.y) * (y - o.y)).squareRoot() }
    public func lerp(_ o: Pt, _ t: Double) -> Pt { Pt(x + (o.x - x) * t, y + (o.y - y) * t) }
}

/// Внутренние параметры камеры в пикселях кадра.
public struct Intrinsics: Codable, Equatable, Sendable {
    public var fx, fy, cx, cy: Double
    public init(fx: Double, fy: Double, cx: Double, cy: Double) {
        self.fx = fx; self.fy = fy; self.cx = cx; self.cy = cy
    }
    /// Луч из камеры через пиксель. Система координат ARKit: x вправо, y вверх, камера смотрит в минус z.
    public func ray(_ p: Pt) -> Vec3 { Vec3((p.x - cx) / fx, -(p.y - cy) / fy, -1) }
    public func project(_ p: Vec3) -> Pt? {
        guard p.z < -1e-6 else { return nil }
        return Pt(cx + fx * p.x / -p.z, cy - fy * p.y / -p.z)
    }
}

/// Положение камеры в мире: поворот (столбцы) и сдвиг, метры.
public struct Pose: Codable, Equatable, Sendable {
    public var cx, cy, cz, t: Vec3
    public init(cx: Vec3, cy: Vec3, cz: Vec3, t: Vec3) { self.cx = cx; self.cy = cy; self.cz = cz; self.t = t }
    public static let identity = Pose(cx: Vec3(1, 0, 0), cy: Vec3(0, 1, 0), cz: Vec3(0, 0, 1), t: Vec3(0, 0, 0))
    public func toWorld(_ p: Vec3) -> Vec3 { cx * p.x + cy * p.y + cz * p.z + t }
    public func toCamera(_ w: Vec3) -> Vec3 { dirToCamera(w - t) }
    public func dirToCamera(_ d: Vec3) -> Vec3 { Vec3(vdot(cx, d), vdot(cy, d), vdot(cz, d)) }
    public func dirToWorld(_ d: Vec3) -> Vec3 { cx * d.x + cy * d.y + cz * d.z }
}

/// Четыре угла в кадре. Порядок: левый верхний, правый верхний, правый нижний, левый нижний,
/// если смотреть на окно глазами (порядок наводит `orderQuad`).
public struct Quad: Codable, Equatable, Hashable, Sendable {
    public var tl, tr, br, bl: Pt
    public init(tl: Pt, tr: Pt, br: Pt, bl: Pt) { self.tl = tl; self.tr = tr; self.br = br; self.bl = bl }
    public init(_ p: [Pt]) { self.init(tl: p[0], tr: p[1], br: p[2], bl: p[3]) }
    public var points: [Pt] { [tl, tr, br, bl] }
    public var center: Pt { Pt((tl.x + tr.x + br.x + bl.x) / 4, (tl.y + tr.y + br.y + bl.y) / 4) }
    public var area: Double {
        let p = points
        var s = 0.0
        for i in 0..<4 { let a = p[i], b = p[(i + 1) % 4]; s += a.x * b.y - b.x * a.y }
        return abs(s) / 2
    }
    public var minSide: Double {
        let p = points
        return (0..<4).map { p[$0].distance(to: p[($0 + 1) % 4]) }.min() ?? 0
    }
    public func contains(_ q: Pt) -> Bool {
        let p = points
        var sign = 0.0
        for i in 0..<4 {
            let a = p[i], b = p[(i + 1) % 4]
            let c = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)
            if c == 0 { continue }
            if sign == 0 { sign = c } else if sign * c < 0 { return false }
        }
        return true
    }
    /// Углы стоят по кругу и фигура выпуклая.
    public var isConvex: Bool {
        let p = points
        var sign = 0.0
        for i in 0..<4 {
            let a = p[i], b = p[(i + 1) % 4], c = p[(i + 2) % 4]
            let z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
            if abs(z) < 1e-9 { return false }
            if sign == 0 { sign = z } else if sign * z < 0 { return false }
        }
        return true
    }
}

/// Плоскость в системе камеры: n·P = d, нормаль единичная.
public struct Plane: Codable, Equatable, Sendable {
    public var n: Vec3
    public var d: Double
    public init(n: Vec3, d: Double) { self.n = n; self.d = d }
    public func hit(_ ray: Vec3) -> Vec3? {
        let k = vdot(n, ray)
        guard abs(k) > 1e-9 else { return nil }
        let s = d / k
        return s > 0 ? ray * s : nil
    }
    public var normalised: Plane { d < 0 ? Plane(n: n * -1, d: -d) : self }
}

/// Собственный вектор симметричной матрицы 3x3 с наименьшим (или наибольшим) собственным числом, метод Якоби.
func eigenVector3(_ m: [[Double]], largest: Bool = false) -> Vec3 {
    var a = m
    var v: [[Double]] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    for _ in 0..<60 {
        var p = 0, q = 1, off = abs(a[0][1])
        if abs(a[0][2]) > off { p = 0; q = 2; off = abs(a[0][2]) }
        if abs(a[1][2]) > off { p = 1; q = 2; off = abs(a[1][2]) }
        if off < 1e-18 { break }
        let theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
        let t = (theta >= 0 ? 1.0 : -1.0) / (abs(theta) + (theta * theta + 1).squareRoot())
        let c = 1 / (t * t + 1).squareRoot(), s = t * c
        for k in 0..<3 {
            let x = a[k][p], y = a[k][q]
            a[k][p] = c * x - s * y; a[k][q] = s * x + c * y
        }
        for k in 0..<3 {
            let x = a[p][k], y = a[q][k]
            a[p][k] = c * x - s * y; a[q][k] = s * x + c * y
        }
        for k in 0..<3 {
            let x = v[k][p], y = v[k][q]
            v[k][p] = c * x - s * y; v[k][q] = s * x + c * y
        }
    }
    let e = [a[0][0], a[1][1], a[2][2]]
    let i = largest ? e.indices.max { e[$0] < e[$1] }! : e.indices.min { e[$0] < e[$1] }!
    return vnorm(Vec3(v[0][i], v[1][i], v[2][i]))
}

/// Плоскость по облаку точек с отсевом выбросов (точки лидара на раме).
public func fitPlane(_ pts: [Vec3], tolerance: Double = 0.012) -> (plane: Plane, inliers: Int, rms: Double)? {
    guard pts.count >= 12 else { return nil }
    var rng = SeededRandom(seed: 7)
    var best: [Int] = []
    for _ in 0..<200 {
        let a = pts[rng.int(pts.count)], b = pts[rng.int(pts.count)], c = pts[rng.int(pts.count)]
        let n = vcross(b - a, c - a)
        guard vlen(n) > 1e-6 else { continue }
        let u = vnorm(n), d = vdot(u, a)
        let ins = pts.indices.filter { abs(vdot(u, pts[$0]) - d) < tolerance }
        if ins.count > best.count { best = ins }
    }
    guard best.count >= 12 else { return nil }
    var mean = Vec3(0, 0, 0)
    for i in best { mean += pts[i] }
    mean /= Double(best.count)
    var m = [[Double]](repeating: [0, 0, 0], count: 3)
    for i in best {
        let q = pts[i] - mean
        let r = [q.x, q.y, q.z]
        for a in 0..<3 { for b in 0..<3 { m[a][b] += r[a] * r[b] } }
    }
    let n = eigenVector3(m)
    let plane = Plane(n: n, d: vdot(n, mean)).normalised
    var s = 0.0
    for i in best { let e = vdot(plane.n, pts[i]) - plane.d; s += e * e }
    return (plane, best.count, (s / Double(best.count)).squareRoot())
}

/// Повторяемый генератор, чтобы один и тот же снимок всегда давал один и тот же размер.
public struct SeededRandom: Sendable {
    var s: UInt64
    public init(seed: UInt64) { s = seed &+ 0x9E37_79B9_7F4A_7C15 }
    public mutating func next() -> UInt64 {
        s = s &+ 0x9E37_79B9_7F4A_7C15
        var z = s
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
    public mutating func unit() -> Double { Double(next() >> 11) / 9007199254740992.0 }
    public mutating func int(_ n: Int) -> Int { Int(next() % UInt64(n)) }
    public mutating func gauss() -> Double {
        (-2 * log(max(unit(), 1e-300))).squareRoot() * cos(2 * Double.pi * unit())
    }
}

public func median(_ v: [Double]) -> Double {
    guard !v.isEmpty else { return .nan }
    let s = v.sorted(), n = s.count
    return n % 2 == 1 ? s[n / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
}

public func percentile(_ v: [Double], _ p: Double) -> Double {
    guard !v.isEmpty else { return .nan }
    let s = v.sorted()
    let k = p * Double(s.count - 1)
    let i = Int(k), f = k - Double(i)
    return i + 1 < s.count ? s[i] * (1 - f) + s[i + 1] * f : s[i]
}
