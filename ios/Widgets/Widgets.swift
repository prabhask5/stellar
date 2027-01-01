import AppIntents
import Core
import Standards
import SwiftUI
import WidgetKit
import Wire

@main
struct Widgets: WidgetBundle {
  var body: some Widget {
    TodayWidget()
    TimerWidget()
    DateWidget()
    MonthWidget()
    RoundWidget()
    WideWidget()
    NewTaskControl()
    StartFocusControl()
    FocusLive()
  }
}

// MARK: What they show

nonisolated struct Seen: TimelineEntry {
  let date: Date
  /// What the app wrote down last. Nil before it ever did.
  let glance: Glance?
  var today: Day { Day.of(Moment(date), in: glance?.zone ?? TimeZone.current.identifier) }
  var open: [Glance.Item] { (glance?.tasks ?? []).filter { $0.day <= today } }
  var left: Int { open.count }
  /// The timer, unless its phase is long over and nobody said so.
  var timer: FocusActivityAttributes.ContentState? {
    guard let it = glance.map({ FocusActivityAttributes.ContentState($0.timer) }) else {
      return nil
    }
    if it.isRunning, let ends = it.ends, date >= ends { return nil }
    return it.status == "idle" ? nil : it
  }
}

/// New with each change, when the app says so, at midnight, and when the timer's phase is over.
nonisolated struct Teller: TimelineProvider {
  private func now(_ date: Date = Date()) -> Seen {
    Seen(date: date, glance: Standards.shared.value(Glance.self, for: Outdoors.glance))
  }
  func placeholder(in context: Context) -> Seen { Seen(date: Date(), glance: nil) }
  func getSnapshot(in context: Context, completion: @escaping (Seen) -> Void) {
    completion(now())
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Seen>) -> Void) {
    var calendar = Calendar.current
    let first = now()
    if let zone = first.glance.flatMap({ TimeZone(identifier: $0.zone) }) {
      calendar.timeZone = zone
    }
    let midnight =
      calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: Date()))
      ?? Date().addingTimeInterval(86400)
    var all = [first, now(midnight)]
    if let ends = first.timer?.ends, ends > Date(), ends < midnight { all.insert(now(ends), at: 1) }
    completion(Timeline(entries: all, policy: .after(midnight.addingTimeInterval(3600))))
  }
}

/// The ground of all of them: the night, with a light in a corner. Tinted or clear it falls away.
private struct OnSky<Content: View>: View {
  let it: Seen
  @ViewBuilder let content: (Glance) -> Content
  var body: some View {
    Group {
      if let glance = it.glance {
        content(glance)
      } else {
        Text("Open Stellar once.").font(.subheadline).foregroundStyle(Hue.faint)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .foregroundStyle(Hue.text)
    .containerBackground(for: .widget) { Night(seed: it.today.number) }
    .environment(\.colorScheme, .dark)
  }
}

/// A piece of the galaxy, another one each day.
private struct Night: View {
  let seed: Int
  var body: some View {
    Canvas { @Sendable [seed] at, size in
      at.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Hue.void))
      let heart = CGPoint(x: size.width * 0.86, y: size.height * 0.16)
      let far = max(size.width, size.height)
      at.fill(
        Path(CGRect(origin: .zero, size: size)),
        with: .radialGradient(
          Gradient(colors: [
            Hue.goldBright.opacity(0.5), Hue.violet.opacity(0.3), Hue.violet.opacity(0),
          ]), center: heart, startRadius: 0, endRadius: far * 0.75))
      var state = UInt64(bitPattern: Int64(seed)) &* 0x9E37_79B9_7F4A_7C15 | 1
      func next() -> Double {
        state ^= state << 13
        state ^= state >> 7
        state ^= state << 17
        return Double(state % 10_000) / 10_000
      }
      for n in 0..<170 {
        // (two arms that wind round the heart, and stars of nobody's between them)
        let isOfArm = n < 120
        let r = next()
        let turn =
          (n % 2 == 0 ? 0 : Double.pi) + r * 4.2 + (next() - 0.5) * 0.7 + Double(seed % 7) * 0.4
        let point =
          isOfArm
          ? CGPoint(
            x: heart.x + cos(turn) * r * far * 0.8, y: heart.y + sin(turn) * r * far * 0.42)
          : CGPoint(x: next() * size.width, y: next() * size.height)
        let side = 0.5 + next() * 1.1
        at.fill(
          Path(ellipseIn: CGRect(x: point.x, y: point.y, width: side, height: side)),
          with: .color((n % 5 == 0 ? Hue.lilac : .white).opacity(0.25 + next() * 0.55)))
      }
    }
    .overlay {
      LinearGradient(
        colors: [.clear, Hue.void.opacity(0.55)], startPoint: .topTrailing, endPoint: .bottomLeading
      )
    }
  }
}

