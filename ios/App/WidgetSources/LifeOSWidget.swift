import WidgetKit
import SwiftUI
import AppIntents

// LifeOS-Widget: Tagesfortschritt, Serie und offene Punkte. Abhaken direkt im Widget (iOS 17+).
// Daten kommen von der Edge Function lifeos-push (action "widget" / "widget-toggle") mit dem
// Widget-Schlüssel, den die App in der gemeinsamen App Group ablegt.

/// Muss mit der App Group beider Targets übereinstimmen.
let lifeOSAppGroup = "group.de.marvmd.lifeos"

// MARK: - Daten

struct WItem: Codable, Hashable {
    let key: String
    let name: String
    let emoji: String
    let slot: String
    var done: Bool
}

struct WInterval: Codable, Hashable {
    let id: String
    let name: String
    let emoji: String
    var done: Bool
    let overdue: Int
}

struct WState: Codable {
    let day: String
    let slot: String
    var done: Int
    let total: Int
    var open: Int
    let streak: Int
    var items: [WItem]
    var intervals: [WInterval]

    static let preview = WState(
        day: "", slot: "evening", done: 3, total: 5, open: 3, streak: 4,
        items: [
            WItem(key: "s:1", name: "Morning Sunlight", emoji: "🌞", slot: "morning", done: true),
            WItem(key: "s:2", name: "Yoga", emoji: "🧘‍♂️", slot: "morning", done: true),
            WItem(key: "h:1", name: "Meditieren", emoji: "🧠", slot: "day", done: true),
            WItem(key: "h:2", name: "Lesen", emoji: "📖", slot: "evening", done: false),
            WItem(key: "h:3", name: "Dehnen", emoji: "🤸", slot: "evening", done: false)
        ],
        intervals: [WInterval(id: "i1", name: "Bett beziehen", emoji: "🛏️", done: false, overdue: 2)]
    )
}

/// Eine Zeile im Widget: Habit, Routine-Schritt oder fälliges Intervall.
struct WRow: Hashable, Identifiable {
    let id: String
    let kind: String   // "item" | "interval"
    let name: String
    let emoji: String
    let done: Bool
    let note: String?
}

extension WState {
    /// Offene Punkte zuerst: aktuelle Tageszeit, dann spätere, dann frühere; danach fällige Intervalle; erledigte zuletzt.
    func rows() -> [WRow] {
        let order = ["morning", "day", "evening"]
        let now = order.firstIndex(of: slot) ?? 1
        func rank(_ s: String) -> Int {
            let i = order.firstIndex(of: s) ?? 1
            return i >= now ? i - now : 10 + i
        }
        let open = items.filter { !$0.done }.sorted { rank($0.slot) < rank($1.slot) }
            .map { WRow(id: $0.key, kind: "item", name: $0.name, emoji: $0.emoji, done: false, note: nil) }
        let ints = intervals.filter { !$0.done }
            .map { WRow(id: $0.id, kind: "interval", name: $0.name, emoji: $0.emoji, done: false,
                        note: $0.overdue > 0 ? "+\($0.overdue) T" : "fällig") }
        let doneRows = items.filter { $0.done }
            .map { WRow(id: $0.key, kind: "item", name: $0.name, emoji: $0.emoji, done: true, note: nil) }
            + intervals.filter { $0.done }
            .map { WRow(id: $0.id, kind: "interval", name: $0.name, emoji: $0.emoji, done: true, note: nil) }
        return open + ints + doneRows
    }

    var progress: Double { total > 0 ? Double(done) / Double(total) : 0 }
    var isPerfect: Bool { total > 0 && done == total }
}

// MARK: - Speicher & Server

enum WidgetStore {
    static var defaults: UserDefaults? { UserDefaults(suiteName: lifeOSAppGroup) }
    static var isConfigured: Bool { defaults?.string(forKey: "token") != nil }

    static func cached() -> WState? {
        guard let data = defaults?.data(forKey: "state") else { return nil }
        return try? JSONDecoder().decode(WState.self, from: data)
    }

    static func cache(_ state: WState) {
        if let data = try? JSONEncoder().encode(state) { defaults?.set(data, forKey: "state") }
    }
}

enum WidgetAPI {
    static func call(_ body: [String: Any]) async throws -> WState {
        guard let endpoint = WidgetStore.defaults?.string(forKey: "endpoint"),
              let token = WidgetStore.defaults?.string(forKey: "token"),
              let url = URL(string: endpoint) else { throw URLError(.userAuthenticationRequired) }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(token, forHTTPHeaderField: "x-widget-token")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let state = try JSONDecoder().decode(WState.self, from: data)
        WidgetStore.cache(state)
        return state
    }

    static func load() async throws -> WState { try await call(["action": "widget"]) }
}

// MARK: - Abhaken (App Intent, läuft im Widget-Prozess)

struct ToggleLifeOSIntent: AppIntent {
    static let title: LocalizedStringResource = "LifeOS-Punkt abhaken"
    static let isDiscoverable: Bool = false

