import SwiftUI

@main
struct WindowMeasureApp: App {
    @StateObject private var store = JournalStore()
    var body: some Scene {
        WindowGroup {
            JournalView()
                .environmentObject(store)
                .tint(Theme.accent)
                .preferredColorScheme(.light)
        }
    }
}

enum Theme {
    static let accent = Color(red: 0.031, green: 0.478, blue: 0.345)
    static let ink = Color(red: 0.06, green: 0.09, blue: 0.16)
    static let soft = Color(red: 0.29, green: 0.34, blue: 0.42)
    static let page = Color(red: 0.95, green: 0.965, blue: 0.96)
    static let line = Color(red: 0.84, green: 0.88, blue: 0.87)
    static let good = Color(red: 0.031, green: 0.478, blue: 0.345)
    static let warn = Color(red: 0.66, green: 0.29, blue: 0.02)
    static let reference = Color(red: 1, green: 0.8, blue: 0.1)
    static let pane = Color(red: 0.2, green: 0.95, blue: 0.65)
}

struct MainButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: 54)
            .foregroundStyle(enabled ? .white : Theme.soft)
            .background(enabled ? Theme.accent : Theme.line, in: RoundedRectangle(cornerRadius: 14))
            .opacity(configuration.isPressed ? 0.85 : 1)
    }
}

struct SideButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 46)
            .foregroundStyle(Theme.accent)
            .background(.white, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.accent, lineWidth: 1.5))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

struct Card<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.white, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line))
    }
}
