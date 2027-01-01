import Core
import SwiftUI

/// Goals: a line to think of, how much of the time is over, dates to count down to, and the lists as planets.
struct GoalsScreen: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    TimelineView(.everyMinute) { _ in
      let now = desk.now
      Page("Goals", accessory: { RoundKey(.gear, "Settings") { desk.go(.settings(.list)) } }) {
        Color.clear.frame(height: size.isAccessibilitySize ? 12 : 52).accessibilityHidden(true)
        if desk.planner.isWhole {
          if let quote = desk.contents.quote(desk.today) {
            QuoteCard(quote: quote).arrives(1, in: desk.sky)
          }
          TimeCard(time: TimeProgress(now, desk.contents.preferences)) {
            desk.go(.settings(.general))
          }
          .padding(.top, 14).arrives(2, in: desk.sky)
          dates(now).arrives(3, in: desk.sky)
          lists.arrives(4, in: desk.sky)
        } else {
          Card(inset: 24) {
            VStack(alignment: .leading, spacing: 10) {
              Dust(250, 18)
              Dust(210, 18)
              Dust(160, 18)
            }
          }
          Card { DustRows(4) }.padding(.top, 14)
        }
      }
    }
  }

  // MARK: Dates

  @ViewBuilder private func dates(_ now: Moment) -> some View {
    let all = desk.contents.dates(now)
    let next = all.coming.first { !desk.contents.countdown(to: $0, now).isPast }
    let over = all.coming.filter { desk.contents.countdown(to: $0, now).isPast } + all.past
    SectionHead("Upcoming events", add: "New event") { desk.sheet = .event(nil) }
    if all.coming.isEmpty, all.past.isEmpty {
      Text("Nothing to count down to yet. Add a date or a deadline and watch it approach.")
        .foregroundStyle(Hue.label).skyShade().padding(.horizontal, 6)
    }
    VStack(spacing: 10) {
      if let next { NextDate(event: next, left: desk.contents.countdown(to: next, now)) }
      ForEach(all.coming.filter { $0.id != next?.id && !over.contains($0) } + over) { event in
        row(event, desk.contents.countdown(to: event, now))
      }
    }
  }
  private func row(_ event: DateEvent, _ left: Countdown) -> some View {
    Button {
      desk.sheet = .event(event.id)
    } label: {
      HStack(spacing: 12) {
        EmojiTile(emoji: event.emoji)
        VStack(alignment: .leading, spacing: 1) {
          Text(event.name).font(.system(.body, weight: .semibold)).lineLimit(1)
          Text(event.whenWords(desk.today)).font(.small).foregroundStyle(Hue.faint)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        Text(Words.countdown(left)).font(.system(.body, weight: .semibold)).monospacedDigit()
          .foregroundStyle(left.isPast ? Hue.faint : left.isToday ? Hue.gold : Hue.text)
          .fixedSize()
      }
      .padding(EdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 16))
      .plate(corner: 26)
    }
    .buttonStyle(Gives())
    .opacity(left.isPast ? 0.6 : 1)
    .contextMenu { menu(event) }
  }
  @ViewBuilder private func menu(_ event: DateEvent) -> some View {
    Section(event.name) {
      Button("Edit", systemImage: "pencil") { desk.sheet = .event(event.id) }
      Button("Delete", systemImage: "trash", role: .destructive) { desk.delete(event) }
    }
  }

  // MARK: Lists

  @ViewBuilder private var lists: some View {
    let all = desk.contents.goalListsInOrder
    SectionHead("Goal lists", add: "New goal list") { desk.sheet = .goalListForm(nil) }
    if all.isEmpty {
      Card {
        EmptyCard(
          "No planets yet",
          "Create a list and add goals to it. Its planet grows as you make progress.")
      }
    } else {
      LazyVGrid(columns: Tiles.columns(size), spacing: 12) {
        ForEach(Array(all.enumerated()), id: \.element.id) { at, list in
          GoalTile(list: list, at: at)
            .contextMenu {
              Section(list.name) {
                Button("Open", systemImage: "list.bullet") { desk.sheet = .goals(list.id) }
                Button("Edit", systemImage: "pencil") { desk.sheet = .goalListForm(list.id) }
                Button("Delete", systemImage: "trash", role: .destructive) {
                  desk.askToDelete(list)
                }
              }
            }
            .reorders(list.id, among: all.map(\.id)) { desk.planner.moveList($0, before: $1) }
        }
      }
    }
  }
}

