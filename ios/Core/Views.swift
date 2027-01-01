import Foundation

// What the pages ask of the contents. Every task is one thing, and each page is a way of looking at them.

/// Above what a page shows: "Overdue", "Today", "Saturday, Jan 2".
public struct TodoGroup: Identifiable, Hashable, Sendable {
  public enum Kind: Hashable, Sendable {
    case overdue
    case day(Day)
    case undated
  }
  public let kind: Kind
  public let title: String
  public var todos: [Todo]
  public var id: Kind { kind }
}

public struct TodayTodos: Hashable, Sendable {
  public var overdue: [Todo] = []
  public var due: [Todo] = []
  public var done: [Todo] = []
  /// "Clear skies".
  public var isClear: Bool { overdue.isEmpty && due.isEmpty }
}

/// The circle, the arc and the minutes of the card *Today*.
public struct TodayNumbers: Hashable, Sendable {
  public var done = 0
  public var all = 0
  /// Nil: no routine is planned.
  public var routines: Double?
  public var focusMinutes = 0
}

/// A routine on a day.
public struct RoutineOnDay: Identifiable, Hashable, Sendable {
  public let routine: Routine
  public let day: Day
  public let log: RoutineLog?
  public var id: String { routine.id }
  public var amount: Double { log?.amount ?? 0 }
  public var isDone: Bool { routine.share(log) >= 1 }
  public var share: Double { routine.share(log) }
  public var over: Double { routine.over(log) }
}

/// A day of the month of rings.
public struct RoutineDay: Identifiable, Hashable, Sendable {
  public let day: Day
  public let isInMonth: Bool
  /// Nil: a free day, without a ring.
  public let share: Double?
  /// It and the day after it are both whole: they are joined.
  public let isJoined: Bool
  public var id: Day { day }
  public var isWhole: Bool { (share ?? 0) >= 1 }
  public var percent: Int? { share.map(Progress.percent) }
}

public struct FocusStats: Hashable, Sendable {
  public struct Bar: Identifiable, Hashable, Sendable {
    public let day: Day
    public let minutes: Int
    public var id: Day { day }
  }
  public var today = 0
  public var total = 0
  /// Days in a row with a minute or more; today breaks nothing.
  public var streak = 0
  /// Oldest first.
  public var days: [Bar] = []
}

extension Todo {
  public func isOverdue(_ today: Day) -> Bool {
    !isDone && list == nil && (due.map { $0 < today } ?? false)
  }

  static func byDue(_ a: Todo, _ b: Todo) -> Bool {
    let left = (a.due?.number ?? .max, a.time?.minutes ?? .max, a.order)
    let right = (b.due?.number ?? .max, b.time?.minutes ?? .max, b.order)
    return left == right ? a.id < b.id : left < right
  }
  static func byOrder(_ a: Todo, _ b: Todo) -> Bool {
    (a.order, a.createdAt, a.id) < (b.order, b.createdAt, b.id)
  }

  public enum Place: Sendable {
    case today
    /// Under a day's own name.
    case all
    case home
  }
  /// What stands at the end of its row, and whether it is late.
  public func dueWords(_ today: Day, at place: Place = .today) -> (text: String, isLate: Bool)? {
    guard let due else { return nil }
    if isOverdue(today) {
      return (place == .home ? "Overdue" : Words.relative(due, today: today), true)
    }
    if due == today { return (time.map(Words.time) ?? "Today", false) }
    let day = place == .all ? nil : Words.relative(due, today: today)
    guard let time else { return day.map { ($0, false) } }
    return ((day.map { $0 + ", " } ?? "") + Words.time(time), false)
  }
}

extension Contents {
  // MARK: Tasks

  public func today(_ now: Moment) -> Day { Day.of(now, in: preferences.zone) }

  public func todayTodos(_ today: Day) -> TodayTodos {
    var out = TodayTodos()
    for it in todos.values where it.list == nil {
      guard let due = it.due, due <= today else { continue }
      if it.isDone {
        // (what was due earlier and was done today, too)
        if due == today || it.doneAt.map({ Day.of($0, in: preferences.zone) }) == today {
          out.done.append(it)
        }
      } else if due < today {
        out.overdue.append(it)
      } else {
        out.due.append(it)
      }
    }
    out.overdue.sort(by: Todo.byDue)
    out.due.sort(by: Todo.byDue)
    out.done.sort(by: Todo.byDue)
    return out
  }

