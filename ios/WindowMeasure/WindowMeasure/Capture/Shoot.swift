import ARKit
import CoreImage
import UIKit

/// Одна съёмка: главный кадр (самый резкий) стоит первым.
struct Shoot: Identifiable {
    let id = UUID()
    var frames: [Frame]
    var photo: UIImage // уже повёрнут как видит глаз
    var started: Date
}

extension GrayImage {
    init?(_ buffer: CVPixelBuffer) {
        guard CVPixelBufferGetPlaneCount(buffer) >= 1, CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0) else { return nil }
        let w = CVPixelBufferGetWidthOfPlane(buffer, 0), h = CVPixelBufferGetHeightOfPlane(buffer, 0), row = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
        let bytes = [UInt8](unsafeUninitializedCapacity: w * h) { out, n in
            for y in 0..<h { memcpy(out.baseAddress! + y * w, base + y * row, w) }
            n = w * h
        }
        self.init(width: w, height: h, px: bytes)
    }
    /// Чем больше, тем резче кадр.
    var sharpness: Double {
        var s = 0.0
        for y in stride(from: 4, to: height - 4, by: 7) {
            for x in stride(from: 4, to: width - 4, by: 7) {
                let i = y * width + x
                let gx = Double(px[i + 2]) - Double(px[i - 2]), gy = Double(px[i + 2 * width]) - Double(px[i - 2 * width])
                s += min(gx * gx + gy * gy, 10_000)
            }
        }
        return s
    }
}

extension DepthMap {
    init?(_ d: ARDepthData) {
        let m = d.depthMap
        guard let c = d.confidenceMap else { return nil }
        let w = CVPixelBufferGetWidth(m), h = CVPixelBufferGetHeight(m)
        guard CVPixelBufferGetWidth(c) == w, CVPixelBufferGetHeight(c) == h else { return nil }
        CVPixelBufferLockBaseAddress(m, .readOnly); CVPixelBufferLockBaseAddress(c, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(m, .readOnly); CVPixelBufferUnlockBaseAddress(c, .readOnly) }
        guard let mb = CVPixelBufferGetBaseAddress(m), let cb = CVPixelBufferGetBaseAddress(c) else { return nil }
        let mr = CVPixelBufferGetBytesPerRow(m), cr = CVPixelBufferGetBytesPerRow(c)
        var metres = [Float](repeating: 0, count: w * h), conf = [UInt8](repeating: 0, count: w * h)
        for y in 0..<h {
            let a = (mb + y * mr).assumingMemoryBound(to: Float32.self), b = (cb + y * cr).assumingMemoryBound(to: UInt8.self)
            for x in 0..<w { metres[y * w + x] = a[x]; conf[y * w + x] = b[x] }
        }
        self.init(width: w, height: h, metres: metres, confidence: conf)
    }
}

extension Frame {
    init?(_ f: ARFrame, withDepth: Bool) {
        guard let gray = GrayImage(f.capturedImage) else { return nil }
        let k = f.camera.intrinsics, t = f.camera.transform
        func v(_ c: SIMD4<Float>) -> Vec3 { Vec3(Double(c.x), Double(c.y), Double(c.z)) }
        self.init(gray: gray,
                  k: Intrinsics(fx: Double(k.columns.0.x), fy: Double(k.columns.1.y), cx: Double(k.columns.2.x), cy: Double(k.columns.2.y)),
                  pose: Pose(cx: v(t.columns.0), cy: v(t.columns.1), cz: v(t.columns.2), t: v(t.columns.3)),
                  depth: withDepth ? f.sceneDepth.flatMap { DepthMap($0) } : nil)
    }
}

enum Photo {
    private static let context = CIContext()
    static func upright(_ buffer: CVPixelBuffer) -> UIImage? {
        let ci = CIImage(cvPixelBuffer: buffer).oriented(.right)
        return context.createCGImage(ci, from: ci.extent).map { UIImage(cgImage: $0) }
    }
    static func upright(_ g: GrayImage) -> UIImage? {
        guard let p = CGDataProvider(data: Data(g.px) as CFData),
              let cg = CGImage(width: g.width, height: g.height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: g.width, space: CGColorSpaceCreateDeviceGray(),
                               bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: p, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        else { return nil }
        let ci = CIImage(cgImage: cg).oriented(.right)
        return context.createCGImage(ci, from: ci.extent).map { UIImage(cgImage: $0) }
    }
}

/// Матрица телефона лежит на боку. Здесь перевод «кадр матрицы ↔ снимок, как видит глаз».
struct ScreenMap {
    var sensorWidth: Double, sensorHeight: Double, scale: Double
    func toView(_ p: Pt) -> CGPoint { CGPoint(x: (sensorHeight - p.y) * scale, y: p.x * scale) }
    func toSensor(_ p: CGPoint) -> Pt { Pt(p.y / scale, sensorHeight - p.x / scale) }
}
