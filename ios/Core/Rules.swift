import Foundation

// The planner's own rules (packages/shared), for what is seen at once. ios/Tests/Core holds them to its fixtures.

// MARK: Days

extension Day {
  public func adding(months: Int) -> Day {
    let (year, month, day) = parts
    let all = year * 12 + month - 1 + months
    let y = Int(Int64(all).flooredDivision(by: 12))
    let m = all - y * 12 + 1
    return Day(year: y, month: m, day: min(day, Day.days(in: m, of: y)))
  }
  public var startOfMonth: Day { self - (dayOfMonth - 1) }
  public var endOfMonth: Day { startOfMonth + (Day.days(in: month, of: year) - 1) }
  public func startOfWeek(_ weekStart: Int) -> Day { self - (weekday - weekStart + 7) % 7 }
  /// The moment it begins in a zone.
  public func begins(in zone: String) -> Moment { Moment(day: self, minutes: 0, in: zone) }

  /// Whole weeks that cover the month of this day.
  public func monthGrid(_ weekStart: Int) -> [[Day]] {
    var out: [[Day]] = []
    var first = startOfMonth.startOfWeek(weekStart)
    while first <= endOfMonth {
      out.append((0..<7).map { first + $0 })
      first = first + 7
    }
    return out
  }
}

extension Moment {
  public static func + (at: Moment, ms: Int64) -> Moment { Moment(ms: at.ms + ms) }
  /// In milliseconds.
  public static func - (a: Moment, b: Moment) -> Int64 { a.ms - b.ms }
}

// MARK: Order

/// The order of rows: a number between those of its neighbours.
public enum Rank {
  public static let step = 1024.0
  public static func between(_ before: Double?, _ after: Double?) -> Double {
    switch (before, after) {
    case (nil, nil): step
    case (nil, let after?): after - step
    case (let before?, nil): before + step
    case (let before?, let after?): before + (after - before) / 2
    }
  }
  public static func atEnd(_ all: some Sequence<Double>) -> Double { (all.max() ?? 0) + step }

  /// What to write when the one at `from` goes to `to`, both places among `orders` as they are shown. Nil where nothing
  /// changes; more than one where the neighbours are too close to go between them.
  static func move(_ orders: [Double], from: Int, to: Int) -> [Int: Double]? {
    guard from != to, orders.indices.contains(from), orders.indices.contains(to) else { return nil }
    var places = Array(orders.indices)
    places.remove(at: from)
    let before = to > 0 ? orders[places[to - 1]] : nil
    let after = to < places.count ? orders[places[to]] : nil
    if let before, let after, abs(after - before) < 1e-6 {
      places.insert(from, at: to)
      return Dictionary(
        uniqueKeysWithValues: places.enumerated().map { ($1, Double($0 + 1) * step) })
    }
    return [from: between(before, after)]
  }
}

// MARK: Routines

extension Routine {
  public func isPlanned(on day: Day) -> Bool {
    guard day >= starts, ends.map({ day <= $0 }) ?? true else { return false }
    return switch frequency {
    case .daily: true
    case .weekdays(let days): days.contains(day.weekday)
    case .every(let n): n >= 1 && (day.number - starts.number) % n == 0
    }
  }

  /// The next days it is planned on, from `day` on.
  public func next(_ count: Int, from day: Day) -> [Day] {
    var out: [Day] = []
    var at = max(day, starts)
    for _ in 0..<(366 * 3) where out.count < count {
      if let ends, at > ends { break }
      if isPlanned(on: at) { out.append(at) }
      at = at + 1
    }
    return out
  }

  /// Planned days in a row that were done, up to today. Today breaks nothing while it is not done.
  public func streak(today: Day, isDone: (Day) -> Bool) -> Int {
    var streak = 0
    var at = ends.map { min($0, today) } ?? today
    for _ in 0..<3660 where at >= starts {
      if isPlanned(on: at) {
        if isDone(at) { streak += 1 } else if at != today { break }
      }
      at = at - 1
    }
    return streak
  }

  /// 0 to 1.
  public func share(_ log: RoutineLog?) -> Double { min(1, over(log)) }
  /// For its bar alone: above 1 where more than the total was done, at most 3.
  public func over(_ log: RoutineLog?) -> Double {
    guard let total = measure.total else { return log?.isDone == true ? 1 : 0 }
    return Progress.over(log?.amount ?? 0, total)
  }

  /// What is wrong with it, for under its fields. Nil: it can be saved.
  public var wrong: Wrong? {
    if name.trimmed.isEmpty { return .name }
    if let total = measure.total, !(total > 0 && total.isFinite) { return .total }
    switch frequency {
    case .weekdays(let days) where days.isEmpty: return .days
    case .every(let n) where n < 2: return .days
    default: break
    }
    if let ends, ends < starts { return .ends }
    return nil
  }
  public enum Wrong: Hashable, Sendable {
    case name, total, days, ends
    public var words: String {
      switch self {
      case .name: "Give the routine a name."
      case .total: "Enter a daily total above zero."
      case .days: "Choose at least one day."
      case .ends: "The end date can't be before the start date."
      }
    }
  }
}

// MARK: How far

public enum Progress {
  public static func clamp(_ n: Double) -> Double { n.isFinite ? min(1, max(0, n)) : 0 }
  /// Bars grow past a total up to three times it.
  static func over(_ amount: Double, _ total: Double) -> Double {
    total > 0 && amount.isFinite ? min(3, max(0, amount / total)) : 0
  }
  /// 100 is kept for what is finished: 199 of 200 is 99.
  public static func percent(_ share: Double) -> Int {
    share >= 1 ? 100 : min(99, Int((clamp(share) * 100).rounded()))
  }
}

