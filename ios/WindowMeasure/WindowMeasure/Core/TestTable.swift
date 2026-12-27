import Foundation

/// Стекло в журнале. Поля как в CRM, чтобы потом перенести без переделки.
public struct PaneRecord: Codable, Equatable, Identifiable, Sendable {
    public var no: Int
    public var width_in: Double
    public var height_in: Double
    public var spread_in: Double
    public var uncertainty_in: Double
    public var diag1_in: Double?
    public var diag2_in: Double?
    public var method: String
    public var x_in: Double
    public var y_in: Double
    public var lidar_width_in: Double?
    public var lidar_height_in: Double?
    public var tapeWidth: Double?
    public var tapeHeight: Double?
    public var id: Int { no }
    public var taped: Bool { tapeWidth != nil && tapeHeight != nil }

    /// Размер, который идёт дальше: рулетка главнее камеры.
    public var finalWidth: Double { tapeWidth ?? width_in }
    public var finalHeight: Double { tapeHeight ?? height_in }

    public func status(_ film: Film) -> PaneStatus {
        Rules.status(film: film, spread: spread_in, uncertainty: uncertainty_in, width: finalWidth, height: finalHeight, taped: taped)
    }
    public init(_ p: PaneResult, method: Method) {
        no = p.no; width_in = p.size.width; height_in = p.size.height; spread_in = p.spread; uncertainty_in = p.uncertainty
        diag1_in = p.size.diag1; diag2_in = p.size.diag2; self.method = method == .lidar ? "camera" : "card"
        x_in = p.size.x; y_in = p.size.y; lidar_width_in = p.lidarWidth; lidar_height_in = p.lidarHeight
    }
    /// Стекло, введённое рукой, без камеры.
    public init(manual no: Int, width: Double, height: Double) {
        self.no = no; width_in = width; height_in = height; spread_in = 0; uncertainty_in = 0
        method = "manual"; x_in = 0; y_in = 0; tapeWidth = width; tapeHeight = height
    }
}

public struct WindowRecord: Codable, Equatable, Identifiable, Sendable {
    public var id: UUID
    public var date: Date
    public var window: Int
    public var shot: Int
    public var name: String
    public var film: Film
    public var type: WindowType
    public var step: String
    public var panes: [PaneRecord]
    public var warnings: [String]
    public var seconds: Double
    public var distance_m: Double
    public var tilt_deg: Double
    public var photo: String?

    public init(window: Int, shot: Int, name: String, film: Film, type: WindowType, result r: WindowResult, seconds: Double, date: Date = Date(timeIntervalSince1970: 0)) {
        id = UUID(); self.date = date; self.window = window; self.shot = shot; self.name = name; self.film = film; self.type = type
        step = r.method.rawValue; panes = r.panes.map { PaneRecord($0, method: r.method) }
        warnings = r.warnings; self.seconds = seconds; distance_m = r.distanceMetres; tilt_deg = r.tiltDegrees
    }
    public init(manualWindow window: Int, name: String, film: Film, width: Double, height: Double, date: Date) {
        id = UUID(); self.date = date; self.window = window; shot = 1; self.name = name; self.film = film; type = .picture
        step = "manual"; panes = [PaneRecord(manual: 1, width: width, height: height)]
        warnings = []; seconds = 0; distance_m = 0; tilt_deg = 0
    }
}

public struct TestTable: Codable, Equatable, Sendable {
    public var records: [WindowRecord]
    public init(records: [WindowRecord] = []) { self.records = records }

    public struct Summary: Equatable, Sendable {
        public var windowsChecked = 0
        public var sizes = 0
        public var meanError = 0.0
        public var maxError = 0.0
        /// Доля размеров в пределах четверти дюйма.
        public var withinQuarter = 0.0
        public var meanSeconds = 0.0
    }

    /// Только съёмки камерой: ручные строки точность камеры не показывают.
    public var summary: Summary {
        var s = Summary(), errors: [Double] = []
        let shots = records.filter { $0.step != "manual" }
        for r in shots { for p in r.panes {
            if let w = p.tapeWidth { errors.append(abs(p.width_in - w)) }
            if let h = p.tapeHeight { errors.append(abs(p.height_in - h)) }
        } }
        s.windowsChecked = Set(shots.filter { r in !r.panes.isEmpty && r.panes.allSatisfy(\.taped) }.map(\.window)).count
        s.sizes = errors.count
        if !errors.isEmpty {
            s.meanError = errors.reduce(0, +) / Double(errors.count)
            s.maxError = errors.max()!
            s.withinQuarter = Double(errors.filter { $0 <= 0.25 + 1e-9 }.count) / Double(errors.count)
        }
        if !shots.isEmpty { s.meanSeconds = shots.map(\.seconds).reduce(0, +) / Double(shots.count) }
        return s
    }

    /// Точка с запятой и метка UTF-8: Excel и Numbers открывают без настройки.
    public func csv() -> String {
        func f(_ v: Double?, _ d: Int = 3) -> String { v.map { String(format: "%.\(d)f", $0) } ?? "" }
        func t(_ s: String) -> String { s.contains(where: { ";\"\n".contains($0) }) ? "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\"" : s }
        let iso = ISO8601DateFormatter()
        var out = "\u{FEFF}окно;снимок;название;плёнка;тип;шаг;стекло;камера ширина;камера высота;рулетка ширина;рулетка высота;ошибка ширины;ошибка высоты;разброс;ожидаемая ±;лидар ширина;лидар высота;диагональ 1;диагональ 2;статус;секунд;расстояние м;наклон °;дата\n"
        for r in records { for p in r.panes {
            let row = [
                "\(r.window)", "\(r.shot)", t(r.name), r.film.rawValue, r.type.rawValue, r.step, "\(p.no)",
                f(p.width_in), f(p.height_in), f(p.tapeWidth), f(p.tapeHeight),
                f(p.tapeWidth.map { p.width_in - $0 }), f(p.tapeHeight.map { p.height_in - $0 }),
                f(p.spread_in), f(p.uncertainty_in), f(p.lidar_width_in), f(p.lidar_height_in), f(p.diag1_in), f(p.diag2_in),
                p.status(r.film).rawValue, f(r.seconds, 0), f(r.distance_m, 2), f(r.tilt_deg, 1), iso.string(from: r.date),
            ]
            out += row.joined(separator: ";") + "\n"
        } }
        return out
    }
    public func json() throws -> Data { try JSONEncoder.app.encode(self) }
}

extension JSONEncoder {
    public static var app: JSONEncoder {
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys]
        e.dateEncodingStrategy = .iso8601
        return e
    }
}
extension JSONDecoder {
    public static var app: JSONDecoder {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return d
    }
}
