import Core
import Standards
import SwiftUI

extension Phase {
  /// Gold, and for the breaks lilac and blue.
  var colour: Color {
    switch self {
    case .focus: Color(hex: 0xFFCF80)
    case .shortBreak: Hue.lilac
    case .longBreak: Hue.azure
    }
  }
}

/// Focus: the timer before its eclipse, the two block lists, and what was done.
struct FocusScreen: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size
  @State private var days = 7
  @State private var shown = 4
  /// Goes up with each touch of the page: the 5 seconds begin again.
  @State private var touches = 0
  /// The middle of the clock on the screen.
  @State private var clockAt = CGFloat(346)

  var body: some View {
    let timer = desk.contents.timer
    ZStack {
      Page("Focus") {
        CycleStrip()
        lengths.padding(.top, 12)
        ClockFace()
          .onGeometryChange(for: CGRect.self) {
            $0.frame(in: .global)
          } action: { frame in
            guard desk.sky.scroll < 1 else { return }
            clockAt = frame.midY.rounded()
            desk.sky.clockAt = CGPoint(x: frame.midX.rounded(), y: clockAt)
          }
        TimerKeys()
        BlockCard(list: .focus).padding(.top, 20).arrives(3, in: desk.sky)
        BlockCard(list: .nuclear).padding(.top, 12).arrives(4, in: desk.sky)
        keys.padding(.top, 12).arrives(5, in: desk.sky)
        if desk.ringer.stand == .off {
          Key(
            "Notify me when a phase ends", sign: .bell, waits: desk.presses.shows("ring")
          ) {
            desk.presses.press("ring") { await desk.ringer.letItRing() }
          }
          .padding(.top, 12)
        }
        numbers.padding(.top, 14).arrives(6, in: desk.sky)
      }
      .opacity(desk.isAlone ? 0 : 1)
      .allowsHitTesting(!desk.isAlone)
      .accessibilityHidden(desk.isAlone)
      .simultaneousGesture(TapGesture().onEnded { touches += 1 })
      .onScrollPhaseChange { _, phase in if phase != .idle { touches += 1 } }
      if desk.isAlone { alone.transition(.opacity) }
    }
    .task(
      id: Waits(
        touches: touches, timer: timer, sheet: desk.sheet, asks: desk.question != nil,
        writes: desk.composing != nil)
    ) {
      guard timer.status == .running, desk.contents.preferences.skyAside, !desk.isAlone,
        desk.sheet == nil, desk.question == nil, desk.composing == nil, !Standards.still,
        !UIAccessibility.isVoiceOverRunning
      else { return }
      try? await Task.sleep(for: .seconds(5))
      if !Task.isCancelled { goesAlone() }
    }
    .onDisappear {
      desk.isAlone = false
      desk.sky.isCalm = false
      UIApplication.shared.isIdleTimerDisabled = false
    }
  }
  private struct Waits: Equatable {
    let touches: Int
    let timer: FocusTimer
    let sheet: Sheet?
    let asks: Bool
    let writes: Bool
  }

  private func goesAlone() {
    if desk.sky.scroll > 0 { desk.bar.toTop() }
    withAnimation(Moves.by(.easeInOut(duration: 0.7))) { desk.isAlone = true }
    desk.sky.isCalm = true
    // (whoever put it beside the work wants to see it)
    UIApplication.shared.isIdleTimerDisabled = true
  }
  private func comesBack() {
    Haptics.shared.play(.tap)
    withAnimation(Moves.by(.settle)) { desk.isAlone = false }
    desk.sky.isCalm = false
    UIApplication.shared.isIdleTimerDisabled = false
    touches += 1
  }
  /// Nothing but the timer. Its own keys do not bring the page back, anything else does.
  private var alone: some View {
    GeometryReader { room in
      let top = room.frame(in: .global).minY
      Color.clear.contentShape(.rect)
        .onTapGesture { comesBack() }
        .gesture(DragGesture(minimumDistance: 12).onEnded { _ in comesBack() })
        .accessibilityElement().accessibilityLabel("Back to the page")
        .accessibilityAddTraits(.isButton).accessibilityAction { comesBack() }
      VStack(spacing: 0) {
        ClockFace()
        TimerKeys()
      }
      .frame(maxWidth: .infinity)
      .padding(.top, max(0, clockAt - top - ClockFace.high / 2))
    }
    .foregroundStyle(Hue.text)
  }

  private var lengths: some View {
    let it = desk.contents.focus
    return Flow(gap: 14) {
      length(.focus, it.focus)
      length(.shortBreak, it.shortBreak)
      length(.longBreak, it.longBreak)
    }
    .font(.small).foregroundStyle(Hue.label)
    .skyShade()
    .padding(.horizontal, 6)
  }
  private func length(_ phase: Phase, _ minutes: Int) -> some View {
    HStack(spacing: 6) {
      Circle().fill(phase.colour).frame(width: 8, height: 8)
      Text("\(Words.phase(phase)) \(minutes)").monospacedDigit()
    }
    .accessibilityElement()
    .accessibilityLabel("\(Words.phase(phase)), \(minutes) minutes")
  }

  private var keys: some View {
    let layout =
      size.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
    return layout {
      glassKey("Timer settings", .sliders) { desk.sheet = .timerSettings }
      glassKey("Fullscreen", .full) { goesAlone() }
    }
  }
  private func glassKey(_ name: String, _ sign: Sign, _ act: @escaping @MainActor () -> Void)
    -> some View
  {
    Button(action: act) {
      HStack(spacing: 7) {
        Glyph(sign, 17)
        Text(name).font(.system(.subheadline, weight: .medium)).lineLimit(1)
          .minimumScaleFactor(0.8)
      }
      .frame(maxWidth: .infinity, minHeight: 46)
      .glassy(in: .capsule)
    }
    .buttonStyle(Gives())
  }

  // MARK: What was done

  private var numbers: some View {
    let today = desk.today
    let stats = desk.contents.stats(today, days: days)
    let sessions = desk.contents.sessionsInOrder
    return Card(inset: 16) {
      if desk.planner.isWhole {
        HStack(spacing: 8) {
          tile("Today", Words.duration(minutes: Double(stats.today)))
          tile("Streak", stats.streak == 1 ? "1 day" : "\(stats.streak) days")
          tile("All time", Words.duration(minutes: Double(stats.total)))
        }
        .padding(.bottom, 14)
        Segments(
          "Chart range", [(7, "7 days"), (30, "30 days")],
          chosen: $days.animation(Moves.by(.settle)), inCard: true)
        Columns(
          values: stats.days.map { Double($0.minutes) },
          names: days == 7
            ? stats.days.map { String(Words.weekday($0.day.weekday).prefix(1)) } : [],
          gap: days == 7 ? 10 : 3
        )
        .padding(.top, 14)
        .accessibilityElement()
        .accessibilityLabel("Minutes of focus, the last \(days) days")
        .accessibilityValue("\(stats.days.reduce(0) { $0 + $1.minutes }) minutes")
        Text("Recent sessions").font(.group).foregroundStyle(Hue.label)
          .padding(.top, 16).padding(.bottom, 2)
          .accessibilityAddTraits(.isHeader)
        if sessions.isEmpty {
          Text("No sessions yet. Your first focus phase will appear here.")
            .font(.small).foregroundStyle(Hue.faint).padding(.vertical, 4)
        }
        ForEach(sessions.prefix(shown)) { SessionRow(session: $0, today: today) }
        if sessions.count > shown {
          Button("Show more") { withAnimation(Moves.by(.settle)) { shown += 12 } }
            .font(.system(.body, weight: .semibold)).foregroundStyle(Hue.gold)
            .frame(minHeight: 44)
        }
      } else {
        HStack(spacing: 8) { ForEach(0..<3, id: \.self) { _ in Dust(nil, 62) } }
        DustRows(3)
      }
    }
  }
  private func tile(_ name: String, _ value: String) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(name).font(.small).foregroundStyle(Hue.faint)
      Text(value).font(.system(.headline)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
        .contentTransition(.numericText())
    }
    .padding(.horizontal, 12).padding(.vertical, 10)
    .frame(maxWidth: .infinity, minHeight: 62, alignment: .leading)
    .background(Hue.well, in: .rect(cornerRadius: Round.well))
    .accessibilityElement(children: .combine)
  }
}

