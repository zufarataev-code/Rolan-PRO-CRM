import Foundation
import SwiftUI

/// Чем меряем масштаб.
enum ScaleSource: String, CaseIterable, Identifiable {
    case card, letter, lidar
    var id: String { rawValue }
    var title: String {
        switch self {
        case .card: return "Карта"
        case .letter: return "Лист"
        case .lidar: return "Лидар"
        }
    }
    var hint: String {
        switch self {
        case .card: return "Прилепи к стеклу пластиковую карту без личных данных, например подарочную. Лучше близко к середине."
        case .letter: return "Прилепи к стеклу лист Letter 8.5 × 11\". Он крупнее карты, поэтому на больших окнах точнее."
        case .lidar: return "Быстро, но грубее: лидар видит раму, а не стекло. Годится для прикидки."
        }
    }
    var reference: Reference? { self == .card ? .card : self == .letter ? .letter : nil }
}

@MainActor
final class JournalStore: ObservableObject {
    @Published private(set) var table = TestTable()
    @Published var problem: String?

    private let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    private var file: URL { folder.appendingPathComponent("journal.json") }

    init() {
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        do {
            table = try JSONDecoder.app.decode(TestTable.self, from: Data(contentsOf: file))
        } catch {
            // Журнал не затираем: откладываем в сторону и начинаем новый.
            let aside = folder.appendingPathComponent("journal-\(Int(Date().timeIntervalSince1970)).json")
            try? FileManager.default.moveItem(at: file, to: aside)
            problem = "Старый журнал не прочитался. Он сохранён рядом, в файле \(aside.lastPathComponent)."
        }
    }

    var nextWindow: Int { (table.records.map(\.window).max() ?? 0) + 1 }
    func shots(of window: Int) -> [WindowRecord] { table.records.filter { $0.window == window } }

    func add(_ record: WindowRecord, photo: UIImage?) {
        var r = record
        if let data = photo?.jpegData(compressionQuality: 0.85) {
            let name = "window-\(r.window)-\(r.shot)-\(r.id.uuidString.prefix(6)).jpg"
            do { try data.write(to: folder.appendingPathComponent(name), options: .atomic); r.photo = name } catch { problem = "Снимок не сохранился: \(error.localizedDescription)" }
        }
        table.records.append(r)
        save()
    }
    func update(_ record: WindowRecord) {
        guard let i = table.records.firstIndex(where: { $0.id == record.id }) else { return }
        table.records[i] = record
        save()
    }
    func delete(_ record: WindowRecord) {
        table.records.removeAll { $0.id == record.id }
        if let p = record.photo { try? FileManager.default.removeItem(at: folder.appendingPathComponent(p)) }
        save()
    }
    func photo(_ record: WindowRecord) -> UIImage? {
        record.photo.flatMap { UIImage(contentsOfFile: folder.appendingPathComponent($0).path) }
    }
    private func save() {
        do { try table.json().write(to: file, options: .atomic) } catch { problem = "Журнал не сохранился: \(error.localizedDescription)" }
    }
    func exportFile(csv: Bool) -> URL? {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(csv ? "zamer-test.csv" : "zamer-test.json")
        do {
            if csv { try table.csv().write(to: url, atomically: true, encoding: .utf8) } else { try table.json().write(to: url, options: .atomic) }
            return url
        } catch { problem = "Файл не собрался: \(error.localizedDescription)"; return nil }
    }
}
