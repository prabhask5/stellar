import Core
import SwiftUI

/// A month as it stands on a page: whole weeks, from the day the owner's week begins.
nonisolated struct MonthGrid: Hashable, Sendable {
  let year: Int
  let month: Int
  /// 1 is Monday, 0 Sunday.
  let weekStart: Int

  init(_ day: Day, weekStart: Int) {
    let parts = day.parts
    year = parts.year
    month = parts.month
    self.weekStart = weekStart
  }
  private init(year: Int, month: Int, weekStart: Int) {
    self.year = year
    self.month = month
    self.weekStart = weekStart
  }
  var first: Day { Day(year: year, month: month, day: 1) }
  var count: Int { Day.days(in: month, of: year) }
  var last: Day { first + (count - 1) }
  /// Places before the first.
  var empty: Int { (first.weekday - weekStart + 7) % 7 }
  var weeks: Int { (empty + count + 6) / 7 }
  /// With the days of the months beside it.
  var cells: [Day] { (0..<weeks * 7).map { first - empty + $0 } }
  var name: String { "\(Names.months[month - 1]) \(String(year))" }
  func contains(_ day: Day) -> Bool { day >= first && day <= last }
  func moved(by months: Int) -> MonthGrid {
    let all = year * 12 + month - 1 + months
    return MonthGrid(year: all / 12, month: all % 12 + 1, weekStart: weekStart)
  }
  var weekdays: [(short: String, long: String)] {
    (0..<7).map {
      let name = Names.weekdays[($0 + weekStart) % 7]
      return (String(name.prefix(1)), name)
    }
  }
}

nonisolated enum Names {
  static let months = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December",
  ]
  static let weekdays = [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  ]
}

nonisolated extension Day {
  /// "Dec 31", with the year where it is another one.
  func short(from today: Day? = nil) -> String {
    let (year, month, day) = parts
    let words = "\(Names.months[month - 1].prefix(3)) \(day)"
    return today.map { $0.year != year } ?? false ? "\(words), \(year)" : words
  }
  /// "Thursday, Dec 31".
  var long: String { "\(Names.weekdays[weekday]), \(short())" }
  /// "Today", "Tomorrow", "Yesterday", a weekday of the week to come, or the date.
  func relative(to today: Day) -> String {
    switch number - today.number {
    case 0: "Today"
    case 1: "Tomorrow"
    case -1: "Yesterday"
    case 2...6: Names.weekdays[weekday]
    default: short(from: today)
    }
  }
}
nonisolated extension TimeOfDay {
  /// "3:30 PM".
  var words: String {
    "\(hour % 12 == 0 ? 12 : hour % 12):\(minute < 10 ? "0" : "")\(minute) \(hour < 12 ? "AM" : "PM")"
  }
}

/// The names of the week's days over a month.
struct WeekdayNames: View {
  let grid: MonthGrid
  var body: some View {
    let names = grid.weekdays
    HStack(spacing: 0) {
      ForEach(names.indices, id: \.self) { at in
        Text(names[at].short).font(.caption.weight(.medium)).foregroundStyle(Hue.hint)
          .frame(maxWidth: .infinity)
          .accessibilityLabel(names[at].long)
      }
    }
    .padding(.vertical, 6)
  }
}

/// A month whose days can be pressed, with up to three dots for what is on them.
struct MonthDays: View {
  let grid: MonthGrid
  let today: Day
  let chosen: Day?
  var high: CGFloat = 46
  var least: Day?
  var dots: (Day) -> Int = { _ in 0 }
  let choose: @MainActor (Day) -> Void

  var body: some View {
    VStack(spacing: 0) {
      WeekdayNames(grid: grid)
      LazyVGrid(
        columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 0
      ) {
        ForEach(grid.cells) { day in cell(day) }
      }
    }
  }
  private func cell(_ day: Day) -> some View {
    let inside = grid.contains(day)
    let isToday = day == today
    let isChosen = day == chosen
    let count = dots(day)
    return Button {
      Haptics.shared.play(.tick)
      choose(day)
    } label: {
      VStack(spacing: 2) {
        Text(day.dayOfMonth, format: .number).font(.system(.callout)).monospacedDigit()
          .fontWeight(isToday || isChosen ? .semibold : .regular)
          .foregroundStyle(
            isChosen ? Hue.ink : isToday ? Hue.gold : inside ? Hue.text : Hue.hint.opacity(0.55)
          )
          .frame(width: 32, height: 32)
          .background { if isChosen { Circle().fill(Hue.key) } }
          .overlay { if isToday, !isChosen { Circle().strokeBorder(Hue.gold.opacity(0.6)) } }
        HStack(spacing: 2) {
          ForEach(0..<min(count, 3), id: \.self) { _ in
            Circle().fill(Hue.lilac).frame(width: 4, height: 4)
          }
        }
        .frame(height: 4)
      }
      .frame(maxWidth: .infinity, minHeight: high)
      .contentShape(.rect)
    }
    .buttonStyle(Gives())
    .disabled(least.map { day < $0 } ?? false)
    .accessibilityLabel(day.long + (count > 0 ? ", \(count) due" : ""))
    .accessibilityAddTraits(isChosen ? .isSelected : [])
  }
}

