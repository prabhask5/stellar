import Foundation
import Wire

/// What stands outside the app: in the widgets, and on the Lock Screen. Small, and a copy: nothing outside opens the
/// store.
public struct Glance: Codable, Hashable, Sendable {
  public struct Item: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    /// Empty while the app is locked.
    public let name: String
    public let day: Day
    /// Minutes after midnight.
    public let time: Int?
    public func isLate(_ today: Day) -> Bool { day < today }
  }
  public struct Coming: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let emoji: String
    /// When it is. Of a whole day its beginning.
    public let at: Moment
    public let isWholeDay: Bool
  }
  /// Exactly what the Live Activity is given (`FocusActivityAttributes`).
  public struct TimerState: Codable, Hashable, Sendable {
    public let status: String
    public let phase: String
    public let round: Int
    /// Seconds since 1970.
    public let startedAt: Int?
    public let endsAt: Int?
    public let remaining: Int?
    public let total: Int
    public let version: Int
    enum CodingKeys: String, CodingKey {
      case status, phase, round, version
      case startedAt = "started_at"
      case endsAt = "ends_at"
      case remaining = "remaining_ms"
      case total = "total_ms"
    }
  }

  /// The day it was made on.
  public let today: Day
  public let zone: String
  /// What is open up to three days from now, in order: a widget that is drawn at midnight has the next day's.
  public let tasks: [Item]
  /// Of `today`.
  public let done: Int
  public let total: Int
  /// The next ones, four at most.
  public let dates: [Coming]
  /// The month of `today`: its first day's weekday (0 is Sunday), and for each day how much is done. Nil: nothing was
  /// planned, or it is to come.
  public let firstWeekday: Int
  public let weekStart: Int
  public let month: [Double?]
  public let wholeDays: Int
  public let streak: Int
  public let timer: TimerState
  /// How many rounds until the long break.
  public let rounds: Int
  public let isLocked: Bool

  /// With one task done: what a widget shows at once when its circle is pressed.
  public func without(_ id: String) -> Glance {
    guard let it = tasks.first(where: { $0.id == id }) else { return self }
    return Glance(
      today: today, zone: zone, tasks: tasks.filter { $0.id != id },
      done: done + (it.day <= today ? 1 : 0), total: total, dates: dates,
      firstWeekday: firstWeekday, weekStart: weekStart, month: month, wholeDays: wholeDays,
      streak: streak, timer: timer, rounds: rounds, isLocked: isLocked)
  }
}

extension Contents {
  public func timerState() -> Glance.TimerState {
    Glance.TimerState(
      status: timer.status.rawValue, phase: timer.phase.rawValue, round: timer.round,
      startedAt: timer.startedAt.map { Int($0.ms.flooredDivision(by: 1000)) },
      endsAt: timer.endsAt.map { Int(($0.ms + 999).flooredDivision(by: 1000)) },
      remaining: timer.status == .paused ? timer.left.map { Int($0) } : nil,
      total: Int(timer.total ?? focus.length(timer.phase)), version: Int(timer.version))
  }

  public func glance(_ now: Moment, isLocked: Bool = false) -> Glance {
    let today = today(now)
    let numbers = numbers(today)
    let open = todos.values.filter { it in
      !it.isDone && it.list == nil && (it.due.map { $0 <= today + 3 } ?? false)
    }
    let first = today.startOfMonth
    let month = (0..<Day.days(in: today.month, of: today.year)).map { n -> Double? in
      first + n > today ? nil : share(on: first + n)
    }
    let tasks = open.sorted(by: Todo.byDue).prefix(20).map { it in
      Glance.Item(
        id: it.id, name: isLocked ? "" : it.name, day: it.due ?? today, time: it.time?.minutes)
    }
    let coming = dates(now).coming.filter { !countdown(to: $0, now).isPast }
    let dates = coming.prefix(4).map { it in
      Glance.Coming(
        id: it.id, name: isLocked ? "" : it.name, emoji: it.emoji,
        at: Moment(day: it.day, minutes: it.time?.minutes ?? 0, in: preferences.zone),
        isWholeDay: it.time == nil)
    }
    return Glance(
      today: today, zone: preferences.zone, tasks: tasks, done: numbers.done, total: numbers.all,
      dates: dates, firstWeekday: first.weekday, weekStart: preferences.weekStart, month: month,
      wholeDays: month.count { ($0 ?? 0) >= 1 }, streak: wholeDays(today), timer: timerState(),
      rounds: focus.rounds, isLocked: isLocked)
  }
}

/// One thing done from outside the app (a widget's circle, a key of the Live Activity), straight at the server. Where it
/// does not go through, nothing is done, and it says so.
public struct Errand: Sendable {
  private let server: Server

  /// Nil: no planner is known yet.
  public init?(vault: some Vault, transport: any Transport = Network()) {
    guard let account = Account.kept(in: vault) else { return nil }
    server = Server(account, transport)
  }
  public func complete(_ todo: String, _ isDone: Bool = true) async throws(Trouble) {
    _ = try await server.tell(
      "PATCH", "v1/tasks/\(Address.part(todo))", ["completed": .bool(isDone)])
  }
  public func add(_ todo: Todo) async throws(Trouble) {
    _ = try await server.tell(
      "POST", "v1/tasks", todo.row.filter { Table.sent(Table.tasks).contains($0.key) })
  }
  /// The timer as it is afterwards: also where another device was first, and this one did nothing.
  public func timer(_ action: FocusTimer.Action) async throws(Trouble) -> FocusTimer {
    guard let now = JSON(parsing: try await server.ask("GET", "v1/focus/state")),
      let row = now["state"]?.object
    else { throw .notUnderstood }
    let timer = FocusTimer(row: row)
    // (*Start* goes on with one that is paused)
    let action = action == .start && timer.status == .paused ? .resume : action
    guard timer.offers.contains(action) else { return timer }
    let body: JSON = ["action": .text(action.rawValue), "expectedVersion": .int(timer.version)]
    let reply = try await server.reply("POST", "v1/focus/actions", [:], body.data)
    if reply.status != 409, let trouble = Server.trouble(reply) { throw trouble }
    guard let after = JSON(parsing: reply.body)?["state"]?.object else { throw .notUnderstood }
    return FocusTimer(row: after)
  }
}
