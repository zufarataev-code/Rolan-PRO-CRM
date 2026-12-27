import SwiftUI

struct JournalView: View {
    @EnvironmentObject private var store: JournalStore
    @AppStorage("film") private var film = Film.solar
    @AppStorage("source") private var sourceRaw = ScaleSource.card.rawValue
    @AppStorage("recess") private var recess = 0.5
    @State private var camera = false
    @State private var shoot: Shoot?
    @State private var window: Int?
    @State private var manual = false
    @State private var open: WindowRecord?
    @State private var file: ExportFile?

    private var source: ScaleSource {
        let s = ScaleSource(rawValue: sourceRaw) ?? .card
        return s == .lidar && !CameraModel.hasLidar ? .card : s
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    summary
                    settings
                    if store.table.records.isEmpty {
                        Card { Text("Здесь появятся снятые окна. Сними первое, потом впиши размер с рулетки, и приложение покажет ошибку камеры.").font(.subheadline).foregroundStyle(Theme.soft) }
                    }
                    ForEach(store.table.records.reversed()) { r in
                        Button { open = r } label: { row(r) }.buttonStyle(.plain)
                    }
                }.padding()
            }
            .background(Theme.page)
            .navigationTitle("Замер камерой")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button("Таблица для Excel", systemImage: "tablecells") { file = store.exportFile(csv: true).map(ExportFile.init) }
                        Button("Файл для CRM (JSON)", systemImage: "doc") { file = store.exportFile(csv: false).map(ExportFile.init) }
                        Button("Ввести окно рукой", systemImage: "pencil") { manual = true }
                    } label: { Image(systemName: "ellipsis.circle").font(.title3) }.accessibilityLabel("Ещё")
                }
            }
            .safeAreaInset(edge: .bottom) {
                Button("Замерить окно") { window = nil; begin() }.buttonStyle(MainButton())
                    .padding(.horizontal).padding(.vertical, 10).background(.white)
            }
        }
        .fullScreenCover(isPresented: $camera) {
            CameraView(source: source) { s in camera = false; present(s) }
        }
        .sheet(item: $shoot) { s in
            ReviewView(shoot: s, source: source, recess: recess, window: window ?? store.nextWindow, film: film,
                       again: { reopen(same: true) }, next: { reopen(same: false) })
        }
        .sheet(item: $open) { RecordView(record: $0) }
        .sheet(isPresented: $manual) { ManualView(film: film) }
        .sheet(item: $file) { ShareSheet(url: $0.url) }
        .alert("Внимание", isPresented: Binding(get: { store.problem != nil }, set: { if !$0 { store.problem = nil } })) { Button("Понятно") {} } message: { Text(store.problem ?? "") }
        #if targetEnvironment(simulator)
        .task { if ProcessInfo.processInfo.arguments.contains("-demo") { begin() } }
        #endif
    }

    private func begin() {
        if window == nil { window = store.nextWindow }
        #if targetEnvironment(simulator)
        // В симуляторе камеры нет: берём нарисованное окно с известным размером 34 1/2 × 22 1/4 и 34 1/2 × 28 3/4.
        let started = Date()
        Task {
            let frames = await Task.detached { DemoScene.sample.burst(6, depth: false) }.value
            if let p = Photo.upright(frames[0].gray) { shoot = Shoot(frames: frames, photo: p, started: started) }
        }
        #else
        camera = true
        #endif
    }
    /// Лист нельзя открыть, пока закрывается камера.
    private func present(_ s: Shoot) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { shoot = s } }
    private func reopen(same: Bool) {
        if !same { window = nil }
        shoot = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { begin() }
    }

    private var summary: some View {
        let s = store.table.summary
        return Card {
            HStack {
                Text("Проверка точности").font(.headline).foregroundStyle(Theme.ink)
                Spacer()
                Text("\(s.windowsChecked) из 20 окон").font(.subheadline.bold()).foregroundStyle(Theme.accent)
            }
            ProgressView(value: Double(min(s.windowsChecked, 20)), total: 20)
            if s.sizes > 0 {
                HStack(alignment: .top) {
                    stat("Обычно ошибка", Inches.text(s.meanError))
                    stat("Худшая", Inches.text(s.maxError))
                    stat("До 1/4\"", "\(Int((s.withinQuarter * 100).rounded()))%")
                    stat("На окно", "\(Int(s.meanSeconds.rounded())) с")
                }
            } else {
                Text("Размеров с рулетки пока нет").font(.subheadline).foregroundStyle(Theme.soft)
            }
        }
    }
    private func stat(_ t: String, _ v: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(v).font(.title3.bold()).foregroundStyle(Theme.ink)
            Text(t).font(.caption).foregroundStyle(Theme.soft)
        }.frame(maxWidth: .infinity, alignment: .leading).lineLimit(1).minimumScaleFactor(0.7)
    }

    private var settings: some View {
        Card {
            Text("Плёнка").font(.subheadline.bold()).foregroundStyle(Theme.ink)
            choice(Film.allCases, film, \.title) { film = $0 }
            Text("Масштаб").font(.subheadline.bold()).foregroundStyle(Theme.ink)
            choice(ScaleSource.allCases.filter { $0 != .lidar || CameraModel.hasLidar }, source, \.title) { sourceRaw = $0.rawValue }
            Text(source.hint).font(.caption).foregroundStyle(Theme.soft)
            if source == .lidar {
                Stepper("Стекло глубже рамы на \(Inches.text(recess))", value: $recess, in: 0...3, step: 0.125).font(.subheadline).foregroundStyle(Theme.ink)
            }
        }
    }
    private func choice<T: Hashable>(_ all: [T], _ now: T, _ title: KeyPath<T, String>, _ set: @escaping (T) -> Void) -> some View {
        HStack(spacing: 8) {
            ForEach(all, id: \.self) { x in
                Button { set(x) } label: {
                    Text(x[keyPath: title]).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8).padding(.horizontal, 3)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .foregroundStyle(x == now ? .white : Theme.ink)
                        .background(x == now ? Theme.accent : Theme.page, in: RoundedRectangle(cornerRadius: 10))
                }.buttonStyle(.plain).accessibilityAddTraits(x == now ? .isSelected : [])
            }
        }
    }

    private func row(_ r: WindowRecord) -> some View {
        Card {
            HStack {
                Text("Окно \(r.window)" + (r.name.isEmpty ? "" : ", \(r.name)")).font(.headline).foregroundStyle(Theme.ink)
                Spacer()
                Text(r.step == "manual" ? "рукой" : "снимок \(r.shot)").font(.caption).foregroundStyle(Theme.soft)
            }
            ForEach(r.panes) { p in
                HStack {
                    Text("\(p.no). \(Inches.text(p.finalWidth)) × \(Inches.text(p.finalHeight))").font(.subheadline).foregroundStyle(Theme.ink)
                    Spacer()
                    let s = p.status(r.film)
                    Text(s.title).font(.caption.bold()).foregroundStyle(s == .needs_check ? Theme.warn : Theme.good)
                }
            }
        }
    }
}