extension DateEvent {
  /// "Tuesday, Jan 12 · 9:00 AM".
  func whenWords(_ today: Day) -> String {
    let words = Words.long(day) + (day.year == today.year ? "" : ", \(String(day.year))")
    return words + (time.map { " · " + Words.time($0) } ?? "")
  }
}

private struct QuoteCard: View {
  let quote: Quote
  var body: some View {
    Card(inset: 24) {
      Text("“\(quote.text)”").font(.system(.title3, weight: .medium)).lineSpacing(3)
        .fixedSize(horizontal: false, vertical: true)
      if !quote.author.isEmpty {
        Text(quote.author).font(.small).foregroundStyle(Hue.faint).padding(.top, 8)
      }
    }
    .accessibilityElement(children: .combine)
  }
}

private struct TimeCard: View {
  let time: TimeProgress
  let addBirthdate: @MainActor () -> Void
  var body: some View {
    Card {
      VStack(spacing: 0) {
        line("Day", time.day, Hue.gold)
        line("Week", time.week, Hue.peach)
        line("Month", time.month, Hue.rose)
        line("Year", time.year, Hue.lilac)
        line("Life", time.life, Hue.azure)
      }
      .padding(.horizontal, 20).padding(.vertical, 14)
    }
  }
  private func line(_ name: String, _ part: Double?, _ colour: Color) -> some View {
    HStack(spacing: 12) {
      Text(name).foregroundStyle(Hue.faint).frame(minWidth: 52, alignment: .leading)
      if let part {
        GoldBar(part, colour)
        Text("\(Core.Progress.percent(part))%").font(.system(.body, weight: .semibold))
          .monospacedDigit().frame(minWidth: 44, alignment: .trailing)
      } else {
        Button("Add your birthdate", action: addBirthdate)
          .font(.system(.body, weight: .medium)).foregroundStyle(Hue.gold)
          .frame(maxWidth: .infinity, alignment: .leading)
          .contentShape(.rect)
      }
    }
    .frame(minHeight: 38)
  }
}

/// The next date, large, with what is left until it.
private struct NextDate: View {
  let event: DateEvent
  let left: Countdown
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    Button {
      desk.sheet = .event(event.id)
    } label: {
      VStack(alignment: .leading, spacing: 16) {
        HStack(spacing: 14) {
          EmojiTile(emoji: event.emoji, size: 54)
          VStack(alignment: .leading, spacing: 1) {
            Text("Next up").font(.small.weight(.semibold)).foregroundStyle(Hue.gold)
            Text(event.name).font(.cardTitle).lineLimit(size.isAccessibilitySize ? 3 : 1)
            Text(event.whenWords(desk.today)).font(.small).foregroundStyle(Hue.faint)
          }
        }
        .padding(.trailing, size.isAccessibilitySize ? 0 : 70)
        if left.isToday {
          Text("Today").font(.system(size: 46, weight: .semibold)).foregroundStyle(Hue.gold)
        } else {
          HStack(alignment: .top, spacing: 8) {
            ForEach(units, id: \.self) { unit in
              let n = left(unit)
              VStack(spacing: 0) {
                Text(n, format: .number).font(.system(.title2, weight: .semibold))
                  .monospacedDigit().contentTransition(.numericText(value: Double(n)))
                Text(name(unit, n)).font(.caption).foregroundStyle(Hue.faint)
              }
              .lineLimit(1).minimumScaleFactor(0.6)
              .frame(maxWidth: .infinity).padding(.vertical, 9)
              .background(Hue.well, in: .rect(cornerRadius: 18))
            }
          }
          .animation(Moves.by(.slide), value: left.minutes)
        }
      }
      .padding(16)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(alignment: .topTrailing) {
        PlanetPicture(hue: 2, size: 0.5, moons: 0, seed: 0.7).frame(width: 118, height: 118)
          .offset(x: 18, y: -14).accessibilityHidden(true)
      }
      .clipShape(.rect(cornerRadius: Round.great))
      .plate(corner: Round.great)
    }
    .buttonStyle(Gives())
    .accessibilityElement(children: .combine)
  }
  /// Weeks, days, hours and minutes; a date that is further off begins with its years or months.
  private var units: [Countdown.Unit] {
    let all: [Countdown.Unit] = [.years, .months, .weeks, .days, .hours, .minutes]
    let first = min(all.firstIndex { left($0) > 0 } ?? 2, 2)
    return Array(all[first..<first + 4])
  }
  private func name(_ unit: Countdown.Unit, _ n: Int) -> String {
    if unit == .minutes { return "min" }
    return n == 1 ? String(unit.rawValue.dropLast()) : unit.rawValue
  }
}