// MARK: Today

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "today", provider: Teller()) { it in
      OnSky(it: it) { TodayView(it: it, glance: $0) }.widgetURL(Doorway.tasks)
    }
    .configurationDisplayName("Today")
    .description("What is left of today.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}
private struct TodayView: View {
  let it: Seen
  let glance: Glance
  @Environment(\.widgetFamily) private var family
  var body: some View {
    if it.left == 0 {
      VStack(alignment: .leading, spacing: 2) {
        Spacer(minLength: 0)
        Text("Clear skies").font(.headline)
        Text("Nothing left in orbit today.").font(.footnote).foregroundStyle(Hue.faint)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    } else if family == .systemSmall {
      VStack(alignment: .leading, spacing: 2) {
        Text(it.left, format: .number).font(.system(size: 46, weight: .semibold))
          .monospacedDigit().minimumScaleFactor(0.5).widgetAccentable()
        Text("left today").font(.footnote).foregroundStyle(Hue.faint)
        Spacer(minLength: 0)
        Text(Self.name(it.open[0])).font(.system(.subheadline, weight: .medium)).lineLimit(2)
          .privacySensitive()
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    } else {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 6) {
          ForEach(it.open.prefix(3)) { item in
            HStack(spacing: 10) {
              Button(intent: CompleteTaskIntent(item)) {
                Circle().strokeBorder(Hue.faint, lineWidth: 1.7).frame(width: 21, height: 21)
                  .padding(4).contentShape(.rect)
              }
              .buttonStyle(.plain)
              .accessibilityLabel("Complete: \(Self.name(item))")
              VStack(alignment: .leading, spacing: 0) {
                Text(Self.name(item)).font(.subheadline).lineLimit(1).privacySensitive()
                if let due = Self.due(item, it.today) {
                  Text(due).font(.caption2)
                    .foregroundStyle(item.isLate(it.today) ? Hue.peach : Hue.faint)
                }
              }
            }
          }
          Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        Orbits(count: it.left, late: it.open.count { $0.isLate(it.today) })
          .frame(width: 104, height: 104).widgetAccentable()
      }
    }
  }
  static func name(_ item: Glance.Item) -> String { item.name.isEmpty ? "A task" : item.name }
  static func due(_ item: Glance.Item, _ today: Day) -> String? {
    if item.isLate(today) { return "Overdue" }
    return item.time.map { Words.time(TimeOfDay(minutes: $0)) }
  }
}
/// The day's planets round their sun.
private struct Orbits: View {
  let count: Int
  let late: Int
  var body: some View {
    Canvas { @Sendable [count, late] at, size in
      at.translateBy(x: size.width / 2, y: size.height / 2)
      at.rotate(by: .degrees(-20))
      let sun = CGRect(x: -9, y: -9, width: 18, height: 18)
      at.fill(Path(ellipseIn: sun.insetBy(dx: -7, dy: -7)), with: .color(Hue.gold.opacity(0.22)))
      at.fill(Path(ellipseIn: sun), with: .color(Hue.goldBright))
      for n in 0..<min(count, 6) {
        let r = size.width * (0.2 + 0.055 * Double(n))
        at.stroke(
          Path(ellipseIn: CGRect(x: -r, y: -r * 0.45, width: 2 * r, height: 0.9 * r)),
          with: .color(.white.opacity(0.2)), lineWidth: 1)
        let turn = Double(n) * 2.1 + 0.6
        let side = 6.0 + Double(n % 3) * 1.6
        at.fill(
          Path(
            ellipseIn: CGRect(
              x: cos(turn) * r - side / 2, y: sin(turn) * r * 0.45 - side / 2, width: side,
              height: side)), with: .color(n < late ? Hue.peach : Hue.planet(n + 1)))
      }
    }
    .accessibilityHidden(true)
  }
}

// MARK: The timer

struct TimerWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "timer", provider: Teller()) { it in
      OnSky(it: it) { TimerView(it: it, glance: $0) }.widgetURL(Doorway.focus)
    }
    .configurationDisplayName("Timer")
    .description("The timer, and the key to start or pause it.")
    .supportedFamilies([.systemSmall])
  }
}
private struct TimerView: View {
  let it: Seen
  let glance: Glance
  var body: some View {
    let timer = it.timer
    VStack(spacing: 6) {
      EclipseMark(state: timer).frame(maxHeight: .infinity).widgetAccentable()
      HStack {
        VStack(alignment: .leading, spacing: 0) {
          Clock(state: timer, idle: glance.timer.total)
            .font(.system(.headline)).monospacedDigit()
          Text(timer?.phaseName ?? "Focus").font(.caption2).foregroundStyle(Hue.faint)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        TimerKey(state: timer, size: 36)
      }
    }
  }
}

/// What is left: counted down by the system while it runs, and standing while it does not.
struct Clock: View {
  let state: FocusActivityAttributes.ContentState?
  var idle = 1_500_000
  var body: some View {
    if let state, state.isRunning, let ends = state.ends, let starts = state.starts, ends > .now {
      Text(timerInterval: starts...ends, countsDown: true)
    } else {
      Text(Say.clock(Double(state?.remaining ?? state?.total ?? idle) / 1000))
    }
  }
}
/// Start, pause or go on.
struct TimerKey: View {
  let state: FocusActivityAttributes.ContentState?
  let size: CGFloat
  var body: some View {
    Group {
      if state?.isRunning == true {
        Button(intent: PauseFocusIntent()) { face(.pause) }.accessibilityLabel("Pause")
      } else if state?.isPaused == true {
        Button(intent: ResumeFocusIntent()) { face(.play) }.accessibilityLabel("Resume")
      } else {
        Button(intent: StartFocusIntent()) { face(.play) }.accessibilityLabel("Start")
      }
    }
    .buttonStyle(.plain)
  }
  private func face(_ sign: Sign) -> some View {
    Glyph(sign, size * 0.45).foregroundStyle(Hue.ink).frame(width: size, height: size)
      .background(Hue.key, in: .circle)
      .widgetAccentable()
  }
}

// MARK: The next date

struct DateWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "date", provider: Teller()) { it in
      OnSky(it: it) { NextDate(it: it, glance: $0) }.widgetURL(Doorway.goals)
    }
    .configurationDisplayName("Next date")
    .description("How long it is until the next date you count down to.")
    .supportedFamilies([.systemSmall])
  }
}
private struct NextDate: View {
  let it: Seen
  let glance: Glance
  var body: some View {
    let next = glance.dates.first {
      $0.at.date > it.date || ($0.isWholeDay && Day.of($0.at, in: glance.zone) == it.today)
    }
    if let next {
      let days = Day.of(next.at, in: glance.zone).number - it.today.number
      VStack(alignment: .leading, spacing: 0) {
        Text(next.emoji).font(.title2)
        Spacer(minLength: 0)
        Text(days == 0 ? "Today" : days.formatted())
          .font(.system(size: days == 0 ? 32 : 44, weight: .semibold)).monospacedDigit()
          .minimumScaleFactor(0.5).lineLimit(1).widgetAccentable()
        if days > 0 {
          Text(days == 1 ? "day" : "days").font(.footnote).foregroundStyle(Hue.faint)
        }
        Text(next.name.isEmpty ? "A date" : next.name)
          .font(.system(.subheadline, weight: .medium)).lineLimit(1).padding(.top, 2)
          .privacySensitive()
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)
    } else {
      Text("Nothing to count down to").font(.subheadline).foregroundStyle(Hue.faint)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
    }
  }
}