private struct SessionRow: View {
  let session: FocusSession
  let today: Day
  @Environment(Desk.self) private var desk
  var body: some View {
    let at = session.startedAt.wall(in: desk.contents.preferences.zone)
    let when = Words.relative(at.day, today: today)
    let time = Words.time(TimeOfDay(minutes: at.minutes))
    let length = Words.duration(minutes: Double(session.actual) / 60)
    HStack(spacing: 12) {
      Circle().fill(session.isComplete ? session.phase.colour : Hue.hint)
        .frame(width: 9, height: 9)
      VStack(alignment: .leading, spacing: 1) {
        Text(Words.phase(session.phase))
        Text("\(when), \(time) · \(length)").font(.small).foregroundStyle(Hue.faint)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      Text(session.isComplete ? "Completed" : "Ended early").font(.small)
        .foregroundStyle(session.isComplete ? Hue.mint : Hue.faint)
    }
    .padding(.vertical, 9)
    .accessibilityElement(children: .combine)
  }
}

// MARK: The timer

/// As wide as its share of the line.
nonisolated private struct Share: LayoutValueKey { static let defaultValue: CGFloat = 1 }
nonisolated private struct Shares: Layout {
  let gap: CGFloat
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    CGSize(width: proposal.width ?? 300, height: 6)
  }
  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    let all = subviews.reduce(0) { $0 + $1[Share.self] }
    let room = bounds.width - gap * CGFloat(subviews.count - 1)
    var x = bounds.minX
    for view in subviews {
      let wide = max(2, room * view[Share.self] / max(all, 1))
      view.place(at: CGPoint(x: x, y: bounds.minY), proposal: .init(width: wide, height: 6))
      x += wide + gap
    }
  }
}

