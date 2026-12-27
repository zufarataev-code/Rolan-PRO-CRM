#if canImport(Vision)
import CoreGraphics
import Foundation
import Vision

/// Поиск стёкол и карты на самом телефоне (Apple Vision). Интернет не нужен.
public enum WindowFinder {
    /// Сначала весь кадр и его части. Карта издалека мала, поэтому её отдельно ищем крупным планом внутри стёкол.
    /// `quick` для живой картинки: части кадра пропускаем, чтобы рамки не отставали. Снимок всегда разбирается полностью.
    public static func find(in f: Frame, reference kind: Reference?, quick: Bool = false) -> PaneSelector.Selection {
        let all = quick ? rectangles(in: f.gray, up: f.upInImage, minSize: 0.05) : candidates(in: f)
        var s = PaneSelector.select(all, image: f.gray, k: f.k, reference: kind)
        guard let kind, s.reference == nil, !s.panes.isEmpty else { return s }
        let near = PaneSelector.tiles(over: s.panes, width: f.gray.width, height: f.gray.height).flatMap { closeUp($0, f, minSize: 0.1) }
        s.reference = PaneSelector.reference(among: near, panes: s.panes, image: f.gray, k: f.k, kind: kind)
        return s
    }

    static func candidates(in f: Frame) -> [Quad] {
        rectangles(in: f.gray, up: f.upInImage, minSize: 0.05)
            + PaneSelector.overview(width: f.gray.width, height: f.gray.height).flatMap { closeUp($0, f, minSize: 0.2) }
    }

    private static func closeUp(_ t: (x: Int, y: Int, side: Int), _ f: Frame, minSize: Float) -> [Quad] {
        rectangles(in: f.gray.crop(x: t.x, y: t.y, width: t.side, height: t.side), up: f.upInImage, minSize: minSize)
            .map { q in Quad(q.points.map { Pt($0.x + Double(t.x), $0.y + Double(t.y)) }) }
    }

    static func rectangles(in gray: GrayImage, up: Pt, minSize: Float) -> [Quad] {
        guard let provider = CGDataProvider(data: Data(gray.px) as CFData),
              let image = CGImage(width: gray.width, height: gray.height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: gray.width,
                                  space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent) else { return [] }
        let request = VNDetectRectanglesRequest()
        request.maximumObservations = 24
        request.minimumAspectRatio = 0.12
        request.maximumAspectRatio = 1
        request.minimumSize = minSize
        request.quadratureTolerance = 25
        request.minimumConfidence = 0.4
        do { try VNImageRequestHandler(cgImage: image, options: [:]).perform([request]) } catch { return [] }
        let w = Double(gray.width), h = Double(gray.height)
        return (request.results ?? []).map { r in
            let corners: [CGPoint] = [r.topLeft, r.topRight, r.bottomRight, r.bottomLeft]
            let p: [Pt] = corners.map { c in Pt(Double(c.x) * w, (1.0 - Double(c.y)) * h) }
            return MeasureEngine.orderQuad(p, up: up)
        }
    }
}
#endif