// MARK: The month

struct MonthWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "month", provider: Teller()) { it in
      OnSky(it: it) { Chain(it: it, glance: $0) }.widgetURL(Doorway.routines)
    }
    .configurationDisplayName("Month")
    .description("The month’s routines as a chain of days.")
    .supportedFamilies([.systemLarge])
  }
}
private struct Chain: View {
  let it: Seen
  let glance: Glance
  var body: some View {
    let days = glance.month.count
    let blank = (glance.firstWeekday - glance.weekStart + 7) % 7
    let today = it.today.dayOfMonth - 1
    VStack(alignment: .leading, spacing: 10) {
      Text(Words.month(of: glance.today)).font(.headline)
      Grid(horizontalSpacing: 0, verticalSpacing: 6) {
        GridRow {
          ForEach(0..<7, id: \.self) { at in
            Text(Words.initials(glance.weekStart)[at]).font(.caption2).foregroundStyle(Hue.hint)
              .frame(maxWidth: .infinity)
          }
        }
        ForEach(0..<((blank + days + 6) / 7), id: \.self) { week in
          GridRow {
            ForEach(0..<7, id: \.self) { at in
              let day = week * 7 + at - blank
              if (0..<days).contains(day) {
                cell(day, isToday: day == today)
              } else {
                Color.clear.frame(maxWidth: .infinity, maxHeight: 34)
              }
            }
          }
        }
      }
      .frame(maxHeight: .infinity)
      Text("\(glance.wholeDays) whole days, \(glance.streak) in a row").font(.footnote)
        .foregroundStyle(Hue.faint)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      "\(Words.month(of: glance.today)). \(glance.wholeDays) whole days, \(glance.streak) in a row")
  }
  private func cell(_ day: Int, isToday: Bool) -> some View {
    let share = glance.month[day]
    let isWhole = (share ?? 0) >= 1
    let goesOn = isWhole && day + 1 < glance.month.count && (glance.month[day + 1] ?? 0) >= 1
    return ZStack {
      Circle().stroke(.white.opacity(0.13), lineWidth: 3)
      if let share, share > 0 {
        Circle().trim(from: 0, to: share >= 1 ? 1 : min(share, 0.95))
          .stroke(
            isToday ? Hue.gold : Hue.day(share), style: .init(lineWidth: 3, lineCap: .round)
          )
          .rotationEffect(.degrees(-90))
      }
      Text("\(day + 1)").font(.system(size: 11, weight: isToday ? .bold : .medium))
        .monospacedDigit().foregroundStyle(isToday ? Hue.goldBright : Hue.text)
    }
    .frame(width: 30, height: 30)
    .frame(maxWidth: .infinity)
    .background(alignment: .trailing) {
      if goesOn {
        Hue.mint.opacity(0.7).frame(width: 12, height: 3).offset(x: 6)
      }
    }
    .widgetAccentable(isWhole)
  }
}