/// The phases of a cycle: those that are over, the one that runs, and those to come.
private struct CycleStrip: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    let timer = desk.contents.timer
    let settings = desk.contents.focus
    let here = (timer.round - 1) * 2 + (timer.phase == .focus ? 0 : 1)
    TimelineView(.periodic(from: .now, by: timer.status == .running ? 1 : 3600)) { _ in
      let gone =
        timer.status == .idle || timer.status == .awaiting
        ? 0 : 1 - timer.shareLeft(at: desk.now, settings)
      Shares(gap: 4) {
        ForEach(0..<max(1, settings.rounds) * 2, id: \.self) { at in
          let phase: Phase =
            at % 2 == 0 ? .focus : at == settings.rounds * 2 - 1 ? .longBreak : .shortBreak
          let part = at == here ? gone : timer.status != .idle && at < here ? 1 : 0
          Capsule().fill(phase.colour.opacity(at == here ? 0.35 : 0.2))
            .overlay {
              Capsule().fill(phase.colour).scaleEffect(x: part, anchor: .leading)
            }
            .clipShape(.capsule)
            .frame(height: 6)
            .layoutValue(
              key: Share.self, value: phase == .focus ? 3 : phase == .longBreak ? 2 : 1)
        }
      }
    }
    .accessibilityElement()
    .accessibilityLabel("Pomodoro cycle")
    .accessibilityValue("Round \(timer.round) of \(settings.rounds), \(Words.phase(timer.phase))")
  }
}

/// The phase, the clock and a line under it. The eclipse behind it is the sky's.
struct ClockFace: View {
  static let high: CGFloat = 300
  @Environment(Desk.self) private var desk