/// A day, and a time if it can have one.
struct DateSheet: View {
  let title: String
  /// A day has to be chosen: there is no "No date".
  let needsDay: Bool
  let hasTime: Bool
  let save: @MainActor (Day?, TimeOfDay?) -> Void

  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var day: Day?
  @State private var time: TimeOfDay?
  @State private var grid: MonthGrid

  init(
    _ title: String, day: Day?, time: TimeOfDay? = nil, today: Day, weekStart: Int,
    needsDay: Bool = false, hasTime: Bool = true,
    save: @escaping @MainActor (Day?, TimeOfDay?) -> Void
  ) {
    self.title = title
    self.needsDay = needsDay
    self.hasTime = hasTime
    self.save = save
    _day = State(initialValue: day)
    _time = State(initialValue: time)
    _grid = State(initialValue: MonthGrid(day ?? today, weekStart: weekStart))
  }

  var body: some View {
    let today = desk.today
    SheetBody(title) {
      ScrollView(.horizontal) {
        HStack(spacing: 8) {
          Chip("Today", isOn: day == today) { take(today) }
          Chip("Tomorrow", isOn: day == today + 1) { take(today + 1) }
          Chip("Next week", isOn: day == nextWeek) { take(nextWeek) }
          if !needsDay { Chip("No date", isOn: day == nil) { take(nil) } }
        }
      }
      .scrollIndicators(.hidden).scrollClipDisabled()
      .padding(.bottom, 6)
      HStack(spacing: 0) {
        Text(grid.name).font(.headline)
          .frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 6)
        month(.left, "Previous month", -1)
        month(.right, "Next month", 1)
      }
      MonthDays(grid: grid, today: today, chosen: day, high: 42) { take($0) }
        .id(grid)
        .transition(.opacity)
      if hasTime { times }
      Key("Save", .main) {
        save(day, day == nil ? nil : time)
        dismiss()
      }
      .disabled(needsDay && day == nil)
      .padding(.top, 14)
    }
  }

  private var nextWeek: Day {
    let today = desk.today
    return today + (7 - (today.weekday - grid.weekStart + 7) % 7)
  }
  private func take(_ new: Day?) {
    withAnimation(Moves.by(.slide)) {
      day = new
      if let new, !grid.contains(new) { grid = MonthGrid(new, weekStart: grid.weekStart) }
      if new == nil { time = nil }
    }
  }
  private func month(_ sign: Sign, _ name: String, _ by: Int) -> some View {
    Button {
      Haptics.shared.play(.tick)
      withAnimation(Moves.by(.slide)) { grid = grid.moved(by: by) }
    } label: {
      Glyph(sign, 18).frame(width: 44, height: 44).contentShape(.rect)
    }
    .buttonStyle(Gives())
    .accessibilityLabel(name)
  }

  @ViewBuilder private var times: some View {
    if let time {
      HStack {
        Text("Time").foregroundStyle(Hue.faint)
        Spacer()
        Button("Remove time") { withAnimation(Moves.by(.slide)) { self.time = nil } }
          .font(.small).foregroundStyle(Hue.faint).frame(minHeight: 44)
      }
      .padding(.horizontal, 6)
      TimeWheels(time: Binding(get: { self.time ?? time }, set: { self.time = $0 }))
    } else {
      Key("Add time", .plain, sign: .clock) {
        withAnimation(Moves.by(.slide)) { time = nextHalfHour }
      }
      .disabled(day == nil)
      .padding(.top, 10)
    }
  }
  private var nextHalfHour: TimeOfDay {
    let now = Moment.now().wall(in: desk.planner.contents.preferences.zone).minutes
    return TimeOfDay(minutes: min((now / 30 + 1) * 30, 23 * 60 + 30))
  }
}

/// Hours, minutes in fives, and the half of the day.
struct TimeWheels: View {
  @Binding var time: TimeOfDay
  var body: some View {
    // (a minute that is not one of the fives stays what it is until the wheel is turned)
    let minutes = Set(stride(from: 0, to: 60, by: 5)).union([time.minute]).sorted()
    HStack(spacing: 0) {
      wheel("Hour", hour, (0..<12).map { ($0, "\($0 == 0 ? 12 : $0)") })
      wheel("Minute", minute, minutes.map { ($0, $0 < 10 ? "0\($0)" : "\($0)") })
      wheel("Half of the day", half, [(0, "AM"), (1, "PM")])
    }
    .frame(height: 132)
    .clipped()
  }
  private var hour: Binding<Int> {
    Binding(
      get: { time.hour % 12 }, set: { time = TimeOfDay($0 + time.hour / 12 * 12, time.minute) })
  }
  private var minute: Binding<Int> {
    Binding(get: { time.minute }, set: { time = TimeOfDay(time.hour, $0) })
  }
  private var half: Binding<Int> {
    Binding(
      get: { time.hour / 12 }, set: { time = TimeOfDay(time.hour % 12 + $0 * 12, time.minute) })
  }
  private func wheel(_ name: String, _ chosen: Binding<Int>, _ all: [(Int, String)]) -> some View {
    Picker(name, selection: chosen) {
      ForEach(all, id: \.0) { Text($0.1).tag($0.0) }
    }
    .pickerStyle(.wheel)
  }
}