    @Parameter(title: "ID") var itemID: String
    @Parameter(title: "Art") var kind: String
    @Parameter(title: "Tag") var day: String

    init() {}
    init(itemID: String, kind: String, day: String) {
        self.itemID = itemID
        self.kind = kind
        self.day = day
    }

    func perform() async throws -> some IntentResult {
        // Sofort im Cache umschalten, damit das Widget auch ohne Netz reagiert.
        if var state = WidgetStore.cached() {
            if kind == "interval", let i = state.intervals.firstIndex(where: { $0.id == itemID }) {
                state.intervals[i].done.toggle()
                state.open += state.intervals[i].done ? -1 : 1
            } else if let i = state.items.firstIndex(where: { $0.key == itemID }) {
                state.items[i].done.toggle()
                state.done += state.items[i].done ? 1 : -1
                state.open += state.items[i].done ? -1 : 1
            }
            WidgetStore.cache(state)
        }
        var body: [String: Any] = ["action": "widget-toggle", "kind": kind, "day": day]
        if kind == "interval" { body["id"] = itemID } else { body["key"] = itemID }
        _ = try? await WidgetAPI.call(body)
        return .result()
    }
}

// MARK: - Timeline

struct LifeOSEntry: TimelineEntry {
    let date: Date
    let state: WState?
    let configured: Bool
    let stale: Bool
}

struct LifeOSProvider: TimelineProvider {
    func placeholder(in context: Context) -> LifeOSEntry {
        LifeOSEntry(date: .now, state: .preview, configured: true, stale: false)
    }

    func getSnapshot(in context: Context, completion: @escaping (LifeOSEntry) -> Void) {
        if context.isPreview {
            completion(placeholder(in: context))
            return
        }
        completion(LifeOSEntry(date: .now, state: WidgetStore.cached() ?? .preview,
                               configured: WidgetStore.isConfigured, stale: false))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<LifeOSEntry>) -> Void) {
        Task {
            let now = Date()
            var entry: LifeOSEntry
            if !WidgetStore.isConfigured {
                entry = LifeOSEntry(date: now, state: nil, configured: false, stale: false)
            } else if let state = try? await WidgetAPI.load() {
                entry = LifeOSEntry(date: now, state: state, configured: true, stale: false)
            } else {
                // Offline: letzter Stand, aber nur vom selben Tag.
                let cached = WidgetStore.cached()
                let today = Self.dayKey(now)
                entry = LifeOSEntry(date: now, state: cached?.day == today ? cached : nil, configured: true, stale: true)
            }
            // Alle 30 Minuten neu laden, spätestens kurz nach Mitternacht.
            let midnight = Calendar.current.startOfDay(for: now.addingTimeInterval(86_400)).addingTimeInterval(60)
            let next = min(now.addingTimeInterval(30 * 60), midnight)
            completion(Timeline(entries: [entry], policy: .after(next)))
        }
    }

    static func dayKey(_ date: Date) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }
}

// MARK: - Farben

extension Color {
    static let lifeAccent = Color(UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.53, green: 0.74, blue: 0.57, alpha: 1)
        : UIColor(red: 0.22, green: 0.46, blue: 0.34, alpha: 1) })
    static let lifeBackground = Color(UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.09, green: 0.13, blue: 0.11, alpha: 1)
        : UIColor(red: 0.97, green: 0.97, blue: 0.95, alpha: 1) })
    static let lifeSoft = Color(UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.18, green: 0.27, blue: 0.20, alpha: 1)
        : UIColor(red: 0.92, green: 0.95, blue: 0.89, alpha: 1) })
}

// MARK: - Bausteine

struct ProgressRing: View {
    let state: WState
    var size: CGFloat = 64
    var line: CGFloat = 7

    var body: some View {
        ZStack {
            Circle().stroke(Color.lifeSoft, lineWidth: line)
            Circle()
                .trim(from: 0, to: state.progress)
                .stroke(Color.lifeAccent, style: StrokeStyle(lineWidth: line, lineCap: .round))
                .rotationEffect(.degrees(-90))
            if state.isPerfect {
                Image(systemName: "checkmark").font(.system(size: size * 0.32, weight: .bold)).foregroundStyle(Color.lifeAccent)
            } else {
                VStack(spacing: 0) {
                    Text("\(state.done)/\(state.total)").font(.system(size: size * 0.26, weight: .bold, design: .rounded))
                    Text("erledigt").font(.system(size: size * 0.13)).foregroundStyle(.secondary)
                }
            }
        }
        .frame(width: size, height: size)
    }
}

struct StreakLabel: View {
    let streak: Int
    var body: some View {
        HStack(spacing: 3) {
            Text("🔥").font(.caption)
            Text("\(streak)").font(.system(.caption, design: .rounded).weight(.bold))
            Text(streak == 1 ? "Tag" : "Tage").font(.caption2).foregroundStyle(.secondary)
        }
    }
}

struct RowButton: View {
    let row: WRow
    let day: String
    var compact = false