  var body: some View {
    let timer = desk.contents.timer
    let settings = desk.contents.focus
    let runs = timer.status == .running
    // It ticks at the seconds of the phase, and not at all while nothing runs.
    let from = (runs ? timer.endsAt?.date : nil) ?? .now
    TimelineView(.periodic(from: from.addingTimeInterval(-86_400), by: runs ? 1 : 3600)) { _ in
      let left = timer.left(at: desk.now, settings)
      let seconds = (left + 999) / 1000
      VStack(spacing: 2) {
        Text(Words.phase(timer.phase)).font(.system(.subheadline, weight: .semibold))
          .foregroundStyle(timer.phase.colour)
        Text(Words.clock(left))
          .font(.system(size: left >= 3_600_000 ? 56 : 76, weight: .ultraLight))
          .monospacedDigit().tracking(-2.5)
          .contentTransition(.numericText(countsDown: true))
          .animation(Moves.by(.easeOut(duration: 0.26)), value: seconds)
          .lineLimit(1).minimumScaleFactor(0.5)
          .accessibilityIdentifier("clock")
        Text(line(timer, settings)).font(.subheadline).foregroundStyle(Hue.label)
      }
      .onChange(of: seconds) { _, now in
        guard runs, (1...3).contains(now) else { return }
        Haptics.shared.play(.tick)
        Sounds.shared.play(.tick)
      }
    }
    .frame(width: 250, height: Self.high)
    .frame(maxWidth: .infinity)
    .accessibilityElement(children: .combine)
  }
  private func line(_ timer: FocusTimer, _ settings: FocusSettings) -> String {
    switch timer.status {
    case .idle, .awaiting: "Ready when you are"
    case .paused: "Paused"
    case .running: "Round \(timer.round) of \(settings.rounds)"
    }
  }
}

/// End, go on or pause, and the next phase.
struct TimerKeys: View {
  @Environment(Desk.self) private var desk
  @State private var at = Whereabout()

  var body: some View {
    let timer = desk.contents.timer
    let offers = timer.offers
    let main = offers.first ?? .start
    HStack(spacing: 30) {
      side(.stop, "End session", .end, offers)
      Button {
        desk.press(main, from: at.middle)
      } label: {
        Glyph(main == .pause ? .pause : .play, 34)
          .foregroundStyle(Hue.ink)
          .frame(width: 84, height: 84)
          .background(Hue.key, in: .circle)
          .shadow(color: Hue.gold.opacity(0.45), radius: 18)
      }
      .buttonStyle(Gives())
      .standing(at)
      .accessibilityLabel(
        main == .pause
          ? "Pause" : main == .resume ? "Resume" : "Start \(Words.phase(timer.phase).lowercased())"
      )
      .accessibilityIdentifier("timer-main")
      side(.skip, "Skip phase", .skip, offers)
    }
    .frame(maxWidth: .infinity)
  }
  private func side(
    _ sign: Sign, _ name: String, _ action: FocusTimer.Action, _ offers: [FocusTimer.Action]
  ) -> some View {
    let on = offers.contains(action)
    return RoundKey(sign, name, size: 58) { desk.press(action) }
      .disabled(!on).opacity(on ? 1 : 0.4)
      .accessibilityIdentifier("timer-\(action.rawValue)")
  }
}

// MARK: The block lists

extension BlockList {
  var name: String { self == .focus ? "Focus block list" : "Nuclear block list" }
  var about: String {
    self == .focus
      ? "Blocked in every browser with Stellar Focus while you focus, and while you pause."
      : "Blocked in every browser with Stellar Focus, all the time."
  }
  var hint: String { self == .focus ? "youtube.com, x.com" : "tiktok.com, reddit.com" }
}

/// A block list: whether it is on, what it does now, and as many of its sites as one line holds.
private struct BlockCard: View {
  let list: BlockList
  @Environment(Desk.self) private var desk

