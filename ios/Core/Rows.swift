import Foundation
import Wire

// The server's rows, and the app's things of them. On the shelf they lie as they came, with the server's names.

/// The tables of `GET /sync`, by its names. `one` has the rows there is one of.
enum Table {
  static let tasks = "tasks"
  static let taskLists = "task_lists"
  static let goals = "goals"
  static let goalLists = "goal_lists"
  static let routines = "routines"
  static let logs = "routine_logs"
  static let events = "events"
  static let sites = "blocked_sites"
  static let quotes = "quotes"
  static let sessions = "focus_sessions"
  static let devices = "devices"
  static let one = "one"
  static let settings = "settings"
  static let timer = "timer"
  static let focusSettings = "focus"

  /// As they come in, and how the count of the first time calls them.
  static let all: [(table: String, said: String)] = [
    (taskLists, "Task lists"), (tasks, "Tasks"), (goalLists, "Goal lists"), (goals, "Goals"),
    (routines, "Routines"), (logs, "Routine days"), (events, "Dates"), (sites, "Blocked sites"),
    (quotes, "Quotes"), (sessions, "Focus sessions"),
  ]

  /// What of a row may be sent. The rest is the server's own.
  static func sent(_ table: String) -> Set<String> {
    switch table {
    case tasks:
      ["id", "name", "description", "due_date", "due_time", "list_id", "completed", "sort_order"]
    case taskLists, goalLists: ["id", "name", "emoji", "sort_order"]
    case goals:
      [
        "id", "list_id", "name", "description", "type", "total_amount", "current_amount", "unit",
        "completed", "sort_order",
      ]
    case routines:
      [
        "id", "name", "description", "emoji", "type", "total_amount", "unit", "start_date",
        "end_date", "frequency", "weekdays", "interval_days", "sort_order",
      ]
    case events: ["id", "name", "emoji", "date", "time"]
    case quotes: ["id", "text", "author"]
    default: []
    }
  }
  static func path(_ table: String) -> String { table.replacingOccurrences(of: "_", with: "-") }
  /// "A task was not taken."
  static func said(_ table: String) -> String {
    switch table {
    case tasks: "A task"
    case taskLists, goalLists: "A list"
    case goals: "A goal"
    case routines, logs: "A routine"
    case events: "An event"
    case sites: "A blocked site"
    case quotes: "A quote"
    default: "A setting"
    }
  }
}

extension JSON {
  static func maybe(_ text: String?) -> JSON { text.map(JSON.text) ?? .null }
  static func amount(_ n: Double) -> JSON {
    n.rounded() == n && abs(n) < 9e15 ? .int(Int64(n)) : .double(n)
  }
  static func moment(_ at: Moment?) -> JSON { maybe(at?.text) }
}

extension [String: JSON] {
  fileprivate func text(_ key: String) -> String? { self[key]?.text }
  fileprivate func day(_ key: String) -> Day? { text(key).flatMap { Day($0) } }
  fileprivate func moment(_ key: String) -> Moment? { text(key).flatMap { Moment($0) } }
  fileprivate func number(_ key: String) -> Double? { self[key]?.number }
  fileprivate func whole(_ key: String) -> Int? {
    number(key).flatMap { Int(exactly: $0.rounded()) }
  }
  fileprivate func flag(_ key: String) -> Bool? { self[key]?.bool }
  fileprivate var order: Double { number("sort_order") ?? 0 }
  fileprivate var created: Moment { moment("created_at") ?? Moment(ms: 0) }
  fileprivate var measure: Measure {
    text("type") == "progress"
      ? .count(of: number("total_amount") ?? 0, unit: text("unit")) : .tick
  }
}

extension Measure {
  fileprivate var row: Row {
    [
      "type": isCounted ? "progress" : "todo", "total_amount": total.map(JSON.amount) ?? .null,
      "unit": .maybe(unit?.kept),
    ]
  }
}