    var body: some View {
        Button(intent: ToggleLifeOSIntent(itemID: row.id, kind: row.kind, day: day)) {
            HStack(spacing: 7) {
                Image(systemName: row.done ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: compact ? 15 : 17))
                    .foregroundStyle(row.done ? Color.lifeAccent : Color.secondary)
                Text(row.emoji).font(.system(size: compact ? 12 : 13))
                Text(row.name)
                    .font(.system(size: compact ? 12 : 13, weight: .medium))
                    .lineLimit(1)
                    .strikethrough(row.done, color: .secondary)
                    .foregroundStyle(row.done ? Color.secondary : Color.primary)
                Spacer(minLength: 2)
                if let note = row.note {
                    Text(note).font(.system(size: 10, weight: .semibold)).foregroundStyle(.orange)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct MessageView: View {
    let title: String
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.headline)
            Text(text).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

// MARK: - Ansichten je Größe

struct LifeOSWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: LifeOSEntry

    var body: some View {
        content
            .containerBackground(for: .widget) {
                if family == .accessoryCircular || family == .accessoryRectangular || family == .accessoryInline {
                    Color.clear
                } else {
                    Color.lifeBackground
                }
            }
    }

    @ViewBuilder var content: some View {
        if !entry.configured {
            notConfigured
        } else if let state = entry.state {
            switch family {
            case .systemSmall: small(state)
            case .systemMedium: medium(state)
            case .systemLarge: large(state)
            case .accessoryCircular: circular(state)
            case .accessoryRectangular: rectangular(state)
            case .accessoryInline: Text("LifeOS \(state.done)/\(state.total) · 🔥\(state.streak)")
            default: small(state)
            }
        } else {
            switch family {
            case .accessoryCircular, .accessoryInline, .accessoryRectangular: Text("LifeOS")
            default: MessageView(title: "LifeOS", text: "Keine Verbindung. Tippen zum Öffnen.")
            }
        }
    }

    @ViewBuilder var notConfigured: some View {
        switch family {
        case .accessoryCircular, .accessoryInline, .accessoryRectangular: Text("LifeOS")
        default: MessageView(title: "LifeOS", text: "In der App anmelden, dann erscheint hier dein Tag.")
        }
    }

    func headline(_ s: WState) -> String {
        if s.total == 0 && s.intervals.isEmpty { return "Nichts geplant" }
        if s.open == 0 { return s.isPerfect ? "Perfekter Tag" : "Alles erledigt" }
        return "\(s.open) offen"
    }

    func small(_ s: WState) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                ProgressRing(state: s, size: 58, line: 6)
                Spacer()
                StreakLabel(streak: s.streak)
            }
            Text(headline(s)).font(.system(size: 13, weight: .semibold))
            if let next = s.rows().first(where: { !$0.done }) {
                RowButton(row: next, day: s.day, compact: true)
            }
        }
    }

    func medium(_ s: WState) -> some View {
        HStack(spacing: 14) {
            VStack(spacing: 8) {
                ProgressRing(state: s, size: 70, line: 7)
                StreakLabel(streak: s.streak)
            }
            VStack(alignment: .leading, spacing: 6) {
                Text(headline(s)).font(.system(size: 13, weight: .semibold)).foregroundStyle(.secondary)
                ForEach(s.rows().prefix(4)) { RowButton(row: $0, day: s.day, compact: true) }
                Spacer(minLength: 0)
            }
        }
    }

    func large(_ s: WState) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                ProgressRing(state: s, size: 64, line: 7)
                VStack(alignment: .leading, spacing: 4) {
                    Text(headline(s)).font(.headline)
                    StreakLabel(streak: s.streak)
                }
                Spacer()
            }
            Divider()
            ForEach(s.rows().prefix(9)) { RowButton(row: $0, day: s.day) }
            Spacer(minLength: 0)
        }
    }

    func circular(_ s: WState) -> some View {
        Gauge(value: s.progress) {
            Text("LifeOS")
        } currentValueLabel: {
            Text(s.isPerfect ? "✓" : "\(s.done)/\(s.total)")
        }
        .gaugeStyle(.accessoryCircularCapacity)
    }

    func rectangular(_ s: WState) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("\(s.done)/\(s.total) erledigt · 🔥 \(s.streak)").font(.headline)
            if let next = s.rows().first(where: { !$0.done }) {
                Text("Nächstes: \(next.emoji) \(next.name)").font(.caption).lineLimit(1)
            } else {
                Text(s.total > 0 ? "Perfekter Tag" : "Nichts geplant").font(.caption)
            }
        }
    }
}

// MARK: - Widget

struct LifeOSWidget: Widget {
    let kind = "LifeOSWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: LifeOSProvider()) { entry in
            LifeOSWidgetView(entry: entry)
        }
        .configurationDisplayName("LifeOS Heute")
        .description("Fortschritt, Serie und offene Punkte. Direkt abhaken.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge,
                            .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

#Preview(as: .systemMedium) {
    LifeOSWidget()
} timeline: {
    LifeOSEntry(date: .now, state: .preview, configured: true, stale: false)
}
