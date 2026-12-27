import CoreGraphics
import Foundation
import Vision

/// Поиск прямоугольников на самом телефоне (Apple Vision). Интернет не нужен.
enum RectangleDetector {
    static func find(in gray: GrayImage, up: Pt) -> [Quad] {
        guard let provider = CGDataProvider(data: Data(gray.px) as CFData),
              let image = CGImage(width: gray.width, height: gray.height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: gray.width,
                                  space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent) else { return [] }
        let request = VNDetectRectanglesRequest()
        request.maximumObservations = 24
        request.minimumAspectRatio = 0.12
        request.maximumAspectRatio = 1
        request.minimumSize = 0.05
        request.quadratureTolerance = 25
        request.minimumConfidence = 0.4
        do { try VNImageRequestHandler(cgImage: image, options: [:]).perform([request]) } catch { return [] }
        let w = Double(gray.width), h = Double(gray.height)
        return (request.results ?? []).map { r in
            let p = [r.topLeft, r.topRight, r.bottomRight, r.bottomLeft].map { Pt($0.x * w, (1 - $0.y) * h) }
            return MeasureEngine.orderQuad(p, up: up)
        }
    }
}