/// What lies on the shelf as a row.
protocol Rowed: Equatable, Sendable {
  init?(id: String, row: Row)
  var row: Row { get }
}

extension Todo: Rowed {
  init?(id: String, row: Row) {
    guard let name = row.text("name"), row["deleted_at"]?.text == nil else { return nil }
    self.init(
      id: id, name: name, note: row.text("description"), due: row.day("due_date"),
      time: row.text("due_time").flatMap { TimeOfDay($0) }, list: row.text("list_id"),
      isDone: row.flag("completed") ?? false, doneAt: row.moment("completed_at"), order: row.order,
      createdAt: row.created)
  }
  var row: Row {
    [
      "id": .text(id), "name": .text(name), "description": .maybe(note),
      "due_date": .maybe(due?.text), "due_time": .maybe(time?.text), "list_id": .maybe(list),
      "completed": .bool(isDone), "completed_at": .moment(doneAt), "sort_order": .amount(order),
      "created_at": .moment(createdAt),
    ]
  }
}

extension ItemList {
  init?(id: String, kind: Kind, row: Row) {
    guard let name = row.text("name"), row["deleted_at"]?.text == nil else { return nil }
    self.init(
      id: id, kind: kind, name: name, emoji: row.text("emoji") ?? "📋", order: row.order,
      createdAt: row.created)
  }
  var row: Row {
    [
      "id": .text(id), "name": .text(name), "emoji": .text(emoji), "sort_order": .amount(order),
      "created_at": .moment(createdAt),
    ]
  }
  var table: String { kind == .tasks ? Table.taskLists : Table.goalLists }
}

extension Goal: Rowed {
  init?(id: String, row: Row) {
    guard let name = row.text("name"), let list = row.text("list_id"),
      row["deleted_at"]?.text == nil
    else { return nil }
    self.init(
      id: id, list: list, name: name, note: row.text("description"), measure: row.measure,
      amount: row.number("current_amount") ?? 0, isDone: row.flag("completed") ?? false,
      doneAt: row.moment("completed_at"), order: row.order, createdAt: row.created)
  }
  var row: Row {
    [
      "id": .text(id), "list_id": .text(list), "name": .text(name), "description": .maybe(note),
      "current_amount": .amount(amount), "completed": .bool(isDone),
      "completed_at": .moment(doneAt), "sort_order": .amount(order),
      "created_at": .moment(createdAt),
    ].merging(measure.row) { $1 }
  }
}

extension Routine: Rowed {
  init?(id: String, row: Row) {
    guard let name = row.text("name"), let starts = row.day("start_date") else { return nil }
    let frequency: Frequency =
      switch row.text("frequency") {
      case "weekdays":
        .weekdays(Set((row["weekdays"]?.list ?? []).compactMap { $0.int.map { Int($0) } }))
      case "interval": .every(row.whole("interval_days") ?? 2)
      default: .daily
      }
    self.init(
      id: id, name: name, note: row.text("description"), emoji: row.text("emoji"),
      measure: row.measure, starts: starts, ends: row.day("end_date"), frequency: frequency,
      order: row.order, createdAt: row.created)
  }
  var row: Row {
    let (how, weekdays, every): (JSON, JSON, JSON) =
      switch frequency {
      case .daily: ("daily", .null, .null)
      case .weekdays(let days):
        ("weekdays", .list(days.sorted().map { .int(Int64($0)) }), .null)
      case .every(let n): ("interval", .null, .int(Int64(n)))
      }
    return [
      "id": .text(id), "name": .text(name), "description": .maybe(note), "emoji": .maybe(emoji),
      "start_date": .text(starts.text), "end_date": .maybe(ends?.text), "frequency": how,
      "weekdays": weekdays, "interval_days": every, "sort_order": .amount(order),
      "created_at": .moment(createdAt),
    ].merging(measure.row) { $1 }
  }
}

