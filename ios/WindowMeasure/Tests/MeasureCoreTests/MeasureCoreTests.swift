import XCTest
@testable import MeasureCore

final class MeasureCoreTests: XCTestCase {
    typealias R = DemoScene.Rect

    /// Рамка, которую поставила бы камера: в нескольких пикселях от настоящего края.
    func rough(_ q: Quad, _ seed: UInt64, _ px: Double) -> Quad {
        var r = SeededRandom(seed: seed)
        return Quad(q.points.map { Pt($0.x + (r.unit() * 2 - 1) * px, $0.y + (r.unit() * 2 - 1) * px) })
    }

    func testOrder() {
        // Телефон вертикально: «вверх» в кадре это минус x.
        let s = DemoScene.sample
        let up = Frame(gray: GrayImage(width: 1, height: 1, px: [0]), k: s.k, pose: s.pose(jitter: Vec3(0, 0, 0))).upInImage
        XCTAssertLessThan(up.x, -0.99)
        let q = s.trueQuads()[0]
        for perm in [[2, 0, 3, 1], [3, 2, 1, 0], [1, 2, 3, 0]] {
            XCTAssertEqual(MeasureEngine.orderQuad(perm.map { q.points[$0] }, up: up), q)
        }
    }

    func testExactCornersGiveExactSize() throws {
        // Без шума и поиска краёв геометрия обязана сойтись точно.
        for (yaw, pitch) in [(0.0, 0.0), (18.0, -9.0), (-25.0, 12.0)] {
            var s = DemoScene(panes: [R(0, 0, 47.3125, 58.5)], reference: (.card, 20, 25, 30))
            s.yaw = yaw; s.pitch = pitch; s.distance = 2.1
            let f = Frame(gray: GrayImage(width: 1, height: 1, px: [0]), k: s.k, pose: s.pose(jitter: Vec3(0, 0, 0)))
            let r = try MeasureEngine(snapToEdges: false).measure(frames: [f], panes: s.trueQuads(), reference: s.trueReference(), kind: .card).result
            XCTAssertEqual(r.panes[0].size.width, 47.3125, accuracy: 1e-6)
            XCTAssertEqual(r.panes[0].size.height, 58.5, accuracy: 1e-6)
            XCTAssertEqual(r.panes[0].size.diag1, r.panes[0].size.diag2, accuracy: 1e-6)
        }
    }

    func testEdgeRefinerFindsVisibleGlass() {
        let s = DemoScene.sample
        let f = s.render(depth: false)
        for (i, q) in s.trueQuads().enumerated() {
            let r = EdgeRefiner(search: 16, preference: .innermost).refine(rough(q, UInt64(i + 3), 6), in: f.gray)
            XCTAssertGreaterThan(r.worst, 0.5)
            for (a, b) in zip(r.quad.points, q.points) { XCTAssertLessThan(a.distance(to: b), 0.5, "стекло \(i) угол") }
        }
    }

    /// Вся цепочка на нарисованных окнах: рамка неточная, шум, рука дрожит.
    func testWholeChain() throws {
        var cases: [(String, DemoScene, Reference?)] = []
        func add(_ name: String, _ panes: [R], _ ref: (Reference, Double, Double, Double)?, _ dist: Double, _ yaw: Double, _ pitch: Double) {
            var s = DemoScene(panes: panes, reference: ref.map { (kind: $0.0, x: $0.1, y: $0.2, angle: $0.3) })
            s.distance = dist; s.yaw = yaw; s.pitch = pitch
            cases.append((name, s, ref?.0))
        }
        add("глухое, карта", [R(0, 0, 36, 48)], (.card, 18, 14, 3), 1.6, 5, -3)
        add("глухое, лист", [R(0, 0, 36, 48)], (.letter, 18, 16, 2), 1.6, 5, -3)
        add("глухое, лидар", [R(0, 0, 36, 48)], nil, 1.6, 5, -3)
        add("две створки, карта", [R(0, 0, 34.5, 22.25), R(0, 25.25, 34.5, 28.75)], (.card, 17, 11, 4), 1.75, 6, -4)
        add("две створки, лидар", [R(0, 0, 34.5, 22.25), R(0, 25.25, 34.5, 28.75)], nil, 1.75, 6, -4)
        add("ячейки 2x3, карта", [R(0, 0, 14, 16), R(15.5, 0, 14, 16), R(0, 17.5, 14, 16), R(15.5, 17.5, 14, 16), R(0, 35, 14, 16), R(15.5, 35, 14, 16)], (.card, 7, 8, 0), 1.6, -8, 5)
        add("сбоку 18°, лист", [R(0, 0, 40, 56)], (.letter, 20, 20, 5), 1.9, 18, -6)
        add("большое, лист", [R(0, 0, 66, 78)], (.letter, 30, 34, 0), 2.7, 4, 2)

        var report = "случай | настоящий | камера | ошибка | разброс | ожидаемая ±\n"
        for (name, s, kind) in cases {
            let frames = s.burst(8, depth: kind == nil)
            let quads = s.trueQuads().enumerated().map { rough($1, UInt64($0 + 1), 5) }
            let ref = s.trueReference().map { rough($0, 9, 3) }
            let r = try MeasureEngine().measure(frames: frames, panes: quads, reference: ref, kind: kind).result
            XCTAssertEqual(r.panes.count, s.panes.count)
            for (p, t) in zip(r.panes, s.panes) {
                let ew = p.size.width - t.w, eh = p.size.height - t.h
                report += name + String(format: " | %.3f x %.3f | %.3f x %.3f | %+.3f %+.3f | %.3f | %.2f\n", t.w, t.h, p.size.width, p.size.height, ew, eh, p.spread, p.uncertainty)
                XCTAssertGreaterThanOrEqual(p.framesUsed, 6, name)
                XCTAssertLessThan(max(abs(ew), abs(eh)), kind == nil ? 0.5 : 0.25, name)
                XCTAssertLessThan(max(abs(ew), abs(eh)), p.uncertainty, "\(name): ошибка больше обещанной")
            }
        }
        print("ТАБЛИЦА\n" + report + "КОНЕЦ")
    }