/// A list of goals: its planet, and how far it is.
private struct GoalTile: View {
  let list: ItemList
  let at: Int
  @Environment(Desk.self) private var desk

  var body: some View {
    let it = desk.contents.progress(of: list.id)
    Button {
      desk.sheet = .goals(list.id)
    } label: {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .top) {
          Text(list.emoji).font(.system(size: 28))
          WaitingRing(list.id).padding(.top, 10)
          Spacer()
        }
        Spacer(minLength: 34)
        Text(list.name).font(.system(.body, weight: .semibold)).lineLimit(2)
          .multilineTextAlignment(.leading)
        Text(it.count == 0 ? "No goals yet" : "\(it.reached) of \(it.count) · \(percent(it))%")
          .font(.small).monospacedDigit().foregroundStyle(Hue.faint)
          .contentTransition(.numericText())
          .padding(.top, 2).padding(.bottom, 9)
        GoldBar(it.share, Hue.planet(at))
      }
      .padding(16)
      .frame(maxWidth: .infinity, minHeight: 158, alignment: .leading)
      .background(alignment: .topTrailing) {
        PlanetPicture(
          hue: at, size: it.share, moons: min(it.reached, 6), seed: 0.2 + Double(at) * 0.31,
          swells: desk.sky.swells
        )
        .frame(width: 112, height: 112).offset(x: 8, y: -6)
        .accessibilityHidden(true)
      }
      .clipShape(.rect(cornerRadius: Round.card))
      .plate()
    }
    .buttonStyle(Gives())
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("goal-list")
  }
}

/// The number may go past 100, once every goal is reached.
private func percent(_ it: ListProgress) -> Int {
  it.over > 1 ? Int((it.over * 100).rounded()) : it.percent
}

// MARK: Sheets

/// The goals of a list.
struct GoalsSheet: View {
  let id: String
  @Environment(Desk.self) private var desk
  @Environment(\.opensOver) private var opensOver