extension RoutineLog {
  init?(id: String, row: Row) {
    guard let key = Key(id) else { return nil }
    self.init(
      routine: key.routine, day: key.day, isDone: row.flag("completed") ?? false,
      amount: row.number("amount") ?? 0)
  }
  var row: Row {
    [
      "routine_id": .text(key.routine), "date": .text(key.day.text), "completed": .bool(isDone),
      "amount": .amount(amount),
    ]
  }
}

extension DateEvent: Rowed {
  init?(id: String, row: Row) {
    guard let name = row.text("name"), let day = row.day("date") else { return nil }
    self.init(
      id: id, name: name, emoji: row.text("emoji") ?? "📅", day: day,
      time: row.text("time").flatMap { TimeOfDay($0) })
  }
  var row: Row {
    [
      "id": .text(id), "name": .text(name), "emoji": .text(emoji), "date": .text(day.text),
      "time": .maybe(time?.text),
    ]
  }
}

extension BlockedSite: Rowed {
  init?(id: String, row: Row) {
    guard let site = row.text("pattern"), let list = row.text("list").flatMap(BlockList.init)
    else { return nil }
    self.init(list: list, site: site, createdAt: row.created)
  }
  var row: Row {
    [
      "list": .text(list.rawValue), "pattern": .text(site), "created_at": .moment(createdAt),
    ]
  }
}

extension Quote: Rowed {
  init?(id: String, row: Row) {
    guard let text = row.text("text") else { return nil }
    self.init(
      id: id, text: text, author: row.text("author") ?? "",
      isBuiltIn: row.flag("is_builtin") ?? false, createdAt: row.created)
  }
  var row: Row {
    [
      "id": .text(id), "text": .text(text), "author": .text(author),
      "is_builtin": .bool(isBuiltIn), "created_at": .moment(createdAt),
    ]
  }
}

extension FocusSession: Rowed {
  init?(id: String, row: Row) {
    guard let from = row.moment("started_at"), let to = row.moment("ended_at"),
      let phase = row.text("phase").flatMap(Phase.init)
    else { return nil }
    self.init(
      id: id, startedAt: from, endedAt: to, phase: phase,
      planned: row.whole("planned_seconds") ?? 0,
      actual: row.whole("actual_seconds") ?? 0, isComplete: row.flag("completed") ?? false,
      round: row.whole("round") ?? 1)
  }
  var row: Row {
    [
      "id": .text(id), "started_at": .moment(startedAt), "ended_at": .moment(endedAt),
      "phase": .text(phase.rawValue), "planned_seconds": .int(Int64(planned)),
      "actual_seconds": .int(Int64(actual)), "completed": .bool(isComplete),
      "round": .int(Int64(round)),
    ]
  }
}

extension Device: Rowed {
  init?(id: String, row: Row) {
    guard let name = row.text("name") else { return nil }
    self.init(
      id: id, name: name, kind: row.text("kind").flatMap(Kind.init) ?? .web,
      star: row.whole("star").map { Star($0) }, lastSeen: row.moment("last_seen_at"),
      isOnline: row.flag("online"))
  }
  var row: Row {
    [
      "id": .text(id), "name": .text(name), "kind": .text(kind.rawValue),
      "star": star.map { .int(Int64($0.number)) } ?? .null, "last_seen_at": .moment(lastSeen),
      "online": isOnline.map(JSON.bool) ?? .null,
    ]
  }
}

extension Preferences {
  init(row: Row?) {
    self.init()
    guard let row else { return }
    zone = row.text("timezone") ?? zone
    weekStart = row.whole("week_start") ?? weekStart
    birthdate = row.day("birthdate")
    lifespan = row.whole("lifespan_years") ?? lifespan
    quality = row.text("quality_tier").flatMap(Quality.init) ?? quality
    showsCompleted = row.flag("show_completed") ?? showsCompleted
    skyNeighbours = row.flag("sky_neighbours") ?? skyNeighbours
    skyRemote = row.flag("sky_remote") ?? skyRemote
    skyAside = row.flag("sky_aside") ?? skyAside
  }
  var row: Row {
    [
      "timezone": .text(zone), "week_start": .int(Int64(weekStart)),
      "birthdate": .maybe(birthdate?.text), "lifespan_years": .int(Int64(lifespan)),
      "quality_tier": .text(quality.rawValue), "show_completed": .bool(showsCompleted),
      "sky_neighbours": .bool(skyNeighbours), "sky_remote": .bool(skyRemote),
      "sky_aside": .bool(skyAside),
    ]
  }
}

