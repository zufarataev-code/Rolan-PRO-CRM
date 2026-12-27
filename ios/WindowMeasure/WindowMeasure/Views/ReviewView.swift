import SwiftUI

/// Поле для рулетки: принимает 35.5 и 35 1/2.
struct InchField: View {
    let title: String
    @Binding var value: Double?
    @State private var text = ""
    @State private var bad = false
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.caption).foregroundStyle(Theme.soft)
            TextField("35 1/2", text: $text)
                .keyboardType(.numbersAndPunctuation).autocorrectionDisabled()
                .foregroundStyle(Theme.ink)
                .padding(.horizontal, 10).frame(minHeight: 44)
                .background(Theme.page, in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(bad ? Theme.warn : Theme.line, lineWidth: bad ? 2 : 1))
                .onChange(of: text) { _, t in
                    if t.trimmingCharacters(in: .whitespaces).isEmpty { value = nil; bad = false; return }
                    let v = Inches.parse(t).flatMap { Rules.validRange.contains($0) ? $0 : nil }
                    value = v; bad = v == nil
                }
            if bad { Text("От 4 до 600 дюймов").font(.caption2).foregroundStyle(Theme.warn) }
        }
        .onAppear { if let v = value { text = Inches.text(v).replacingOccurrences(of: "\"", with: "") } }
    }
}

struct PaneRow: View {
    @Binding var pane: PaneRecord
    let film: Film
    var body: some View {
        let status = pane.status(film)
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text("Стекло \(pane.no)").font(.subheadline.bold()).foregroundStyle(Theme.ink)
                Spacer()
                Label(status.title, systemImage: status == .needs_check ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    .font(.caption.bold()).foregroundStyle(status == .needs_check ? Theme.warn : Theme.good)
            }
            if pane.method != "manual" {
                Text("\(Inches.text(pane.width_in)) × \(Inches.text(pane.height_in))").font(.title2.bold()).foregroundStyle(Theme.ink)
                Text("Может ошибаться на ±\(Inches.text(pane.uncertainty_in)). Разброс кадров \(Inches.text(pane.spread_in)).")
                    .font(.caption).foregroundStyle(Theme.soft)
                if let w = pane.lidar_width_in, let h = pane.lidar_height_in {
                    Text("Лидар для сравнения: \(Inches.text(w)) × \(Inches.text(h))").font(.caption).foregroundStyle(Theme.soft)
                }
            }
            HStack(alignment: .top) {
                InchField(title: "Рулетка, ширина", value: $pane.tapeWidth)
                InchField(title: "Рулетка, высота", value: $pane.tapeHeight)
            }
            if pane.method != "manual", pane.tapeWidth != nil || pane.tapeHeight != nil {
                Text("Ошибка камеры: " + [pane.tapeWidth.map { "ширина \(signed(pane.width_in - $0))" }, pane.tapeHeight.map { "высота \(signed(pane.height_in - $0))" }].compactMap { $0 }.joined(separator: ", "))
                    .font(.caption.bold()).foregroundStyle(Theme.ink)
            }
            if let note = Rules.rollNote(film: film, width: pane.finalWidth, height: pane.finalHeight, uncertainty: pane.taped ? 0 : pane.uncertainty_in) {
                Text(note).font(.caption).foregroundStyle(Theme.warn)
            }
        }
    }
    private func signed(_ v: Double) -> String { (v * 16).rounded() > 0 ? "+" + Inches.text(v) : Inches.text(v) }
}

struct ReviewView: View {
    @EnvironmentObject private var store: JournalStore
    @StateObject private var model: ReviewModel
    let window: Int
    let film: Film
    let again: () -> Void
    let next: () -> Void
    @State private var record: WindowRecord?
    @State private var name = ""
    @State private var saved = false
    @Environment(\.dismiss) private var dismiss

