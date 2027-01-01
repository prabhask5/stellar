import Core
import SwiftUI

/// The galaxy itself: in the hand, near or far, with what is next of today under it.
struct UniverseScreen: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size
  @State private var open = OpenRow()

  var body: some View {
    TimelineView(.everyMinute) { _ in
      let today = desk.today
      Page(
        Words.greeting(desk.minutes / 60), over: Words.long(today),
        accessory: { RoundKey(.gear, "Settings") { desk.go(.settings(.list)) } }
      ) {
        InTheHand(sky: desk.sky).frame(height: size.isAccessibilitySize ? 150 : 262)
        reach.padding(.bottom, 12).arrives(1, in: desk.sky)
        Card(corner: Round.great) { card(today) }
          .arrives(2, in: desk.sky)
      }
    }
    .environment(open)
    .onScrollPhaseChange { _, phase in if phase == .interacting { open.id = nil } }
  }

  private var reach: some View {
    @Bindable var sky = desk.sky
    return Segments(
      "How far to look",
      [(.galaxy, "Galaxy"), (.neighbours, "Neighbours"), (.everything, "Everything")],
      chosen: $sky.reach)
  }

  @ViewBuilder private func card(_ today: Day) -> some View {
    HStack {
      Text("Today").font(.cardTitle).accessibilityAddTraits(.isHeader)
      Spacer()
      Key("See all", .words) { desk.go(.tasks) }.padding(.trailing, -18)
    }
    .padding(.horizontal, 16).padding(.top, 8)
    if desk.planner.isWhole {
      TodayTiles(numbers: desk.contents.numbers(today)).padding(.horizontal, 16)
      let next = Lingers.shared.seen(desk.contents).next(3, today)
      if next.isEmpty {
        EmptyCard("Clear skies", "Nothing left in orbit today.")
      } else {
        VStack(spacing: 0) {
          ForEach(next) { TaskRow(todo: $0, place: .home, isShort: true) }
        }
        .padding(.vertical, 6)
      }
    } else {
      HStack(spacing: 8) { ForEach(0..<3, id: \.self) { _ in Dust(nil, 84) } }
        .padding(.horizontal, 16)
      DustRows(3).padding(.vertical, 6)
    }
  }
}

/// Tasks, routines and focus of today.
private struct TodayTiles: View {
  let numbers: TodayNumbers
  @Environment(\.dynamicTypeSize) private var size
  var body: some View {
    let long = String(numbers.done).count + String(numbers.all).count
    let layout =
      size.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))
    layout {
      tile("Tasks", small: long > 3, spoken: "\(numbers.done) of \(numbers.all) done") {
        number(numbers.done)
        unit(long > 4 ? "/\(numbers.all)" : " / \(numbers.all)")
      } mark: {
        if long <= 4 { OrbitMark(total: numbers.all, done: numbers.done) }
      }
      let part = numbers.routines
      tile(
        "Routines", small: (part ?? 0) >= 1,
        spoken: part.map { "\(Core.Progress.percent($0)) percent" } ?? "None"
      ) {
        if let part {
          number(Core.Progress.percent(part))
          unit("%")
        } else {
          unit("None")
        }
      } mark: {
        if let part { ArcMark(part: part, colour: Hue.mint) }
      }
      let minutes = numbers.focusMinutes
      tile("Focus", small: minutes > 59, spoken: Words.duration(minutes: Double(minutes))) {
        if minutes > 59 {
          number(minutes / 60)
          unit("h ")
          number(minutes % 60)
          unit("m")
        } else {
          number(minutes)
          unit("m")
        }
      } mark: {
        if minutes <= 59 { ArcMark(part: Double(minutes) / 60, colour: Hue.lilac, moon: true) }
      }
    }
  }
  private func number(_ value: Int) -> some View {
    Text(value, format: .number).monospacedDigit()
      .contentTransition(.numericText(value: Double(value)))
  }
  private func unit(_ text: String) -> some View {
    Text(text).font(.system(.subheadline, weight: .medium)).foregroundStyle(Hue.faint)
  }
  private func tile<Number: View, Mark: View>(
    _ name: String, small: Bool, spoken: String, @ViewBuilder _ words: () -> Number,
    @ViewBuilder mark: () -> Mark
  ) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(name).font(.small).foregroundStyle(Hue.faint)
      HStack(spacing: 0) {
        HStack(alignment: .firstTextBaseline, spacing: 0) { words() }
          .font(.system(small ? .title3 : .title2, weight: .semibold))
          .lineLimit(1).minimumScaleFactor(0.6)
        Spacer(minLength: 2)
        mark()
      }
      .frame(minHeight: 34)
    }
    .padding(.horizontal, 12).padding(.vertical, 10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Hue.well, in: .rect(cornerRadius: Round.well))
    .overlay { RoundedRectangle(cornerRadius: Round.well).strokeBorder(.white.opacity(0.1)) }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(name)
    .accessibilityValue(spoken)
  }
}

/// The galaxy under a finger: it turns, two fingers bring it nearer, two taps put it back.
private struct InTheHand: View {
  let sky: Sky
  @State private var last = CGSize.zero
  var body: some View {
    Color.clear.contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 4)
          .onChanged { drag in
            sky.turn(
              by: CGSize(
                width: drag.translation.width - last.width,
                height: drag.translation.height - last.height))
            last = drag.translation
          }
          .onEnded {
            last = .zero
            sky.letGo(speed: $0.velocity)
          }
      )
      .simultaneousGesture(
        MagnifyGesture().onChanged { sky.zoom($0.magnification) }
          .onEnded { _ in sky.zoomEnded() }
      )
      .onTapGesture(count: 2) { sky.home() }
      .padding(.horizontal, -16)
      .accessibilityElement()
      .accessibilityLabel("The galaxy")
      .accessibilityAddTraits(.isImage)
  }
}