extension FocusSettings {
  init(row: Row?) {
    self.init()
    guard let row else { return }
    focus = row.whole("focus_min") ?? focus
    shortBreak = row.whole("short_break_min") ?? shortBreak
    longBreak = row.whole("long_break_min") ?? longBreak
    rounds = row.whole("rounds_before_long") ?? rounds
    startsBreaks = row.flag("auto_start_breaks") ?? startsBreaks
    startsFocus = row.flag("auto_start_focus") ?? startsFocus
    focusListOn = row.flag("focus_list_on") ?? focusListOn
    nuclearListOn = row.flag("nuclear_list_on") ?? nuclearListOn
  }
  var row: Row {
    [
      "focus_min": .int(Int64(focus)), "short_break_min": .int(Int64(shortBreak)),
      "long_break_min": .int(Int64(longBreak)), "rounds_before_long": .int(Int64(rounds)),
      "auto_start_breaks": .bool(startsBreaks), "auto_start_focus": .bool(startsFocus),
      "focus_list_on": .bool(focusListOn), "nuclear_list_on": .bool(nuclearListOn),
    ]
  }
}

extension FocusTimer {
  init(row: Row?) {
    self.init()
    guard let row else { return }
    status = row.text("status").flatMap(Status.init) ?? .idle
    phase = row.text("phase").flatMap(Phase.init) ?? .focus
    round = row.whole("round") ?? 1
    startedAt = row.moment("phase_started_at")
    endsAt = row.moment("phase_ends_at")
    left = row["paused_remaining_ms"]?.int
    total = row["phase_total_ms"]?.int
    session = row.text("session_id")
    version = row["version"]?.int ?? 0
    lastPhase = row.text("last_completed_phase").flatMap(Phase.init)
    lastAt = row.moment("last_completed_at")
  }
  var row: Row {
    [
      "status": .text(status.rawValue), "phase": .text(phase.rawValue), "round": .int(Int64(round)),
      "phase_started_at": .moment(startedAt), "phase_ends_at": .moment(endsAt),
      "paused_remaining_ms": left.map(JSON.int) ?? .null,
      "phase_total_ms": total.map(JSON.int) ?? .null, "session_id": .maybe(session),
      "version": .int(version), "last_completed_phase": .maybe(lastPhase?.rawValue),
      "last_completed_at": .moment(lastAt),
    ]
  }
}

// MARK: The contents, of rows

extension Contents {
  init(_ now: Holding) {
    self.init()
    for (table, _) in Table.all + [(Table.devices, ""), (Table.one, "")] {
      for (id, row) in now.rows(table) { put(table, id, row) }
    }
  }

  /// A row as it is now, or nil where it is gone.
  mutating func put(_ table: String, _ id: String, _ row: Row?) {
    switch table {
    case Table.tasks: todos[id] = row.flatMap { Todo(id: id, row: $0) }
    case Table.taskLists: taskLists[id] = row.flatMap { ItemList(id: id, kind: .tasks, row: $0) }
    case Table.goalLists: goalLists[id] = row.flatMap { ItemList(id: id, kind: .goals, row: $0) }
    case Table.goals: goals[id] = row.flatMap { Goal(id: id, row: $0) }
    case Table.routines: routines[id] = row.flatMap { Routine(id: id, row: $0) }
    case Table.logs:
      if let key = RoutineLog.Key(id) { logs[key] = row.flatMap { RoutineLog(id: id, row: $0) } }
    case Table.events: events[id] = row.flatMap { DateEvent(id: id, row: $0) }
    case Table.sites: sites[id] = row.flatMap { BlockedSite(id: id, row: $0) }
    case Table.quotes: quotes[id] = row.flatMap { Quote(id: id, row: $0) }
    case Table.sessions: sessions[id] = row.flatMap { FocusSession(id: id, row: $0) }
    case Table.devices: devices[id] = row.flatMap { Device(id: id, row: $0) }
    case Table.one:
      switch id {
      case Table.settings: preferences = Preferences(row: row)
      case Table.timer: timer = FocusTimer(row: row)
      case Table.focusSettings: focus = FocusSettings(row: row)
      default: break
      }
    default: break
    }
  }

