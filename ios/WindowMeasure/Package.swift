// swift-tools-version:5.9
// Этот пакет нужен только для проверки расчёта: `swift test`.
// Само приложение открывается файлом WindowMeasure.xcodeproj.
import PackageDescription

let package = Package(
    name: "MeasureCore",
    products: [.library(name: "MeasureCore", targets: ["MeasureCore"])],
    targets: [
        .target(name: "MeasureCore", path: "WindowMeasure/Core"),
        .testTarget(name: "MeasureCoreTests", dependencies: ["MeasureCore"], path: "Tests/MeasureCoreTests"),
    ]
)
