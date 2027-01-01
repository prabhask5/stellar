import Core
import SwiftUI

/// Routines: the month in rings, today, and all of them.
struct RoutinesScreen: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size
  /// Months before this one.
  @State private var back = 0
  @State private var manages = false

  var body: some View {
    TimelineView(.everyMinute) { _ in
      let today = desk.today
      let month = today.adding(months: -back)
      Page(
        "Routines",
        accessory: {
          RoundKey(.left, "Previous month") { go(1) }
          RoundKey(.right, "Next month") { go(-1) }.disabled(back == 0)
            .opacity(back == 0 ? 0.4 : 1)
        }
      ) {
        Color.clear.frame(height: size.isAccessibilitySize ? 12 : 52).accessibilityHidden(true)
        Card(corner: 30) {
          Text(Words.month(of: month)).font(.cardTitle).accessibilityAddTraits(.isHeader)
            .padding(.horizontal, 20).padding(.top, 14)
          MonthOfRings(month: month, today: today) { day in
            if day != today { desk.sheet = .day(day) }
          }
          .padding(.horizontal, 12).padding(.bottom, 12)
          .id(back).transition(.opacity)
        }
        .arrives(1, in: desk.sky)
        let part = desk.contents.share(on: today)
        Card(Hue.day(part).opacity(0.2), corner: 30) {
          if desk.planner.isWhole {
            DayPanel(day: today, title: "Today")
          } else {
            DustRows(3)
          }
        }
        .padding(.top, 14)
        .arrives(2, in: desk.sky)
        manage(today).padding(.top, 14).arrives(3, in: desk.sky)
      }
    }
  }
  private func go(_ by: Int) {
    Haptics.shared.play(.tick)
    withAnimation(Moves.by(.slide)) { back = max(0, back + by) }
  }

  private func manage(_ today: Day) -> some View {
    let all = desk.contents.routinesInOrder
    return Card {
      Button {
        Haptics.shared.play(.tick)
        withAnimation(Moves.by(.settle)) { manages.toggle() }
      } label: {
        HStack(spacing: 10) {
          Text("Manage routines").font(.system(.body, weight: .semibold))
          Spacer()
          Text("\(all.count { $0.ends.map { $0 >= today } ?? true }) active").font(.small)
            .foregroundStyle(Hue.faint)
          Glyph(.right, 17).rotationEffect(.degrees(manages ? 90 : 0))
        }
        .padding(.horizontal, 18).frame(minHeight: 60).contentShape(.rect)
      }
      .buttonStyle(Lights())
      .accessibilityValue(manages ? "Open" : "Folded away")
      .accessibilityIdentifier("manage")
      if manages {
        ForEach(all) { routine in
          Color.white.opacity(0.09).frame(height: 1).accessibilityHidden(true)
          row(routine, today, all.map(\.id))
        }
        if all.isEmpty {
          EmptyCard(
            "Nothing in orbit yet.",
            "A routine repeats on the days you choose. Each one you check off sends a star into the galaxy."
          )
        }
        Key("New routine", sign: .plus) { desk.sheet = .routine(nil) }
          .padding(EdgeInsets(top: 8, leading: 14, bottom: 14, trailing: 14))
      }
    }
  }
  private func row(_ routine: Routine, _ today: Day, _ ids: [String]) -> some View {
    let streak = desk.contents.streak(routine, today)
    return Button {
      desk.sheet = .routine(routine.id)
    } label: {
      HStack(spacing: 12) {
        EmojiTile(emoji: routine.emoji ?? "✨")
        VStack(alignment: .leading, spacing: 1) {
          Text(routine.name).lineLimit(2)
          Text(routine.planWords).font(.small).foregroundStyle(Hue.faint)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        Text(streak > 0 ? "\(streak)-day streak" : "No streak")
          .font(.small.weight(.medium)).foregroundStyle(streak > 0 ? Hue.gold : Hue.faint)
      }
      .padding(.horizontal, 14).padding(.vertical, 10).frame(minHeight: 60)
      .contentShape(.rect)
    }
    .buttonStyle(Lights())
    .reorders(routine.id, among: ids) { desk.planner.moveRoutine($0, before: $1) }
  }
}

extension Routine {
  /// "Every day · 8 glasses a day".
  var planWords: String {
    let words = Words.frequency(frequency)
    guard let total = measure.total else { return words }
    let amount = [Words.amount(total), measure.unit].compactMap { $0 }.joined(separator: " ")
    return "\(words) · \(amount) a day"
  }
}

/// A month of rings: one closes when all of its day is done, and whole days beside each other are joined.
struct MonthOfRings: View {
  let month: Day
  let today: Day
  let open: @MainActor (Day) -> Void
  @Environment(Desk.self) private var desk
  private let high: CGFloat = 46