  var body: some View {
    let sites = desk.contents.newestSites(list)
    let isOn = desk.contents.isOn(list)
    let (words, colour) = state(isOn)
    Card(colour.map { $0.opacity(0.2) } ?? Hue.glass, inset: 16) {
      HStack(spacing: 12) {
        Glyph(list == .focus ? .focus : .nuclear, 23, weight: 2)
          .foregroundStyle(colour ?? Hue.faint)
          .frame(width: 42, height: 42)
          .background((colour ?? .white).opacity(0.14), in: .circle)
        Text(list.name).font(.system(.headline)).frame(maxWidth: .infinity, alignment: .leading)
        Toggle(
          list.name,
          isOn: Binding(
            get: { isOn },
            set: { on in
              desk.change { (it: inout FocusSettings) in
                if list == .focus { it.focusListOn = on } else { it.nuclearListOn = on }
              }
            })
        )
        .labelsHidden().tint(Hue.gold)
      }
      if sites.isEmpty {
        Text(
          list == .nuclear
            ? "Sites you put here are blocked all the time, timer or not."
            : "Sites you put here are blocked while you focus."
        )
        .font(.subheadline).foregroundStyle(Hue.faint).padding(.top, 10)
      } else {
        Button {
          desk.sheet = .sites(list)
        } label: {
          SiteLine(sites: sites.map(\.site)).frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(Gives())
        .padding(.top, 12)
        .accessibilityLabel("\(sites.count) sites. Edit")
      }
      HStack {
        Text(sites.isEmpty ? "No sites yet" : words).font(.small).foregroundStyle(Hue.faint)
        Spacer()
        Button(sites.isEmpty ? "Add sites" : "Edit sites") { desk.sheet = .sites(list) }
          .font(.system(.body, weight: .medium)).foregroundStyle(Hue.gold)
          .frame(minHeight: 44)
      }
      .padding(.top, 6)
    }
    .animation(Moves.by(.settle), value: isOn)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(list.name)
  }

  private func state(_ isOn: Bool) -> (String, Color?) {
    let timer = desk.contents.timer
    if list == .nuclear {
      return isOn ? ("Blocked all the time.", Hue.ember) : ("Off. These sites are open.", nil)
    }
    if !isOn { return ("Off. These sites stay open.", nil) }
    if timer.status != .idle, timer.phase.isBreak { return ("Open during your break.", Hue.lilac) }
    return (timer.blocks ? "Blocking now, paused or not." : "Blocked while you focus.", Hue.gold)
  }
}

/// As many as one line holds, and how many more there are.
private struct SiteLine: View {
  let sites: [String]
  var body: some View {
    let most = min(sites.count, 5)
    ViewThatFits(in: .horizontal) {
      ForEach((1...most).reversed(), id: \.self) { line($0, whole: true) }
      line(1, whole: false)
    }
  }
  private func line(_ count: Int, whole: Bool) -> some View {
    HStack(spacing: 8) {
      ForEach(sites.prefix(count), id: \.self) {
        chip($0).fixedSize(horizontal: whole, vertical: true)
      }
      if sites.count > count { chip("+\(sites.count - count)").fixedSize() }
    }
  }
  private func chip(_ text: String) -> some View {
    Text(text).font(.system(.subheadline, weight: .medium)).lineLimit(1)
      .padding(.horizontal, 13).frame(minHeight: 34)
      .background(Hue.fill, in: .capsule)
  }
}

/// The sites of a list, by the alphabet, and a field for more.
struct SitesSheet: View {
  let list: BlockList
  @Environment(Desk.self) private var desk
  @State private var typed = ""
  @State private var said: String?
  @State private var isWrong = false
  @State private var new: Set<String> = []
  @State private var at = Whereabout()
  @FocusState private var writes: Bool