struct ExportFile: Identifiable { let url: URL; var id: String { url.path } }

struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: [url], applicationActivities: nil) }
    func updateUIViewController(_ c: UIActivityViewController, context: Context) {}
}

/// Снятое окно: дописать рулетку или удалить.
struct RecordView: View {
    @EnvironmentObject private var store: JournalStore
    @Environment(\.dismiss) private var dismiss
    @State var record: WindowRecord
    @State private var ask = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    if let p = store.photo(record) { Image(uiImage: p).resizable().scaledToFit().frame(maxHeight: 300).clipShape(RoundedRectangle(cornerRadius: 12)) }
                    Card { WindowScheme(panes: record.panes).frame(height: 200) }
                    ForEach($record.panes) { $p in Card { PaneRow(pane: $p, film: record.film) } }
                    Button("Удалить снимок", role: .destructive) { ask = true }.frame(minHeight: 44)
                }.padding()
            }
            .background(Theme.page)
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("Окно \(record.window)").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Закрыть") { dismiss() } } }
            .safeAreaInset(edge: .bottom) {
                Button("Сохранить") { store.update(record); dismiss() }.buttonStyle(MainButton()).padding(.horizontal).padding(.vertical, 10).background(.white)
            }
            .confirmationDialog("Удалить этот снимок и его размеры?", isPresented: $ask, titleVisibility: .visible) {
                Button("Удалить", role: .destructive) { store.delete(record); dismiss() }
            }
        }
    }
}

struct ManualView: View {
    @EnvironmentObject private var store: JournalStore
    @Environment(\.dismiss) private var dismiss
    let film: Film
    @State private var name = ""
    @State private var w: Double?
    @State private var h: Double?
    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                Card {
                    TextField("Комната или название", text: $name).foregroundStyle(Theme.ink).padding(.horizontal, 10).frame(minHeight: 44)
                        .background(Theme.page, in: RoundedRectangle(cornerRadius: 10))
                    HStack(alignment: .top) { InchField(title: "Ширина стекла", value: $w); InchField(title: "Высота стекла", value: $h) }
                }
                Spacer()
                Button("Сохранить") {
                    if let w, let h {
                        store.add(WindowRecord(manualWindow: store.nextWindow, name: name, film: film, width: w, height: h, date: Date(timeIntervalSince1970: Date().timeIntervalSince1970.rounded())), photo: nil)
                        dismiss()
                    }
                }.buttonStyle(MainButton()).disabled(w == nil || h == nil)
            }
            .padding().background(Theme.page)
            .navigationTitle("Окно рукой").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Закрыть") { dismiss() } } }
        }
    }
}
