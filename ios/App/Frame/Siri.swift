import AppIntents
import Core
import Foundation
import Standards
import Wire

/// Said to Siri, or made in Shortcuts: a task is written without the app.
struct AddTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Add a task"
  static let description = IntentDescription("Writes a task down, for today or another day.")

  @Parameter(title: "Task", requestValueDialog: "What is it?") var words: String
  @Parameter(title: "Day") var day: Date?
  @Parameter(title: "At a time", default: false) var hasTime: Bool
  @Parameter(title: "List") var list: ListEntity?

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$words)") {
      \.$day
      \.$hasTime
      \.$list
    }
  }

  @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
    let name = words.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty else { throw $words.needsValueError("What is it?") }
    let planner = Stellar.shared.desk.planner
    guard planner.account != nil else {
      throw Outdoors.NotDone(why: "Open Stellar once.")
    }
    await planner.opened()
    let zone = planner.contents.preferences.zone
    let wall = Moment(day ?? planner.now.date).wall(in: zone)
    let order = (planner.contents.todos.values.map(\.order).min() ?? Rank.step) - Rank.step
    let todo = Todo(
      name: name, due: list == nil ? wall.day : nil,
      time: list == nil && hasTime && day != nil ? TimeOfDay(minutes: wall.minutes) : nil,
      list: list?.id, order: order)
    let errand = try Outdoors.errand()
    do throws(Trouble) { try await errand.add(todo) } catch { throw Outdoors.says(error) }
    Outdoors.happened()
    return .result(dialog: "Written down: \(name).")
  }
}

nonisolated struct ListEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "List"
  static let defaultQuery = ListQuery()
  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
nonisolated struct ListQuery: EntityQuery {
  @MainActor private func all() async -> [ListEntity] {
    let planner = Stellar.shared.desk.planner
    await planner.opened()
    return planner.contents.taskListsInOrder.map {
      ListEntity(id: $0.id, name: "\($0.emoji) \($0.name)")
    }
  }
  func entities(for ids: [String]) async throws -> [ListEntity] {
    await all().filter { ids.contains($0.id) }
  }
  func suggestedEntities() async throws -> [ListEntity] { await all() }
}

struct Said: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AddTaskIntent(),
      phrases: ["Add a task in \(.applicationName)", "New task in \(.applicationName)"],
      shortTitle: "Add a task", systemImageName: "plus")
    AppShortcut(
      intent: StartFocusIntent(),
      phrases: ["Start focus in \(.applicationName)", "Focus with \(.applicationName)"],
      shortTitle: "Start focus", systemImageName: "timer")
    AppShortcut(
      intent: PauseFocusIntent(), phrases: ["Pause \(.applicationName)"], shortTitle: "Pause focus",
      systemImageName: "pause")
    AppShortcut(
      intent: NewTaskIntent(), phrases: ["Open a new task in \(.applicationName)"],
      shortTitle: "New task", systemImageName: "square.and.pencil")
  }
}