  var body: some View {
    if let list = desk.contents.goalLists[id] {
      let goals = desk.contents.goals(in: id)
      let it = desk.contents.progress(of: id)
      let at = desk.contents.goalListsInOrder.firstIndex { $0.id == id } ?? 0
      SheetBody("\(list.emoji) \(list.name)") {
        SheetKey(.edit, "Edit goal list") { opensOver?(.goalListForm(id)) }
      } content: {
        if goals.isEmpty {
          EmptyCard(
            "A planet waiting to grow",
            "Add the first goal. This list’s planet grows as you make progress.")
        } else {
          LazyVStack(spacing: 0) {
            ForEach(goals) { goal in
              GoalRow(goal: goal, colour: Hue.planet(at))
                .reorders(goal.id, among: goals.map(\.id)) {
                  desk.planner.moveGoal($0, before: $1)
                }
              if goal.id != goals.last?.id {
                Color.white.opacity(0.09).frame(height: 1).accessibilityHidden(true)
              }
            }
          }
        }
        HStack {
          Text(
            it.count == 0
              ? "No goals yet" : "\(it.reached) of \(it.count) complete · \(percent(it))%"
          )
          .font(.small).monospacedDigit().foregroundStyle(Hue.faint)
          .contentTransition(.numericText())
          Spacer()
          Key("New goal", .small, sign: .plus) { opensOver?(.goal(list: id, id: nil)) }
        }
      }
    } else {
      GoneSheet()
    }
  }
}

private struct GoalRow: View {
  let goal: Goal
  let colour: Color
  @Environment(Desk.self) private var desk
  @Environment(\.opensOver) private var opensOver
  @State private var at = Whereabout()

  var body: some View {
    Group {
      if let total = goal.measure.total {
        VStack(spacing: 10) {
          HStack(spacing: 10) {
            Button {
              opensOver?(.goal(list: goal.list, id: goal.id))
            } label: {
              VStack(alignment: .leading, spacing: 1) {
                Text(goal.name).lineLimit(2)
                HStack(spacing: 0) {
                  Text(Words.amount(goal.amount)).fontWeight(.bold).foregroundStyle(Hue.text)
                    .contentTransition(.numericText(value: goal.amount))
                  Text(" of \(Words.amount(total)) \(goal.measure.unit ?? "")")
                }
                .font(.small).monospacedDigit().foregroundStyle(Hue.faint)
              }
              .multilineTextAlignment(.leading)
              .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            WaitingRing(goal.id)
            NumberSteps(goal.name, goal.amount, shows: false) { desk.step(goal, by: $0) }
              .contextMenu {
                Button("Type the amount", systemImage: "number") {
                  opensOver?(.goalAmount(goal.id))
                }
              }
          }
          GoldBar(goal.over, colour)
        }
        .padding(.vertical, 12)
      } else {
        HStack(spacing: 4) {
          Tick(goal.name, isOn: goal.isDone) { desk.tick(goal, from: at.middle) }
            .padding(.leading, -10).standing(at)
          Button {
            opensOver?(.goal(list: goal.list, id: goal.id))
          } label: {
            Text(goal.name).strikethrough(goal.isDone)
              .foregroundStyle(goal.isDone ? Hue.hint : Hue.text)
              .multilineTextAlignment(.leading)
              .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
              .contentShape(.rect)
          }
          .buttonStyle(.plain)
          WaitingRing(goal.id)
        }
      }
    }
    .accessibilityIdentifier("goal")
  }
}

/// A new goal, or an old one.
struct GoalForm: View {
  let list: String
  let id: String?
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @Environment(\.opensOver) private var opensOver
  @State private var name: String?
  @State private var note: String?
  @State private var counts: Bool?
  @State private var total: String?
  @State private var unit: String?
  @State private var wrong: Goal.Wrong?

  private var old: Goal? { id.flatMap { desk.contents.goals[$0] } }

