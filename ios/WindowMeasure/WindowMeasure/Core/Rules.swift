import Foundation

public enum Film: String, Codable, CaseIterable, Sendable {
    case solar, safety, smart
    public var title: String {
        switch self {
        case .solar: return "Солнцезащитная"
        case .safety: return "Защитная"
        case .smart: return "Смарт"
        }
    }
}

public enum PaneStatus: String, Codable, Sendable {
    case accepted, needs_check, checked
    public var title: String {
        switch self {
        case .accepted: return "Принят"
        case .needs_check: return "Проверь рулеткой"
        case .checked: return "Проверен"
        }
    }
}

public enum Rules {
    /// Припуск рулонной плёнки в CRM: по 3 дюйма с каждой стороны.
    public static let rollAllowance = 3.0
    public static let rolls = [60.0, 72.0]
    public static let validRange = 4.0...600.0

    public static func status(film: Film, spread: Double, uncertainty: Double, width: Double, height: Double, taped: Bool) -> PaneStatus {
        guard validRange.contains(width), validRange.contains(height) else { return .needs_check }
        if taped { return .checked }
        if film == .smart { return .needs_check } // смарт режет завод, камере верить нельзя
        if spread > 0.25 || uncertainty > 1 || rollIsClose(width: width, height: height, uncertainty: uncertainty) { return .needs_check }
        return .accepted
    }

    /// Заготовка с припуском оказалась у самой ширины рулона: ошибка камеры может поменять рулон.
    public static func rollIsClose(width: Double, height: Double, uncertainty: Double) -> Bool {
        let blank = min(width, height) + 2 * rollAllowance
        let gap = max(uncertainty, 0.25)
        return rolls.contains { abs(blank - $0) <= gap }
    }

    public static func rollNote(film: Film, width: Double, height: Double, uncertainty: Double) -> String? {
        guard film != .smart else { return "Смарт режет завод: перед заказом сними лазером или рулеткой до 1/16\"." }
        let blank = min(width, height) + 2 * rollAllowance
        if rollIsClose(width: width, height: height, uncertainty: uncertainty) {
            return "Заготовка \(Inches.text(blank)) на границе ширины рулона. Проверь рулеткой."
        }
        if blank > rolls.last! { return "Заготовка шире рулона 72\". Нужен стык." }
        return nil
    }

    /// Подсказка типа окна по расположению стёкол. Ключи те же, что в CRM.
    /// Раздвижное от двух створок камера этой версии не отличает, поэтому тип можно поправить рукой.
    public static func suggestType(_ p: [PaneSize]) -> WindowType {
        guard let f = p.first else { return .picture }
        if p.count == 1 { return min(f.width, f.height) >= 60 ? .panoramic : .picture }
        let rows = Set(p.map { a in p.firstIndex { abs(($0.y + $0.height / 2) - (a.y + a.height / 2)) < min($0.height, a.height) / 2 }! }).count
        let cols = p.count / max(rows, 1)
        if rows == 1 { return p.count == 2 ? .casement_double : p.count == 3 ? .casement_triple : .glass_partition }
        if rows == 2 {
            let top = p.min { $0.y < $1.y }!, bottom = p.max { $0.y < $1.y }!
            if top.height < 0.45 * bottom.height { return .transom }
            if p.count == 2 { return .single_hung }
        }
        return cols >= 2 || rows > 2 ? .french_window : .single_hung
    }
}

public enum WindowType: String, Codable, CaseIterable, Sendable {
    case single_hung, double_hung, casement_single, casement_double, casement_triple, picture, panoramic, sliding_window
    case french_window, single_door, double_door, sliding_door, french_door_single, french_door_double, panoramic_door
    case transom, glass_partition
    public var title: String {
        switch self {
        case .single_hung: return "Single hung, вертикальное"
        case .double_hung: return "Double hung, две створки"
        case .casement_single: return "Обычное, 1 створка"
        case .casement_double: return "Обычное, 2 створки"
        case .casement_triple: return "Обычное, 3 створки"
        case .picture: return "Picture, глухое"
        case .panoramic: return "Панорамное большое стекло"
        case .sliding_window: return "Раздвижное окно"
        case .french_window: return "Французское, ячейки"
        case .single_door: return "Одинарная стеклянная дверь"
        case .double_door: return "Двойная стеклянная дверь"
        case .sliding_door: return "Sliding patio door"
        case .french_door_single: return "French door, одинарная"
        case .french_door_double: return "French door, двойная"
        case .panoramic_door: return "Панорамная стеклянная дверь"
        case .transom: return "С фрамугой"
        case .glass_partition: return "Стеклянная перегородка"
        }
    }
}

public enum Inches {
    /// 35.4375 → 35 7/16"
    public static func text(_ v: Double) -> String {
        guard v.isFinite else { return "?" }
        let n = Int((abs(v) * 16).rounded()), whole = n / 16
        var a = n % 16, b = 16
        while a > 0 && a % 2 == 0 { a /= 2; b /= 2 }
        let sign = v < 0 && n > 0 ? "−" : ""
        if a == 0 { return "\(sign)\(whole)\"" }
        return whole == 0 ? "\(sign)\(a)/\(b)\"" : "\(sign)\(whole) \(a)/\(b)\""
    }
    /// Понимает 35.5, 35,5, 35 1/2, 35-1/2, 7/8 и знак дюйма.
    public static func parse(_ s: String) -> Double? {
        let clean = s.replacingOccurrences(of: ",", with: ".").replacingOccurrences(of: "\"", with: "")
            .replacingOccurrences(of: "”", with: "").replacingOccurrences(of: "-", with: " ")
        let parts = clean.split(separator: " ").map(String.init)
        guard (1...2).contains(parts.count) else { return nil }
        func frac(_ t: String) -> Double? {
            let f = t.split(separator: "/", omittingEmptySubsequences: false)
            guard f.count == 2, let a = Int(f[0]), let b = Int(f[1]), a >= 0, b > 0 else { return nil }
            return Double(a) / Double(b)
        }
        func plain(_ t: String) -> Double? {
            guard !t.isEmpty, t.allSatisfy({ $0.isNumber || $0 == "." }) else { return nil }
            return Double(t)
        }
        if parts.count == 1 { return parts[0].contains("/") ? frac(parts[0]) : plain(parts[0]) }
        guard let w = Int(parts[0]), w >= 0, let f = frac(parts[1]), f < 1 else { return nil }
        return Double(w) + f
    }
}