  /// Every task without a list, by its day; those without a day last.
  public func allTodos(_ today: Day, done: Bool) -> [TodoGroup] {
    var groups: [TodoGroup] = []
    let all = todos.values.filter { $0.list == nil && (done || !$0.isDone) }
    for it in all.sorted(by: Todo.byDue) {
      let kind: TodoGroup.Kind =
        it.isOverdue(today) ? .overdue : it.due.map { .day($0) } ?? .undated
      if let at = groups.firstIndex(where: { $0.kind == kind }) {
        groups[at].todos.append(it)
        continue
      }
      let title =
        switch kind {
        case .overdue: "Overdue"
        case .undated: "No date"
        case .day(let day):
          abs(day.number - today.number) <= 1
            ? Words.relative(day, today: today) : Words.long(day)
        }
      groups.append(TodoGroup(kind: kind, title: title, todos: [it]))
    }
    if let at = groups.firstIndex(where: { $0.kind == .overdue }), at > 0 {
      groups.insert(groups.remove(at: at), at: 0)
    }
    return groups
  }

  /// For the calendar: what is due on each day.
  public func todos(from: Day, to: Day, done: Bool) -> [Day: [Todo]] {
    var out: [Day: [Todo]] = [:]
    for it in todos.values where it.list == nil && (done || !it.isDone) {
      if let due = it.due, due >= from, due <= to { out[due, default: []].append(it) }
    }
    return out.mapValues { $0.sorted(by: Todo.byDue) }
  }
  public func todos(on day: Day, done: Bool) -> [Todo] {
    todos(from: day, to: day, done: done)[day] ?? []
  }

  /// The first few of Universe: what is late, then what is due today.
  public func next(_ count: Int = 3, _ today: Day) -> [Todo] {
    let it = todayTodos(today)
    return Array((it.overdue + it.due).prefix(count))
  }

  public var taskListsInOrder: [ItemList] { Self.inOrder(taskLists) }
  public func todos(in list: String, done: Bool) -> [Todo] {
    todos.values.filter { $0.list == list && (done || !$0.isDone) }.sorted(by: Todo.byOrder)
  }
  /// How many of a list are left, and how many there are.
  public func count(in list: String) -> (left: Int, all: Int) {
    var out = (left: 0, all: 0)
    for it in todos.values where it.list == list {
      out.all += 1
      if !it.isDone { out.left += 1 }
    }
    return out
  }
  static func inOrder(_ lists: [String: ItemList]) -> [ItemList] {
    lists.values.sorted { ($0.order, $0.createdAt, $0.id) < ($1.order, $1.createdAt, $1.id) }
  }

  public func numbers(_ today: Day) -> TodayNumbers {
    let tasks = todayTodos(today)
    return TodayNumbers(
      done: tasks.done.count, all: tasks.done.count + tasks.overdue.count + tasks.due.count,
      routines: share(on: today), focusMinutes: focusMinutes(on: today))
  }

  // MARK: Goals