  var body: some View {
    let sites = desk.contents.sites(list)
    SheetBody(list.name) {
      Text(list.about).font(.subheadline).foregroundStyle(Hue.faint)
      HStack(spacing: 8) {
        TextField(
          "Sites to block", text: $typed, prompt: Text(list.hint).foregroundStyle(Hue.hint)
        )
        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
        .tint(Hue.gold).focused($writes).submitLabel(.done).onSubmit { add() }
        .accessibilityIdentifier("sites")
        Key("Add", .small) { add() }.standing(at)
      }
      .padding(.leading, 16).padding(.trailing, 6).frame(minHeight: 50)
      .background(Hue.well, in: .rect(cornerRadius: Round.field))
      .overlay {
        RoundedRectangle(cornerRadius: Round.field)
          .strokeBorder(isWrong ? Hue.danger : writes ? Hue.gold : .white.opacity(0.13))
      }
      if let said {
        Text(said).font(.small).foregroundStyle(isWrong ? Hue.danger : Hue.faint)
          .accessibilityIdentifier("wrong")
      }
      if sites.isEmpty {
        Text("No sites yet. A domain covers all of its subdomains.")
          .font(.small).foregroundStyle(Hue.faint).padding(4)
      } else {
        Flow { ForEach(sites) { chip($0) } }
      }
    }
  }
  private func chip(_ site: BlockedSite) -> some View {
    HStack(spacing: 0) {
      Text(site.site).font(.system(.subheadline, weight: .medium)).lineLimit(1)
      Button {
        Haptics.shared.play(.tap)
        withAnimation(Moves.by(.slide)) { _ = desk.planner.removeSite(site.id) }
      } label: {
        Glyph(.close, 13, weight: 2.2).frame(width: 40, height: 40).contentShape(.rect)
      }
      .buttonStyle(Gives())
      .accessibilityLabel("Remove \(site.site)")
    }
    .padding(.leading, 13)
    .background(
      new.contains(site.site) ? (list == .focus ? Hue.gold : Hue.ember).opacity(0.4) : Hue.fill,
      in: .capsule
    )
    .transition(.scale(scale: 0.9).combined(with: .opacity))
  }
  private func add() {
    desk.touched = at.middle
    var out = Sites.Added()
    withAnimation(Moves.by(.slide)) { out = desk.planner.addSites(typed, to: list) }
    said = out.words
    isWrong = !out.wrong.isEmpty || (out.new.isEmpty && out.there.isEmpty)
    // (what is no website stays in the field)
    typed = out.wrong.joined(separator: ", ")
    writes = true
    if isWrong { Haptics.shared.play(.error) }
    if let said { AccessibilityNotification.Announcement(said).post() }
    guard !out.new.isEmpty else { return }
    new = Set(out.new)
    Task {
      try? await Task.sleep(for: .milliseconds(1100))
      withAnimation(.easeOut(duration: 0.6)) { new = [] }
    }
  }
}

/// The lengths of the phases, and what begins by itself. Saved 0.3 s after the last step.
struct TimerSettings: View {
  @Environment(Desk.self) private var desk
  @State private var typed: FocusSettings?

  var body: some View {
    let it = typed ?? desk.contents.focus
    SheetBody("Timer settings") {
      Text("Changes apply from the next phase. Every device follows the same timer.")
        .font(.small).foregroundStyle(Hue.faint)
      well {
        minutes("Focus", it.focus, by: 5) { $0.focus = $1 }
        minutes("Short break", it.shortBreak, by: 1) { $0.shortBreak = $1 }
        minutes("Long break", it.longBreak, by: 5) { $0.longBreak = $1 }
        Row("Rounds before a long break") {
          NumberSteps("Rounds before a long break", Double(it.rounds), in: 1...12) { by in
            change { $0.rounds = min(12, max(1, $0.rounds + Int(by))) }
          }
        }
      }
      well {
        RowSwitch(
          "Start breaks automatically",
          "Otherwise the timer waits for you after each focus phase.", isOn: it.startsBreaks
        ) { on in change { $0.startsBreaks = on } }
        RowSwitch(
          "Start focus automatically", "Begins the next focus phase as soon as a break ends.",
          isOn: it.startsFocus
        ) { on in change { $0.startsFocus = on } }
      }
    }
    .task(id: typed) {
      try? await Task.sleep(for: .milliseconds(300))
      if !Task.isCancelled { save() }
    }
    .onDisappear { save() }
  }
  private func well<Rows: View>(@ViewBuilder _ rows: () -> Rows) -> some View {
    VStack(spacing: 0) { rows() }.background(Hue.well, in: .rect(cornerRadius: Round.well))
  }
  /// Fives go from one full five to the next.
  private func minutes(
    _ name: String, _ now: Int, by size: Int,
    _ set: @escaping @MainActor (inout FocusSettings, Int) -> Void
  ) -> some View {
    Row(name, "Minutes") {
      NumberSteps(name, Double(now), in: 1...600) { way in
        let new = way > 0 ? (now / size + 1) * size : ((now - 1) / size) * size
        change { set(&$0, min(600, max(1, new))) }
      }
    }
  }
  private func change(_ with: (inout FocusSettings) -> Void) {
    var new = typed ?? desk.contents.focus
    with(&new)
    typed = new
  }
  private func save() {
    guard let typed else { return }
    // (the two block lists have their switches elsewhere)
    desk.change { (it: inout FocusSettings) in
      let (focus, nuclear) = (it.focusListOn, it.nuclearListOn)
      it = typed
      it.focusListOn = focus
      it.nuclearListOn = nuclear
    }
  }
}