    init(shoot: Shoot, source: ScaleSource, recess: Double, window: Int, film: Film, again: @escaping () -> Void, next: @escaping () -> Void) {
        _model = StateObject(wrappedValue: ReviewModel(shoot: shoot, source: source, recess: recess))
        self.window = window; self.film = film; self.again = again; self.next = next
    }
    private var shot: Int { store.shots(of: window).filter { $0.step != "manual" }.count + (saved ? 0 : 1) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    PhotoEditor(model: model).frame(height: 430).disabled(saved)
                    if !saved { tools }
                    if model.working { ProgressView("Считаю размер").foregroundStyle(Theme.ink).padding() }
                    if let e = model.error { note([e]) }
                    if record != nil { details }
                }.padding()
            }
            .background(Theme.page)
            .scrollDismissesKeyboard(.interactively)
            #if targetEnvironment(simulator)
            .defaultScrollAnchor(ProcessInfo.processInfo.arguments.contains("-demo-low") ? .bottom : .top)
            #endif
            .navigationTitle("Окно \(window), снимок \(shot)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Закрыть") { dismiss() } } }
            .safeAreaInset(edge: .bottom) { bottom }
        }
        .interactiveDismissDisabled()
        .onChange(of: model.result) { _, r in rebuild(r) }
    }

    private var tools: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Button("Добавить стекло") { model.addPane() }
                if model.source.reference != nil, model.reference == nil {
                    Button(model.source == .card ? "Показать карту" : "Показать лист") { model.addReference() }
                } else if model.panes.count > 1 {
                    Menu("Убрать стекло") { ForEach(model.panes.indices, id: \.self) { i in Button("Стекло \(i + 1)") { model.removePane(i) } } }
                }
            }.buttonStyle(SideButton()).menuStyle(.button)
            Toggle("Прижимать рамку к краю стекла", isOn: $model.snap).font(.subheadline).foregroundStyle(Theme.ink)
        }
    }

    @ViewBuilder private var details: some View {
        let r = Binding(get: { record! }, set: { record = $0 })
        if model.source.reference != nil, model.reference == nil {
            note([(model.source == .card ? "Карту" : "Лист") + " не нашёл. Размер посчитан лидаром, он грубее. Нажми «Показать " + (model.source == .card ? "карту»" : "лист»") + " и поставь жёлтую рамку сам."])
        }
        if !r.wrappedValue.warnings.isEmpty { note(r.wrappedValue.warnings) }
        Card {
            Text("Схема").font(.headline).foregroundStyle(Theme.ink)
            WindowScheme(panes: r.wrappedValue.panes).frame(height: 220)
            HStack {
                Text("Тип").foregroundStyle(Theme.soft)
                Spacer()
                Picker("Тип", selection: r.type) { ForEach(WindowType.allCases, id: \.self) { Text($0.title).tag($0) } }
            }.font(.subheadline)
            TextField("Комната или название", text: $name).foregroundStyle(Theme.ink)
                .padding(.horizontal, 10).frame(minHeight: 44).background(Theme.page, in: RoundedRectangle(cornerRadius: 10))
        }
        ForEach(r.panes) { $p in Card { PaneRow(pane: $p, film: film) } }
    }

    private func note(_ lines: [String]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(lines, id: \.self) { Label($0, systemImage: "exclamationmark.triangle.fill") }
        }
        .font(.subheadline).foregroundStyle(Theme.warn).padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(red: 1, green: 0.96, blue: 0.88), in: RoundedRectangle(cornerRadius: 12))
    }

    private var bottom: some View {
        VStack(spacing: 8) {
            if saved {
                Button("Следующее окно", action: next).buttonStyle(MainButton())
                Button("Снять это окно ещё раз", action: again).buttonStyle(SideButton())
            } else {
                Button("Сохранить") { save() }.buttonStyle(MainButton()).disabled(record == nil || model.working)
            }
        }.padding(.horizontal).padding(.vertical, 10).background(.white)
    }

    private func rebuild(_ r: WindowResult?) {
        guard let r else { record = nil; return }
        let old = record, last = store.shots(of: window).last
        var n = WindowRecord(window: window, shot: shot, name: "", film: film, type: Rules.suggestType(r.panes.map(\.size)), result: r, seconds: model.seconds ?? 0,
                             date: Date(timeIntervalSince1970: Date().timeIntervalSince1970.rounded()))
        // Размер рулеткой вводят один раз на окно, дальше он переходит в следующие снимки.
        let source = old ?? last
        if let s = source, s.panes.count == n.panes.count {
            n.type = s.type
            for i in n.panes.indices { n.panes[i].tapeWidth = s.panes[i].tapeWidth; n.panes[i].tapeHeight = s.panes[i].tapeHeight }
        }
        if name.isEmpty { name = last?.name ?? "" }
        record = n
        #if targetEnvironment(simulator)
        // Снимок экрана журнала в облачной сборке: рулетка вписана, окно сохранено.
        if ProcessInfo.processInfo.arguments.contains("-demo-save"), !saved {
            for (i, t) in [(34.5, 22.25), (34.5, 28.75)].enumerated() where i < n.panes.count { n.panes[i].tapeWidth = t.0; n.panes[i].tapeHeight = t.1 }
            record = n; name = "Кухня"
            save()
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { dismiss() }
        }
        #endif
    }
    private func save() {
        guard var r = record else { return }
        r.name = name
        store.add(r, photo: model.shoot.photo)
        saved = true
    }
}
