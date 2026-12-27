import SwiftUI

/// Снимок с рамками. Угол двигают пальцем, рядом показывается увеличение.
struct PhotoEditor: View {
    @ObservedObject var model: ReviewModel
    @State private var drag: (pane: Int?, corner: Int)?
    @State private var grab: CGSize = .zero

    var body: some View {
        GeometryReader { geo in
            let g = model.gray
            let scale = min(geo.size.width / Double(g.height), geo.size.height / Double(g.width))
            let map = ScreenMap(sensorWidth: Double(g.width), sensorHeight: Double(g.height), scale: scale)
            let size = CGSize(width: Double(g.height) * scale, height: Double(g.width) * scale)
            ZStack(alignment: .topLeading) {
                Image(uiImage: model.shoot.photo).resizable().frame(width: size.width, height: size.height)
                ForEach(Array(model.panes.enumerated()), id: \.offset) { i, q in
                    let p = q.points.map(map.toView)
                    QuadShape(points: p).stroke(Theme.pane, lineWidth: 2.5)
                    Text("\(i + 1)").font(.footnote.bold()).foregroundStyle(Theme.ink)
                        .frame(width: 24, height: 24).background(Theme.pane, in: Circle()).position(map.toView(q.tl.lerp(q.br, 0.2)))
                    handles(p, pane: i, map: map, color: Theme.pane)
                }
                if let r = model.reference, model.source.reference != nil {
                    let p = r.points.map(map.toView)
                    QuadShape(points: p).stroke(Theme.reference, lineWidth: 2.5)
                    handles(p, pane: nil, map: map, color: Theme.reference)
                }
                if let d = drag, let q = d.pane.map({ model.panes[$0] }) ?? model.reference {
                    loupe(at: map.toView(q.points[d.corner]), size: size)
                }
            }
            .frame(width: size.width, height: size.height)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .coordinateSpace(name: "photo")
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }

    private func handles(_ p: [CGPoint], pane: Int?, map: ScreenMap, color: Color) -> some View {
        // На маленькой карте кружки меньше, чтобы не закрывать её края.
        let small = min(hypot(p[1].x - p[0].x, p[1].y - p[0].y), hypot(p[2].x - p[1].x, p[2].y - p[1].y)) < 40
        return ForEach(0..<4, id: \.self) { c in
            Circle().strokeBorder(color, lineWidth: small ? 1.5 : 2.5).background(Circle().fill(.black.opacity(0.25)))
                .frame(width: small ? 9 : 18, height: small ? 9 : 18)
                .frame(width: 44, height: 44).contentShape(Circle())
                .position(p[c])
                .gesture(
                    DragGesture(minimumDistance: 2, coordinateSpace: .named("photo"))
                        .onChanged { v in
                            if drag == nil {
                                drag = (pane, c)
                                grab = CGSize(width: p[c].x - v.startLocation.x, height: p[c].y - v.startLocation.y)
                            }
                            model.move(pane: pane, corner: c, to: map.toSensor(CGPoint(x: v.location.x + grab.width, y: v.location.y + grab.height)))
                        }
                        .onEnded { _ in drag = nil; model.measure() }
                )
                .accessibilityLabel(pane.map { "Угол \(c + 1) стекла \($0 + 1)" } ?? "Угол \(c + 1) карты")
        }
    }

    private func loupe(at p: CGPoint, size: CGSize) -> some View {
        let z: CGFloat = 4, d: CGFloat = 120
        let side: CGFloat = d / 2 + 8
        let x: CGFloat = p.x < size.width / 2 ? size.width - side : side
        let y: CGFloat = p.y < size.height / 2 ? size.height - side : side
        return Image(uiImage: model.shoot.photo).resizable()
            .frame(width: size.width * z, height: size.height * z)
            .offset(x: d / 2 - p.x * z, y: d / 2 - p.y * z)
            .frame(width: d, height: d, alignment: .topLeading)
            .clipShape(Circle())
            .overlay(Circle().stroke(.white, lineWidth: 3))
            .overlay { Path { q in q.move(to: CGPoint(x: d / 2, y: 0)); q.addLine(to: CGPoint(x: d / 2, y: d)); q.move(to: CGPoint(x: 0, y: d / 2)); q.addLine(to: CGPoint(x: d, y: d / 2)) }.stroke(Theme.reference, lineWidth: 1) }
            // Лупа уходит в другой угол, чтобы палец её не закрывал.
            .position(x: x, y: y)
            .allowsHitTesting(false)
    }
}

/// Схема окна в масштабе.
struct WindowScheme: View {
    let panes: [PaneRecord]
    var body: some View {
        GeometryReader { geo in
            let w = panes.map { $0.x_in + $0.width_in }.max() ?? 1, h = panes.map { $0.y_in + $0.height_in }.max() ?? 1
            let s = min((geo.size.width - 8) / w, (geo.size.height - 8) / h)
            let ox = (geo.size.width - w * s) / 2, oy = (geo.size.height - h * s) / 2
            ForEach(panes) { p in
                ZStack {
                    Rectangle().fill(Color(red: 0.86, green: 0.94, blue: 0.96))
                    Rectangle().strokeBorder(Theme.ink, lineWidth: 2)
                    VStack(spacing: 1) {
                        Text("\(p.no)").font(.caption2.bold()).foregroundStyle(Theme.accent)
                        Text(Inches.text(p.finalWidth)); Text("× " + Inches.text(p.finalHeight))
                    }
                    .font(.footnote.weight(.semibold)).foregroundStyle(Theme.ink).minimumScaleFactor(0.5).lineLimit(1).padding(4)
                }
                .frame(width: p.width_in * s, height: p.height_in * s)
                .position(x: ox + (p.x_in + p.width_in / 2) * s, y: oy + (p.y_in + p.height_in / 2) * s)
            }
        }
    }
}