    func testNoScale() {
        let s = DemoScene(panes: [R(0, 0, 36, 48)])
        let f = Frame(gray: GrayImage(width: 1, height: 1, px: [0]), k: s.k, pose: s.pose(jitter: Vec3(0, 0, 0)))
        XCTAssertThrowsError(try MeasureEngine(snapToEdges: false).measure(frames: [f], panes: s.trueQuads(), reference: nil, kind: .card)) {
            XCTAssertEqual($0 as? MeasureError, .noScale)
        }
    }

    func testWrongReferenceIsRefused() {
        var s = DemoScene(panes: [R(0, 0, 36, 48)], reference: (.letter, 18, 20, 0))
        s.yaw = 3
        let f = Frame(gray: GrayImage(width: 1, height: 1, px: [0]), k: s.k, pose: s.pose(jitter: Vec3(0, 0, 0)))
        // На стекле лист, а выбрана карта: пропорции другие, размер выдавать нельзя.
        XCTAssertThrowsError(try MeasureEngine(snapToEdges: false).measure(frames: [f], panes: s.trueQuads(), reference: s.trueReference(), kind: .card)) {
            XCTAssertEqual($0 as? MeasureError, .referenceDistorted)
        }
    }

    func testSelector() {
        let s = DemoScene.sample
        let ps = s.pose(jitter: Vec3(0, 0, 0))
        func q(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> Quad {
            Quad([(x, y), (x + w, y), (x + w, y + h), (x, y + h)].map { s.k.project(ps.toCamera(s.world($0.0, $0.1)))! })
        }
        let panes = s.trueQuads(), card = s.trueReference()!
        let frame = q(-2.4, -2.4, 39.3, 58.8), house = q(20, 34, 8, 10), dup = q(0.05, 0.05, 34.4, 22.15)
        let r = PaneSelector.select([house, card, panes[1], frame, dup, panes[0]], k: s.k, reference: .card)
        XCTAssertEqual(r.panes, panes)
        XCTAssertEqual(r.reference, card)
    }

    /// На стене и на стекле «найдены» прямоугольники, которых нет. Остаться должны только настоящие стёкла и карта.
    func testSelectorDropsPhantoms() {
        let s = DemoScene.sample
        let f = s.render(depth: false)
        func box(_ x: Double, _ y: Double, _ a: Double, _ turn: Double) -> Quad {
            Quad([45.0, 135, 225, 315].map { d in Pt(x + a * cos((d + turn) * .pi / 180), y + a * sin((d + turn) * .pi / 180)) })
        }
        let wall = [box(160, 1300, 60, 20), box(240, 90, 70, 0), box(700, 200, 60, 10)]
        let onGlass = box(s.trueQuads()[0].center.x + 90, s.trueQuads()[0].center.y - 200, 60, 0)
        let real = s.trueQuads().enumerated().map { rough($1, UInt64($0 + 1), 6) }, card = rough(s.trueReference()!, 9, 3)
        let r = PaneSelector.select(wall + [onGlass] + real + [card], image: f.gray, k: f.k, reference: .card)
        XCTAssertEqual(r.panes.count, 2)
        XCTAssertNotNil(r.reference)
        if let q = r.reference { XCTAssertLessThan(q.center.distance(to: s.trueReference()!.center), 2) }
        for t in PaneSelector.tiles(over: r.panes, width: 1920, height: 1440) {
            XCTAssertTrue(t.x >= 0 && t.y >= 0 && t.x + t.side <= 1920 && t.y + t.side <= 1440)
        }
    }

    func testPlaneFitIgnoresWall() {
        var rng = SeededRandom(seed: 2), pts: [Vec3] = []
        for i in 0..<300 {
            let x = rng.unit(), y = rng.unit()
            pts.append(Vec3(x, y, -1.5 + (i % 4 == 0 ? -0.09 : 0) + 0.004 * rng.gauss()))
        }
        let f = fitPlane(pts)!
        XCTAssertEqual(f.plane.d, 1.5, accuracy: 0.004)
        XCTAssertGreaterThan(abs(f.plane.n.z), 0.9999)
    }

    func testInches() {
        XCTAssertEqual(Inches.text(35.4375), "35 7/16\"")
        XCTAssertEqual(Inches.text(35.99), "36\"")
        XCTAssertEqual(Inches.text(0.5), "1/2\"")
        XCTAssertEqual(Inches.text(-0.25), "−1/4\"")
        for (s, v) in [("35.5", 35.5), ("35,5", 35.5), ("35 1/2", 35.5), ("35-7/16", 35.4375), ("7/8", 0.875), ("40\"", 40)] {
            XCTAssertEqual(Inches.parse(s) ?? -1, v, accuracy: 1e-9, s)
        }
        for s in ["", "abc", "35 5/4", "1/0", "3 4 5"] { XCTAssertNil(Inches.parse(s), s) }
    }

    func testRules() {
        func st(_ f: Film, _ sp: Double, _ w: Double, _ h: Double, taped: Bool = false) -> PaneStatus {
            Rules.status(film: f, spread: sp, uncertainty: 0.2, width: w, height: h, taped: taped)
        }
        XCTAssertEqual(st(.solar, 0.1, 36, 48), .accepted)
        XCTAssertEqual(st(.solar, 0.3, 36, 48), .needs_check)
        XCTAssertEqual(st(.solar, 0.1, 54.1, 70), .needs_check) // 54.1 + 6 рядом с рулоном 60
        XCTAssertEqual(st(.smart, 0.01, 36, 48), .needs_check)
        XCTAssertEqual(st(.smart, 0.01, 36, 48, taped: true), .checked)
        XCTAssertEqual(st(.solar, 0.1, 3, 48), .needs_check)
        XCTAssertEqual(st(.solar, 0.1, 601, 48, taped: true), .needs_check)
        XCTAssertNotNil(Rules.rollNote(film: .solar, width: 70, height: 90, uncertainty: 0.2))
        XCTAssertNil(Rules.rollNote(film: .solar, width: 36, height: 90, uncertainty: 0.2))
    }

    func testTypes() {
        func p(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> PaneSize {
            PaneSize(widths: [w, w, w], heights: [h, h, h], diag1: 0, diag2: 0, x: x, y: y)
        }
        XCTAssertEqual(Rules.suggestType([p(0, 0, 36, 48)]), .picture)
        XCTAssertEqual(Rules.suggestType([p(0, 0, 36, 24), p(0, 27, 36, 24)]), .single_hung)
        XCTAssertEqual(Rules.suggestType([p(0, 0, 36, 10), p(0, 13, 36, 50)]), .transom)
        XCTAssertEqual(Rules.suggestType([p(0, 0, 24, 48), p(27, 0, 24, 48)]), .casement_double)
        XCTAssertEqual(Rules.suggestType([p(0, 0, 14, 16), p(15, 0, 14, 16), p(0, 17, 14, 16), p(15, 17, 14, 16), p(0, 34, 14, 16), p(15, 34, 14, 16)]), .french_window)
    }

    func testExport() throws {
        let s = DemoScene.sample
        let f = Frame(gray: GrayImage(width: 1, height: 1, px: [0]), k: s.k, pose: s.pose(jitter: Vec3(0, 0, 0)))
        let r = try MeasureEngine(snapToEdges: false).measure(frames: [f], panes: s.trueQuads(), reference: s.trueReference(), kind: .card).result
        var rec = WindowRecord(window: 1, shot: 1, name: "Кухня; \"левое\"", film: .solar, type: .single_hung, result: r, seconds: 12.4)
        rec.panes[0].tapeWidth = 34.625
        let t = TestTable(records: [rec])
        let csv = t.csv()
        XCTAssertEqual(csv.split(separator: "\n").count, 3)
        XCTAssertTrue(csv.contains("\"Кухня; \"\"левое\"\"\""))
        XCTAssertTrue(csv.contains("-0.125"))
        let sum = t.summary
        XCTAssertEqual(sum.windowsChecked, 0) // высоту ещё не проверили
        XCTAssertEqual(sum.sizes, 1)
        XCTAssertEqual(sum.maxError, 0.125, accuracy: 1e-6)
        let back = try JSONDecoder.app.decode(TestTable.self, from: t.json())
        XCTAssertEqual(back, t)
    }
}
