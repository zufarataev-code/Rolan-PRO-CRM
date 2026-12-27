#if canImport(Vision)
import XCTest
@testable import MeasureCore

/// Идёт только на Mac: настоящий поиск Apple Vision на нарисованных окнах, от снимка до размера, без подсказок.
final class WindowFinderTests: XCTestCase {
    typealias R = DemoScene.Rect

    func check(_ name: String, _ panes: [R], _ ref: (Reference, Double, Double, Double), _ dist: Double, _ yaw: Double, _ pitch: Double) throws {
        var s = DemoScene(panes: panes, reference: (kind: ref.0, x: ref.1, y: ref.2, angle: ref.3))
        s.distance = dist; s.yaw = yaw; s.pitch = pitch
        let f = s.render(depth: false)
        let began = Date()
        let found = WindowFinder.find(in: f, reference: ref.0)
        let took = Date().timeIntervalSince(began)
        var line = "ПОИСК \(name): стёкол \(found.panes.count) из \(panes.count), \(found.reference == nil ? "масштаб НЕ найден" : "масштаб найден"), \(String(format: "%.1f", took)) с"
        defer {
            print(line)
            if found.panes.count != panes.count { // что именно увидел Vision, в дюймах окна
                for q in WindowFinder.candidates(in: f) { print("  кандидат", q.points.map { "\(Int($0.x)),\(Int($0.y))" }.joined(separator: " ")) }
                for q in s.trueQuads() { print("  стекло", q.points.map { "\(Int($0.x)),\(Int($0.y))" }.joined(separator: " ")) }
            }
        }
        XCTAssertEqual(found.panes.count, panes.count, name)
        guard found.panes.count == panes.count, let q = found.reference else { return XCTFail("\(name): нет карты или листа") }
        XCTAssertLessThan(q.center.distance(to: s.trueReference()!.center), 6, name)
        let r = try MeasureEngine().measure(frames: [f], panes: found.panes, reference: q, kind: ref.0).result
        for (p, t) in zip(r.panes, panes) {
            line += String(format: " | %.2f x %.2f -> %.2f x %.2f", t.w, t.h, p.size.width, p.size.height)
            XCTAssertLessThan(max(abs(p.size.width - t.w), abs(p.size.height - t.h)), 0.5, name)
        }
    }
    func testSample() throws { try check("две створки, карта", [R(0, 0, 34.5, 22.25), R(0, 25.25, 34.5, 28.75)], (.card, 17, 11, 4), 1.75, 6, -4) }
    func testPicture() throws { try check("глухое, карта", [R(0, 0, 36, 48)], (.card, 18, 14, 3), 1.6, 5, -3) }
    func testLetter() throws { try check("глухое, лист", [R(0, 0, 36, 48)], (.letter, 18, 16, 2), 1.6, 5, -3) }
    func testCells() throws {
        try check("ячейки 2x3, карта", [R(0, 0, 14, 16), R(15.5, 0, 14, 16), R(0, 17.5, 14, 16), R(15.5, 17.5, 14, 16), R(0, 35, 14, 16), R(15.5, 35, 14, 16)], (.card, 7, 8, 0), 1.6, -8, 5)
    }
    func testSide() throws { try check("сбоку, лист", [R(0, 0, 40, 56)], (.letter, 20, 20, 5), 1.9, 18, -6) }
    func testLarge() throws { try check("большое, лист", [R(0, 0, 66, 78)], (.letter, 30, 34, 0), 2.7, 4, 2) }
}
#endif