extension Goal {
  /// 0 to 1.
  public var share: Double { min(1, over) }
  /// For its bar alone: above 1 past its total, at most 3.
  public var over: Double {
    guard let total = measure.total else { return isDone ? 1 : 0 }
    return Progress.over(amount, total)
  }
  public var isReached: Bool { measure.isCounted ? share >= 1 : isDone }

  /// What is wrong with it, for under its fields.
  public var wrong: Wrong? {
    if name.trimmed.isEmpty { return .name }
    if let total = measure.total, !(total > 0 && total.isFinite) { return .total }
    return nil
  }
  public enum Wrong: Hashable, Sendable {
    case name, total
    public var words: String {
      self == .name ? "Give the goal a name." : "Enter a total above zero."
    }
  }
}

/// How far a list of goals is.
public struct ListProgress: Hashable, Sendable {
  /// The mean of its goals, each at most 1.
  public var share = 0.0
  /// For its bar: past 1 only once every goal is reached.
  public var over = 0.0
  public var reached = 0
  public var count = 0
  public var isWhole: Bool { count > 0 && reached == count }
  public var percent: Int { Progress.percent(share) }

  public init(_ goals: some Collection<Goal>) {
    guard !goals.isEmpty else { return }
    count = goals.count
    reached = goals.count(where: \.isReached)
    // (in one order, so that the same goals give the same number)
    let all = goals.sorted { $0.id < $1.id }
    share = all.reduce(0) { $0 + $1.share } / Double(count)
    if isWhole { share = 1 }
    over = isWhole ? all.reduce(0) { $0 + $1.over } / Double(count) : share
  }
}

/// How much of the day, the week, the month, the year and a life is over, 0 to 1.
public struct TimeProgress: Hashable, Sendable {
  public let day: Double
  public let week: Double
  public let month: Double
  public let year: Double
  /// Nil without a birthdate.
  public let life: Double?

  public init(_ now: Moment, _ it: Preferences) {
    let zone = it.zone
    let today = Day.of(now, in: zone)
    func span(_ from: Day, _ to: Day) -> Double {
      let (from, to) = (from.begins(in: zone), to.begins(in: zone))
      return to <= from ? 0 : Progress.clamp(Double(now - from) / Double(to - from))
    }
    let week = today.startOfWeek(it.weekStart)
    let month = today.startOfMonth
    day = span(today, today + 1)
    self.week = span(week, week + 7)
    self.month = span(month, month.adding(months: 1))
    year = span(
      Day(year: today.year, month: 1, day: 1), Day(year: today.year + 1, month: 1, day: 1))
    life = it.birthdate.map { span($0, $0.adding(months: it.lifespan * 12)) }
  }
}

// MARK: Dates to count down to

/// What is left until a date, as somebody would say it: years and months first, then weeks and days, then hours, minutes
/// and seconds.
public struct Countdown: Hashable, Sendable {
  /// It is over.
  public var isPast = false
  /// It has no time, and its day is today: it is here.
  public var isToday = false
  /// In milliseconds; below 0 once it is over.
  public var left: Int64
  public var years = 0
  public var months = 0
  public var weeks = 0
  public var days = 0
  public var hours = 0
  public var minutes = 0
  public var seconds = 0

  public init(_ now: Moment, to event: DateEvent, in zone: String) {
    let target = Moment(day: event.day, minutes: event.time?.minutes ?? 0, in: zone)
    left = target - now
    let here = now.wall(in: zone)
    isToday = event.time == nil && here.day == event.day
    guard !isToday else { return }
    isPast = left <= 0
    guard !isPast else { return }
    let second = Int(now.ms.flooredDivision(by: 1000) - now.ms.flooredDivision(by: 60_000) * 60)
    var clock = (event.time?.minutes ?? 0) * 60 - here.minutes * 60 - second
    var from = here.day
    if clock < 0 {
      clock += 86_400
      from = from + 1
    }
    var whole = max(
      0, (event.day.year - from.year) * 12 + event.day.month - from.month)
    while whole > 0, from.adding(months: whole) > event.day { whole -= 1 }
    let rest = max(0, event.day.number - from.adding(months: whole).number)
    // (on the last day the real time, also where the clocks change)
    if whole == 0, rest == 0 { clock = Int((left + 999) / 1000) }
    (years, months) = (whole / 12, whole % 12)
    (weeks, days) = (rest / 7, rest % 7)
    (hours, minutes, seconds) = (clock / 3600, clock % 3600 / 60, clock % 60)
  }

  public enum Unit: String, CaseIterable, Hashable, Sendable {
    case years, months, weeks, days, hours, minutes, seconds
  }
  public func callAsFunction(_ unit: Unit) -> Int {
    switch unit {
    case .years: years
    case .months: months
    case .weeks: weeks
    case .days: days
    case .hours: hours
    case .minutes: minutes
    case .seconds: seconds
    }
  }
  /// From the largest that is not zero down to seconds.
  public var units: [Unit] {
    let all = Unit.allCases
    return Array(all[(all.firstIndex { self($0) > 0 } ?? all.count - 1)...])
  }
}

extension String {
  var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
  /// Nil where there is nothing in it.
  var kept: String? {
    let it = trimmed
    return it.isEmpty ? nil : it
  }
}