  var body: some View {
    let old = old
    let isCounted = counts ?? old?.measure.isCounted ?? false
    SheetBody(old == nil ? "New goal" : "Edit goal") {
      Field(
        "Name", "What do you want to achieve?", text: bind($name, old?.name),
        wrong: wrong == .name ? wrong?.words : nil)
      Field("Description (optional)", "", text: bind($note, old?.note), lines: true)
      Segments(
        "Goal type", [(false, "Todo"), (true, "Progress")],
        chosen: Binding(get: { isCounted }, set: { counts = $0 }), inCard: true)
      Text(
        isCounted ? "Counts up towards a total, like 20 books or 500 km." : "Done or not done."
      )
      .font(.small).foregroundStyle(Hue.faint)
      if isCounted {
        TotalAndUnit(
          name: "Total", hint: "20", unitHint: "books",
          total: bind($total, old?.measure.total.map(Typed.words)),
          unit: bind($unit, old?.measure.unit), wrong: wrong == .total ? wrong?.words : nil)
        if let old, old.measure.isCounted {
          Key("Type the amount, now \(Words.amount(old.amount))") {
            opensOver?(.goalAmount(old.id))
          }
        }
      }
      if old?.measure.isCounted == true, !isCounted {
        Warning("Switching to a todo goal clears its recorded progress.")
      }
      FormKeys(
        old == nil ? "Add goal" : "Save",
        delete: old.map { goal -> @MainActor () -> Void in
          {
            dismiss()
            desk.delete(goal)
          }
        }, save: save
      )
      .padding(.top, 4)
    }
  }
  private func bind(_ typed: Binding<String?>, _ was: String?) -> Binding<String> {
    Binding(
      get: { typed.wrappedValue ?? was ?? "" },
      set: {
        typed.wrappedValue = $0
        wrong = nil
      })
  }
  private func save() {
    let old = old
    var goal =
      old
      ?? Goal(
        list: list, name: "", order: Rank.atEnd(desk.contents.goals(in: list).map(\.order)))
    goal.name = (name ?? goal.name).trimmingCharacters(in: .whitespacesAndNewlines)
    if let note { goal.note = Typed.kept(note) }
    if counts ?? goal.measure.isCounted {
      goal.measure = .count(
        of: total.map { Typed.number($0) ?? 0 } ?? goal.measure.total ?? 0,
        unit: unit.map { Typed.kept($0) } ?? goal.measure.unit)
    } else if goal.measure.isCounted {
      goal.measure = .tick
      goal.amount = 0
    }
    wrong = goal.wrong
    guard wrong == nil else { return Haptics.shared.play(.error) }
    if goal != old { desk.save(goal) }
    dismiss()
  }
}

/// What is typed into a field for a number.
enum Typed {
  static func number(_ text: String) -> Double? {
    let text = text.trimmingCharacters(in: .whitespaces)
    if let number = try? Double(text, format: .number) { return number }
    return Double(text.replacingOccurrences(of: ",", with: "."))
  }
  /// As it stands in the field: every digit, and no dots between thousands.
  static func words(_ number: Double) -> String {
    number.formatted(.number.grouping(.never).precision(.fractionLength(0...6)))
  }
  static func kept(_ text: String) -> String? {
    let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return text.isEmpty ? nil : text
  }
}

/// Said before *Save*.
struct Warning: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(.small).foregroundStyle(Hue.peach)
      .fixedSize(horizontal: false, vertical: true)
      .accessibilityIdentifier("warning")
  }
}

struct TotalAndUnit: View {
  let name: String
  let hint: String
  let unitHint: String
  @Binding var total: String
  @Binding var unit: String
  let wrong: String?
  var body: some View {
    HStack(alignment: .top, spacing: 12) {
      Field(name, hint, text: $total, wrong: wrong).keyboardType(.decimalPad)
      Field("Unit (optional)", unitHint, text: $unit)
    }
  }
}

/// An amount, in large: with the steps, or typed.
struct AmountSheet: View {
  let title: String
  let amount: Double
  let about: String
  let set: @MainActor (Double) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var typed = ""
  /// Letters that are not kept yet. Without them nothing is written, so that what another device did stays.
  @State private var isNew = false
  @FocusState private var writes: Bool