  func row(_ table: String, _ id: String) -> Row? {
    switch table {
    case Table.tasks: todos[id]?.row
    case Table.taskLists: taskLists[id]?.row
    case Table.goalLists: goalLists[id]?.row
    case Table.goals: goals[id]?.row
    case Table.routines: routines[id]?.row
    case Table.logs: RoutineLog.Key(id).flatMap { logs[$0]?.row }
    case Table.events: events[id]?.row
    case Table.sites: sites[id]?.row
    case Table.quotes: quotes[id]?.row
    case Table.sessions: sessions[id]?.row
    case Table.devices: devices[id]?.row
    case Table.one:
      switch id {
      case Table.settings: preferences.row
      case Table.timer: timer.row
      case Table.focusSettings: focus.row
      default: nil
      }
    default: nil
    }
  }

  /// What was done here, at once.
  mutating func take(_ change: Change) {
    for touch in change.touches where touch.fields?.isEmpty != true {
      put(
        touch.table, touch.row,
        touch.fields.map { (row(touch.table, touch.row) ?? [:]).merging($0) { $1 } })
    }
  }
}

/// The answer of `GET /sync`.
struct Pull: Sendable {
  let isReset: Bool
  let time: String
  let device: String?
  var rows: [String: [String: Row]] = [:]
  var gone: [String: [String]] = [:]

  init?(_ body: Data) {
    guard let it = JSON(parsing: body), let time = it["server_time"]?.text,
      let tables = it["tables"]?.object
    else { return nil }
    self.time = time
    isReset = it["reset"]?.bool ?? false
    device = it["device_id"]?.text
    for (table, _) in Table.all {
      var new: [String: Row] = [:]
      for one in tables[table]?["data"]?.list ?? [] {
        guard let row = one.object, let id = Self.id(table, row) else { continue }
        new[id] = row
      }
      rows[table] = new
      gone[table] = (tables[table]?["deleted_ids"]?.list ?? []).compactMap(\.text)
    }
    var devices: [String: Row] = [:]
    for one in it["devices"]?.list ?? [] {
      if let row = one.object, let id = row["id"]?.text { devices[id] = row }
    }
    rows[Table.devices] = devices
    var ones: [String: Row] = [:]
    ones[Table.settings] = it["settings"]?.object
    ones[Table.timer] = it["focus"]?["state"]?.object
    ones[Table.focusSettings] = it["focus"]?["settings"]?.object
    rows[Table.one] = ones
  }

  static func id(_ table: String, _ row: Row) -> String? {
    switch table {
    case Table.logs:
      guard let routine = row["routine_id"]?.text, let day = row["date"]?.text else { return nil }
      return routine + ":" + day
    case Table.sites:
      guard let list = row["list"]?.text, let site = row["pattern"]?.text else { return nil }
      return list + ":" + site
    default: return row["id"]?.text
    }
  }

  /// A cursor as a number, finer than a `Moment`: two changes may be in one millisecond.
  static func micros(_ time: String?) -> Int64? {
    guard let time, let at = Moment(time) else { return nil }
    let rest = time.split(separator: ".").dropFirst().first?.prefix { $0.isNumber } ?? ""
    return at.ms * 1000 + (Int64((rest + "000000").prefix(6).suffix(3)) ?? 0)
  }
}