// MARK: On the Lock Screen

struct RoundWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "round", provider: Teller()) { it in
      Group {
        if let timer = it.timer, timer.isRunning, let starts = timer.starts, let ends = timer.ends {
          ProgressView(timerInterval: starts...ends, countsDown: true) {
          } currentValueLabel: {
            Clock(state: timer).font(.system(size: 12, weight: .semibold))
              .multilineTextAlignment(.center)
          }
          .progressViewStyle(.circular)
          .widgetURL(Doorway.focus)
        } else {
          ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: -2) {
              Text(it.left, format: .number).font(.system(size: 24, weight: .semibold))
                .minimumScaleFactor(0.5)
              Text("left").font(.system(size: 11))
            }
          }
          .widgetURL(Doorway.tasks)
          .accessibilityElement(children: .ignore)
          .accessibilityLabel("\(it.left) left today")
        }
      }
      .containerBackground(.clear, for: .widget)
    }
    .configurationDisplayName("Round")
    .description("The timer while it runs, and else how many tasks are left.")
    .supportedFamilies([.accessoryCircular])
  }
}
struct WideWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "wide", provider: Teller()) { it in
      VStack(alignment: .leading, spacing: 0) {
        if it.glance == nil {
          Text("Open Stellar once.")
        } else if let next = it.open.first {
          Text("\(it.left) left today").font(.headline).widgetAccentable()
          Text(TodayView.name(next)).lineLimit(1).privacySensitive()
          if let due = TodayView.due(next, it.today) { Text(due).foregroundStyle(.secondary) }
        } else {
          Text("Clear skies").font(.headline).widgetAccentable()
          Text("Nothing left in orbit today.").foregroundStyle(.secondary)
        }
      }
      .font(.subheadline)
      .frame(maxWidth: .infinity, alignment: .leading)
      .widgetURL(Doorway.tasks)
      .containerBackground(.clear, for: .widget)
    }
    .configurationDisplayName("Wide")
    .description("How many tasks are left today, and the next one.")
    .supportedFamilies([.accessoryRectangular])
  }
}

// MARK: In Control Center, and on the Action button

struct NewTaskControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "new-task.control") {
      ControlWidgetButton(action: NewTaskIntent()) { Label("New task", systemImage: "plus") }
    }
    .displayName("New task")
    .description("Opens the bar for writing.")
  }
}
struct StartFocusControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "start-focus.control") {
      ControlWidgetButton(action: StartFocusIntent()) {
        Label("Start focus", systemImage: "timer")
      }
    }
    .displayName("Start focus")
    .description("Starts the timer, or goes on with one that is paused.")
  }
}