  var body: some View {
    let weekStart = desk.contents.preferences.weekStart
    let grid = MonthGrid(month, weekStart: weekStart)
    let isWhole = desk.planner.isWhole
    let days = isWhole ? desk.contents.rings(month, today).joined().filter(\.isInMonth) : []
    VStack(spacing: 0) {
      WeekdayNames(grid: grid)
      ZStack(alignment: .top) {
        if isWhole {
          let line = StreakLine(whole: days.map(\.isWhole), empty: grid.empty, high: high)
          line.stroke(Hue.gold.opacity(0.26), style: .init(lineWidth: 8, lineCap: .round))
            .accessibilityHidden(true)
          line.stroke(Color(hex: 0xFFE2A6), style: .init(lineWidth: 1.8, lineCap: .round))
            .accessibilityHidden(true)
        }
        LazyVGrid(
          columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 0
        ) {
          ForEach(0..<grid.empty, id: \.self) { _ in Color.clear.frame(height: high) }
          if isWhole {
            ForEach(days) { it in
              Button {
                Haptics.shared.play(.tick)
                open(it.day)
              } label: {
                DayRing(number: it.day.dayOfMonth, part: it.share, isToday: it.day == today)
                  .frame(maxWidth: .infinity, minHeight: high).contentShape(.rect)
              }
              .buttonStyle(Gives())
              .accessibilityLabel(
                Words.long(it.day)
                  + (it.percent.map { ", \($0)% complete" }
                    ?? (it.day > today ? "" : ", a free day")))
            }
          } else {
            ForEach(0..<grid.count, id: \.self) { _ in Dust(32, 32).frame(height: high) }
          }
        }
      }
      .frame(height: high * CGFloat(grid.weeks), alignment: .top)
    }
  }
}

/// A day's routines: how much is done, and each of them.
struct DayPanel: View {
  let day: Day
  /// Nil where a sheet has it in its head.
  let title: String?
  @Environment(Desk.self) private var desk

  var body: some View {
    let all = desk.contents.routines(on: day)
    let part = desk.contents.share(on: day)
    let isToCome = day > desk.today
    let colour = Hue.day(part)
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .top) {
        VStack(alignment: .leading, spacing: 2) {
          if let title {
            Text(title).font(.cardTitle).accessibilityAddTraits(.isHeader)
          }
          if isToCome {
            Text("Scheduled").font(.small).foregroundStyle(Hue.faint)
          } else if !all.isEmpty {
            Text("\(all.count(where: \.isDone)) of \(all.count) done").font(.small)
              .monospacedDigit().foregroundStyle(Hue.faint).contentTransition(.numericText())
          }
        }
        Spacer()
        if let part, !isToCome {
          HStack(alignment: .firstTextBaseline, spacing: 0) {
            Text(Core.Progress.percent(part), format: .number)
              .font(.system(.largeTitle, weight: .semibold)).monospacedDigit()
              .contentTransition(.numericText(value: part))
            Text("%").font(.title3.weight(.semibold))
          }
          .foregroundStyle(colour)
          .accessibilityElement(children: .combine)
        }
      }
      .padding(.horizontal, 20)
      if let part, !isToCome {
        GoldBar(part, colour).padding(EdgeInsets(top: 8, leading: 20, bottom: 10, trailing: 20))
      }
      ForEach(all) { it in
        Color.white.opacity(0.09).frame(height: 1).padding(.horizontal, 14)
          .accessibilityHidden(true)
        DayRoutine(it: it, isToCome: isToCome)
      }
      if all.isEmpty {
        if desk.contents.routines.isEmpty {
          EmptyCard("No routines yet", "Add one below.")
        } else {
          EmptyCard("A free day", "Nothing is scheduled.")
        }
      }
    }
    .padding(.top, title == nil ? 0 : 16).padding(.bottom, 6)
  }
}

private struct DayRoutine: View {
  let it: RoutineOnDay
  let isToCome: Bool
  @Environment(Desk.self) private var desk
  @Environment(\.opensOver) private var opensOver
  @State private var at = Whereabout()

