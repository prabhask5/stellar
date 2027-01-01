import ActivityKit
import AppIntents
import Core
import Foundation
import Standards
import WidgetKit
import Wire

// What can be done without opening the app: a widget's circle, the keys of the Live Activity, a control, Siri. Each
// goes straight to the planner, and says so where that was not possible.

nonisolated enum Outdoors {
  static let glance = "glance"
  /// Something was changed past the app: where it runs, it looks at once.
  static let changed = Notification.Name("stellar.changed-outside")

  struct NotDone: Error, CustomLocalizedStringResourceConvertible {
    let why: String
    var localizedStringResource: LocalizedStringResource { "\(why)" }
  }
  static func says(_ trouble: Trouble) -> NotDone {
    switch trouble {
    case .noSignal: NotDone(why: "No signal. Nothing was done.")
    case .signedOut: NotDone(why: "Your planner doesn’t know this iPhone’s token.")
    case .refused(let no) where !no.message.isEmpty: NotDone(why: no.message)
    default: NotDone(why: "Your server isn’t answering. Nothing was done.")
    }
  }
  static func errand() throws -> Errand {
    guard let errand = Errand(vault: Standards.shared) else {
      throw NotDone(why: "Open Stellar once.")
    }
    return errand
  }
  static func happened() {
    WidgetCenter.shared.reloadAllTimelines()
    NotificationCenter.default.post(name: changed, object: nil)
  }

  /// The timer, for this iPhone and every other device. The Live Activity has it at once.
  static func timer(_ action: FocusTimer.Action) async throws {
    let errand = try errand()
    let timer: FocusTimer
    do throws(Trouble) { timer = try await errand.timer(action) } catch { throw says(error) }
    var contents = Contents()
    contents.timer = timer
    await Activities.shows(.init(contents.timerState()))
    happened()
  }
}

nonisolated extension FocusActivityAttributes.ContentState {
  init(_ it: Glance.TimerState) {
    self.init(
      status: it.status, phase: it.phase, round: it.round, startedAt: it.startedAt,
      endsAt: it.endsAt, remaining: it.remaining, total: it.total, version: it.version
    )
  }
}

/// The one Live Activity there is: begun here, kept current here and by the planner's pushes.
nonisolated enum Activities {
  /// `begins`: whether one may be begun where there is none.
  @concurrent static func shows(
    _ state: FocusActivityAttributes.ContentState, begins: Bool = true
  ) async {
    let all = Activity<FocusActivityAttributes>.activities
    guard state.status != "idle" else {
      for one in all { await one.end(nil, dismissalPolicy: .immediate) }
      return
    }
    let content = ActivityContent(
      state: state, staleDate: state.isRunning ? state.ends?.addingTimeInterval(60) : nil)
    var isShown = false
    for one in all where one.activityState == .active || one.activityState == .stale {
      if isShown {
        // (one begun here and one begun by a push: the first stays)
        await one.end(nil, dismissalPolicy: .immediate)
        continue
      }
      isShown = true
      if state.version > one.content.state.version { await one.update(content) }
    }
    guard !isShown, begins, state.isRunning, (state.ends ?? .distantPast) > .now,
      ActivityAuthorizationInfo().areActivitiesEnabled
    else { return }
    // (without a right to pushes there is one all the same, and the app keeps it current)
    for how in [PushType.token, nil] {
      let begun = try? Activity.request(
        attributes: FocusActivityAttributes(), content: content, pushType: how)
      if begun != nil { return }
    }
  }
}

struct StartFocusIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Start focus"
  static let description = IntentDescription(
    "Starts the timer, or goes on with one that is paused.")
  func perform() async throws -> some IntentResult {
    try await Outdoors.timer(.start)
    return .result()
  }
}
struct PauseFocusIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Pause focus"
  static let description = IntentDescription("Pauses the timer on every device.")
  func perform() async throws -> some IntentResult {
    try await Outdoors.timer(.pause)
    return .result()
  }
}
struct ResumeFocusIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Resume focus"
  static let description = IntentDescription("Goes on with the timer where it was paused.")
  func perform() async throws -> some IntentResult {
    try await Outdoors.timer(.resume)
    return .result()
  }
}
struct SkipPhaseIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Skip this phase"
  static let description = IntentDescription("Ends this phase of the timer and goes to the next.")
  func perform() async throws -> some IntentResult {
    try await Outdoors.timer(.skip)
    return .result()
  }
}

/// The circle of a task in a widget.
struct CompleteTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Complete task"
  static let description = IntentDescription("Marks a task as done.")
  @Parameter(title: "Task") var task: TaskEntity
  init() {}
  init(_ item: Glance.Item) { task = TaskEntity(id: item.id, name: item.name) }

  func perform() async throws -> some IntentResult {
    let errand = try Outdoors.errand()
    do throws(Trouble) { try await errand.complete(task.id) } catch { throw Outdoors.says(error) }
    // (the widget shows it at once, and the app's next word replaces it)
    if let was = Standards.shared.value(Glance.self, for: Outdoors.glance) {
      Standards.shared.set(was.without(task.id), for: Outdoors.glance)
    }
    Outdoors.happened()
    return .result()
  }
}

/// A task that can be chosen in Shortcuts: one of those that are due.
nonisolated struct TaskEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Task"
  static let defaultQuery = TaskQuery()
  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
nonisolated struct TaskQuery: EntityQuery {
  private var all: [TaskEntity] {
    (Standards.shared.value(Glance.self, for: Outdoors.glance)?.tasks ?? []).map {
      TaskEntity(id: $0.id, name: $0.name.isEmpty ? "A task" : $0.name)
    }
  }
  func entities(for ids: [String]) async throws -> [TaskEntity] {
    let all = all
    return ids.map { id in all.first { $0.id == id } ?? TaskEntity(id: id, name: "A task") }
  }
  func suggestedEntities() async throws -> [TaskEntity] { all }
}

/// The bar for writing: for the control, the Action button, the icon that is held and a Shortcut.
struct NewTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "New task"
  static let description = IntentDescription("Opens Stellar with the bar for writing.")
  static let openAppWhenRun = true
  func perform() async throws -> some IntentResult {
    Doorway.leave(Doorway.newTask)
    return .result()
  }
}