  var body: some View {
    SheetBody(title) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        TextField("Amount", text: letters, prompt: Text(Typed.words(amount)))
          .font(.system(size: 54, weight: .semibold)).monospacedDigit()
          .keyboardType(.decimalPad).focused($writes).tint(Hue.gold)
          .multilineTextAlignment(.trailing).minimumScaleFactor(0.5)
          .fixedSize(horizontal: typed.count < 9, vertical: false)
          .accessibilityIdentifier("amount")
        Text(about).font(.title3).foregroundStyle(Hue.faint)
      }
      .frame(maxWidth: .infinity)
      .contentShape(.rect)
      .onTapGesture { writes = true }
      HStack {
        Spacer()
        NumberSteps(title, Typed.number(typed) ?? amount) { by in
          let new = max(0, (Typed.number(typed) ?? amount) + by)
          typed = Typed.words(new)
          isNew = false
          set(new)
        }
        Spacer()
      }
      .padding(.vertical, 6)
      Key("Done", .main) {
        keep()
        dismiss()
      }
    }
    .onAppear { typed = Typed.words(amount) }
    .onDisappear { keep() }
    .onChange(of: amount) { if !isNew, !writes { typed = Typed.words(amount) } }
  }
  private var letters: Binding<String> {
    Binding(
      get: { typed },
      set: {
        isNew = isNew || $0 != typed
        typed = $0
      })
  }
  private func keep() {
    guard isNew else { return }
    isNew = false
    if let new = Typed.number(typed), new >= 0, new != amount { set(new) }
  }
}

struct GoalAmount: View {
  let id: String
  @Environment(Desk.self) private var desk
  var body: some View {
    if let goal = desk.contents.goals[id], let total = goal.measure.total {
      AmountSheet(
        title: goal.name, amount: goal.amount,
        about: "/ \(Words.amount(total)) \(goal.measure.unit ?? "")"
      ) {
        if let now = desk.contents.goals[id] { desk.set(now, to: $0) }
      }
    } else {
      GoneSheet()
    }
  }
}

/// A date to count down to.
struct EventForm: View {
  let id: String?
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var name: String?
  @State private var emoji: String?
  @State private var day: Day?
  @State private var time: TimeOfDay?
  @State private var wrong: String?
  @State private var wrongDay = false
  @State private var chooses = false
  @State private var isRead = false

  private var old: DateEvent? { id.flatMap { desk.contents.events[$0] } }

  var body: some View {
    let old = old
    SheetBody(old == nil ? "New event" : "Edit event") {
      EmojiAndName(
        emoji: Binding(get: { emoji ?? old?.emoji ?? "📅" }, set: { emoji = $0 }),
        name: Binding(
          get: { name ?? old?.name ?? "" },
          set: {
            name = $0
            wrong = nil
          }), hint: "A date or a deadline", wrong: wrong)
      HStack(spacing: 10) {
        Chip(
          day.map {
            Words.short($0, today: desk.today) + (time.map { ", " + Words.time($0) } ?? "")
          }
            ?? "Date", sign: .calendar, isOn: day != nil
        ) { chooses = true }
        if day == nil {
          Text("Pick the day to count down to.").font(.small)
            .foregroundStyle(wrongDay ? Hue.danger : Hue.faint)
        }
      }
      FormKeys(
        old == nil ? "Add event" : "Save",
        delete: old.map { event -> @MainActor () -> Void in
          {
            dismiss()
            desk.delete(event)
          }
        }, save: save)
    }
    .onAppear {
      guard !isRead else { return }
      isRead = true
      day = old?.day
      time = old?.time
    }
    .sheet(isPresented: $chooses) {
      DateSheet(
        "Date", day: day, time: time, today: desk.today,
        weekStart: desk.contents.preferences.weekStart, needsDay: true
      ) {
        day = $0
        time = $1
        wrongDay = false
      }
      .environment(desk)
    }
  }
  private func save() {
    let name = (name ?? old?.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    wrong = name.isEmpty ? "Give it a name." : nil
    wrongDay = day == nil
    guard !name.isEmpty, let day else { return Haptics.shared.play(.error) }
    var event = old ?? DateEvent(name: name, day: day)
    event.name = name
    event.day = day
    event.time = time
    if let emoji { event.emoji = emoji }
    if event != old { desk.save(event) }
    dismiss()
  }
}