  var body: some View {
    Group {
      if let total = it.routine.measure.total {
        HStack(spacing: 12) {
          VStack(alignment: .leading, spacing: 9) {
            Button {
              open(.amount(routine: it.id, day: it.day))
            } label: {
              HStack(spacing: 8) {
                Text(it.routine.emoji ?? "✨").font(.system(size: 19))
                Text(it.routine.name).lineLimit(1)
                Text(Words.compact(it.amount)).fontWeight(.semibold)
                  .contentTransition(.numericText(value: it.amount)).fixedSize()
                Text("/ \(Words.compact(total))").foregroundStyle(Hue.faint).fixedSize()
                Spacer(minLength: 0)
              }
              .monospacedDigit()
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(isToCome)
            .accessibilityLabel(
              "\(it.routine.name), \(Words.amount(it.amount)) of \(Words.amount(total)) \(it.routine.measure.unit ?? "")"
            )
            GoldBar(it.over)
          }
          if !isToCome {
            WaitingRing(it.id)
            NumberSteps(it.routine.name, it.amount, shows: false) { by in
              let now = desk.contents.log(it.id, it.day)?.amount ?? 0
              desk.set(it, to: now + by)
            }
          }
        }
        .padding(EdgeInsets(top: 10, leading: 20, bottom: 12, trailing: 16))
      } else {
        HStack(spacing: 4) {
          Tick(it.routine.name, isOn: it.isDone) { desk.tick(it, from: at.middle) }
            .standing(at)
            .disabled(isToCome).opacity(isToCome ? 0.5 : 1)
          Text(it.routine.emoji ?? "✨").font(.system(size: 19)).padding(.trailing, 6)
          Text(it.routine.name).strikethrough(it.isDone)
            .foregroundStyle(it.isDone ? Hue.hint : Hue.text)
            .lineLimit(2)
          Spacer(minLength: 0)
        }
        .padding(.leading, 8).padding(.trailing, 16)
        .frame(minHeight: 56)
      }
    }
    .contextMenu {
      Section(it.routine.name) {
        Button("Edit routine", systemImage: "pencil") { open(.routine(it.id)) }
      }
    }
    .accessibilityIdentifier("routine")
  }
  private func open(_ sheet: Sheet) {
    if let opensOver { opensOver(sheet) } else { desk.sheet = sheet }
  }
}

// MARK: Sheets

struct DaySheet: View {
  let day: Day
  @Environment(Desk.self) private var desk
  var body: some View {
    SheetBody(Words.long(day)) { DayPanel(day: day, title: nil).padding(.horizontal, -14) }
  }
}

struct RoutineAmount: View {
  let routine: String
  let day: Day
  @Environment(Desk.self) private var desk
  var body: some View {
    let all = desk.contents.routines(on: day)
    if let it = all.first(where: { $0.id == routine }), let total = it.routine.measure.total {
      AmountSheet(
        title: "\(it.routine.emoji ?? "✨") \(it.routine.name)", amount: it.amount,
        about: "/ \(Words.amount(total)) \(it.routine.measure.unit ?? "")"
      ) { desk.set(it, to: $0) }
    } else {
      GoneSheet()
    }
  }
}

/// A new routine, or an old one.
struct RoutineForm: View {
  let id: String?
  enum Repeats: Hashable { case daily, weekdays, every }
  enum Which: String, Identifiable {
    case starts, ends
    var id: Self { self }
  }
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var emoji = "✨"
  @State private var name = ""
  @State private var note = ""
  @State private var counts = false
  @State private var total = ""
  @State private var unit = ""
  @State private var starts: Day?
  @State private var ends: Day?
  @State private var repeats = Repeats.daily
  @State private var weekdays: Set<Int> = [1, 3, 5]
  @State private var every = 2
  @State private var wrong: Routine.Wrong?
  @State private var chooses: Which?
  @State private var isRead = false

  private var old: Routine? { id.flatMap { desk.contents.routines[$0] } }

  var body: some View {
    let old = old
    let it = made
    SheetBody(old == nil ? "New routine" : "Edit routine") {
      if old != nil {
        HStack(spacing: 8) {
          Glyph(.info, 18)
          Text("Changes apply to every day, past and future.")
        }
        .font(.small).foregroundStyle(Hue.faint)
      }
      EmojiAndName(
        emoji: $emoji, name: $name, hint: "Meditate, read, stretch…",
        wrong: wrong == .name ? wrong?.words : nil)
      Field("Description (optional)", "", text: $note, lines: true)
      Segments(
        "Routine type", [(false, "Todo"), (true, "Progress")], chosen: $counts, inCard: true)
      if counts {
        TotalAndUnit(
          name: "Daily total", hint: "8", unitHint: "glasses", total: $total, unit: $unit,
          wrong: wrong == .total ? wrong?.words : nil)
      }
      if let old {
        if old.measure.isCounted != counts {
          Warning("Another type clears what is recorded so far, and the streak with it.")
        } else if counts, let new = Typed.number(total), new != old.measure.total {
          Warning("Another total clears what is recorded so far, and the streak with it.")
        }
      }
      Flow {
        Chip(startWords(it), sign: .calendar, isOn: true) { chooses = .starts }
        Chip(
          ends.map { "Ends " + Words.short($0, today: desk.today) } ?? "Ends (optional)",
          sign: .calendar, isOn: ends != nil
        ) { chooses = .ends }
      }
      if wrong == .ends, let wrong {
        Text(wrong.words).font(.small).foregroundStyle(Hue.danger)
      }
      Segments(
        "Frequency",
        [(.daily, "Every day"), (.weekdays, "Weekdays"), (.every, "Every N days")],
        chosen: $repeats.animation(Moves.by(.slide)), inCard: true)
      if repeats == .weekdays { days }
      if repeats == .every {
        HStack(spacing: 12) {
          Text("Every")
          NumberSteps("Every so many days", Double(every), in: 2...365) { every += Int($0) }
          Text("days")
        }
      }
      next(it)
      FormKeys(
        old == nil ? "Add routine" : "Save",
        delete: old.map { routine -> @MainActor () -> Void in { desk.askToDelete(routine) } },
        save: save)
    }
    .onAppear(perform: read)
    .onChange(of: name) { if wrong == .name { wrong = nil } }
    .onChange(of: total) { if wrong == .total { wrong = nil } }
    .sheet(item: $chooses) { which in
      DateSheet(
        which == .starts ? "Starts" : "Ends", day: which == .starts ? it.starts : ends,
        today: desk.today, weekStart: desk.contents.preferences.weekStart,
        needsDay: which == .starts, hasTime: false
      ) { day, _ in
        if which == .starts { starts = day } else { ends = day }
        if wrong == .ends { wrong = nil }
      }
      .environment(desk)
    }
  }