  /// One of them, another each day.
  public func quote(_ today: Day) -> Quote? {
    let all = quotes.values.sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }
    return all.isEmpty ? nil : all[(today.number % all.count + all.count) % all.count]
  }
  public var ownQuotes: [Quote] {
    quotes.values.filter { !$0.isBuiltIn }
      .sorted { ($0.createdAt, $0.id) > ($1.createdAt, $1.id) }
  }

  /// Those whose day is not over, the next one first, and those that are over, the latest first.
  public func dates(_ now: Moment) -> (coming: [DateEvent], past: [DateEvent]) {
    func at(_ it: DateEvent) -> (Int, Int, String) { (it.day.number, it.time?.minutes ?? 0, it.id) }
    let today = today(now)
    let all = events.values.sorted { at($0) < at($1) }
    return (all.filter { $0.day >= today }, all.filter { $0.day < today }.reversed())
  }
  public func countdown(to event: DateEvent, _ now: Moment) -> Countdown {
    Countdown(now, to: event, in: preferences.zone)
  }

  public var goalListsInOrder: [ItemList] { Self.inOrder(goalLists) }
  public func goals(in list: String) -> [Goal] {
    goals.values.filter { $0.list == list }
      .sorted { ($0.order, $0.createdAt, $0.id) < ($1.order, $1.createdAt, $1.id) }
  }
  public func progress(of list: String) -> ListProgress {
    ListProgress(goals.values.filter { $0.list == list })
  }

  // MARK: Routines

  public var routinesInOrder: [Routine] {
    routines.values.sorted { ($0.order, $0.createdAt, $0.id) < ($1.order, $1.createdAt, $1.id) }
  }
  public func log(_ routine: String, _ day: Day) -> RoutineLog? {
    logs[.init(routine: routine, day: day)]
  }
  public func routines(on day: Day) -> [RoutineOnDay] {
    routinesInOrder.filter { $0.isPlanned(on: day) }
      .map { RoutineOnDay(routine: $0, day: day, log: log($0.id, day)) }
  }
  /// How much of a day is done, 0 to 1. Nil: nothing is planned.
  public func share(on day: Day) -> Double? {
    var (sum, count, whole) = (0.0, 0, 0)
    for it in routines.values where it.isPlanned(on: day) {
      let share = it.share(log(it.id, day))
      sum += share
      count += 1
      if share >= 1 { whole += 1 }
    }
    return count == 0 ? nil : whole == count ? 1 : min(sum / Double(count), 0.999_999)
  }
  public func streak(_ routine: Routine, _ today: Day) -> Int {
    routine.streak(today: today) { routine.share(log(routine.id, $0)) >= 1 }
  }
  /// Whole days in a row, up to today: free days break nothing, and neither does today.
  public func wholeDays(_ today: Day) -> Int {
    guard let first = routines.values.map(\.starts).min() else { return 0 }
    var (streak, at) = (0, today)
    for _ in 0..<3660 where at >= first {
      if let share = share(on: at) {
        if share >= 1 { streak += 1 } else if at != today { break }
      }
      at = at - 1
    }
    return streak
  }
  /// The rings of the month of a day, by weeks. A day to come has no share yet.
  public func rings(_ month: Day, _ today: Day) -> [[RoutineDay]] {
    let weeks = month.monthGrid(preferences.weekStart)
    var shares: [Day: Double] = [:]
    for day in weeks.joined() where day <= today { shares[day] = share(on: day) }
    return weeks.map { week in
      week.map { day in
        let isWhole = (shares[day] ?? 0) >= 1
        return RoutineDay(
          day: day, isInMonth: day.month == month.month && day.year == month.year,
          share: shares[day], isJoined: isWhole && (shares[day + 1] ?? 0) >= 1)
      }
    }
  }

  // MARK: Focus

  /// Newest first.
  public var sessionsInOrder: [FocusSession] {
    sessions.values.sorted { ($0.endedAt, $0.id) > ($1.endedAt, $1.id) }
  }
  public func focusMinutes(on day: Day) -> Int {
    let (from, to) = (day.begins(in: preferences.zone), (day + 1).begins(in: preferences.zone))
    var seconds = 0
    for it in sessions.values where it.phase == .focus && it.endedAt >= from && it.endedAt < to {
      seconds += it.actual
    }
    return Self.minutes(seconds)
  }
  private static func minutes(_ seconds: Int) -> Int { Int((Double(seconds) / 60).rounded()) }

  public func stats(_ today: Day, days count: Int) -> FocusStats {
    var seconds: [Day: Int] = [:]
    var out = FocusStats()
    var total = 0
    var counts: Set<Day> = []
    for it in sessions.values where it.phase == .focus {
      let day = Day.of(it.endedAt, in: preferences.zone)
      seconds[day, default: 0] += it.actual
      total += it.actual
      if it.actual >= 60 { counts.insert(day) }
    }
    out.today = Self.minutes(seconds[today] ?? 0)
    out.total = Self.minutes(total)
    out.days = (0..<max(count, 1)).reversed().map {
      .init(day: today - $0, minutes: Self.minutes(seconds[today - $0] ?? 0))
    }
    var at = today
    while counts.contains(at) || at == today {
      if counts.contains(at) { out.streak += 1 }
      at = at - 1
    }
    return out
  }

  public func isOn(_ list: BlockList) -> Bool {
    list == .focus ? focus.focusListOn : focus.nuclearListOn
  }
  /// For its sheet, by the alphabet.
  public func sites(_ list: BlockList) -> [BlockedSite] {
    sites.values.filter { $0.list == list }.sorted { ($0.site, $0.id) < ($1.site, $1.id) }
  }
  /// For its card, what was added last first.
  public func newestSites(_ list: BlockList) -> [BlockedSite] {
    sites.values.filter { $0.list == list }
      .sorted { ($1.createdAt, $0.site) < ($0.createdAt, $1.site) }
  }

  public var devicesInOrder: [Device] {
    devices.values.sorted {
      ($0.star?.number ?? .max, $0.id) < ($1.star?.number ?? .max, $1.id)
    }
  }
}