  private var days: some View {
    let first = desk.contents.preferences.weekStart
    return HStack(spacing: 4) {
      ForEach(0..<7, id: \.self) { at in
        let day = (at + first) % 7
        let on = weekdays.contains(day)
        Button {
          Haptics.shared.play(.tick)
          withAnimation(Moves.by(.slide)) { weekdays.formSymmetricDifference([day]) }
          if wrong == .days { wrong = nil }
        } label: {
          Text(Words.weekday(day).prefix(3)).font(.system(.footnote, weight: .semibold))
            .lineLimit(1).minimumScaleFactor(0.6)
            .foregroundStyle(on ? Hue.ink : Hue.text)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(on ? Hue.gold : Hue.fill, in: .capsule)
        }
        .buttonStyle(Gives())
        .accessibilityLabel(Words.weekday(day))
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
  }
  private func next(_ it: Routine) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      if repeats == .weekdays, weekdays.isEmpty {
        Text("Choose at least one day.").foregroundStyle(wrong == .days ? Hue.danger : Hue.faint)
      } else {
        Text("\(Words.frequency(it.frequency)) · next 14 dates").foregroundStyle(Hue.faint)
        ScrollView(.horizontal) {
          HStack(spacing: 6) {
            ForEach(it.next(14, from: desk.today)) { day in
              Text("\(Words.weekday(day.weekday).prefix(3)) \(Words.short(day))")
                .padding(.horizontal, 11).frame(minHeight: 32)
                .background(Hue.fill, in: .capsule)
            }
          }
        }
        .scrollIndicators(.hidden)
      }
    }
    .font(.small)
    .padding(.horizontal, 16).padding(.vertical, 14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Hue.well, in: .rect(cornerRadius: Round.well))
  }

  private func startWords(_ it: Routine) -> String {
    it.starts == desk.today ? "Starts today" : "Starts " + Words.short(it.starts, today: desk.today)
  }
  private func read() {
    guard !isRead else { return }
    isRead = true
    guard let old else { return }
    emoji = old.emoji ?? "✨"
    name = old.name
    note = old.note ?? ""
    counts = old.measure.isCounted
    total = old.measure.total.map(Typed.words) ?? ""
    unit = old.measure.unit ?? ""
    starts = old.starts
    ends = old.ends
    switch old.frequency {
    case .daily: repeats = .daily
    case .weekdays(let days):
      repeats = .weekdays
      weekdays = days
    case .every(let n):
      repeats = .every
      every = n
    }
  }
  /// The routine as it is typed.
  private var made: Routine {
    let old = old
    var it =
      old
      ?? Routine(
        name: "", starts: desk.today,
        order: Rank.atEnd(desk.contents.routines.values.map(\.order)))
    it.name = name.trimmingCharacters(in: .whitespacesAndNewlines)
    it.note = Typed.kept(note)
    if old != nil || emoji != "✨" { it.emoji = old?.emoji == nil && emoji == "✨" ? nil : emoji }
    it.measure =
      counts ? .count(of: Typed.number(total) ?? 0, unit: Typed.kept(unit)) : .tick
    it.starts = starts ?? old?.starts ?? desk.today
    it.ends = ends
    it.frequency =
      switch repeats {
      case .daily: .daily
      case .weekdays: .weekdays(weekdays)
      case .every: .every(every)
      }
    return it
  }
  private func save() {
    let it = made
    wrong = it.wrong
    if let wrong {
      AccessibilityNotification.Announcement(wrong.words).post()
      return Haptics.shared.play(.error)
    }
    if old != it {
      desk.save(it)
    }
    dismiss()
  }
}
