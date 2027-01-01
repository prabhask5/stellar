import Standards
import SwiftUI

// What pages are made of. Colours are in Shared/Theme.swift, signs in Shared/Glyph.swift.

/// Whether anything may move: not with Reduce Motion, and not in a picture.
enum Moves {
  static var isStill: Bool { Standards.still || UIAccessibility.isReduceMotionEnabled }
  /// The movement, or a short fade where nothing may travel.
  static func by(_ animation: Animation) -> Animation? {
    Standards.still ? nil : isStill ? .easeOut(duration: 0.15) : animation
  }
}

// MARK: What is pressed

/// What is pressed gives way: to 0.955 and brighter.
struct Gives: ButtonStyle {
  @Environment(\.accessibilityReduceMotion) private var still
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .contentShape(.rect)
      .scaleEffect(configuration.isPressed && !still ? 0.955 : 1)
      .brightness(configuration.isPressed ? 0.08 : 0)
      .animation(.press, value: configuration.isPressed)
      .onChange(of: configuration.isPressed) { if $1 { Haptics.shared.play(.tap) } }
  }
}

/// A row that is pressed lights up.
struct Lights: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .contentShape(.rect)
      .background(.white.opacity(configuration.isPressed ? 0.07 : 0))
      .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
  }
}

/// A key in words. Waiting, it keeps its size and takes no second press.
struct Key: View {
  enum Kind {
    /// The one that is meant to be pressed: gold. One on a page.
    case main
    case plain
    /// As wide as its words, 38 high and 44 to touch.
    case small
    /// Cannot be undone.
    case red
    /// Words alone, in gold.
    case words
  }
  let title: String
  let kind: Kind
  let sign: Sign?
  let waits: Bool
  let action: @MainActor () -> Void
  @Environment(\.isEnabled) private var enabled

  init(
    _ title: String, _ kind: Kind = .plain, sign: Sign? = nil, waits: Bool = false,
    action: @escaping @MainActor () -> Void
  ) {
    self.title = title
    self.kind = kind
    self.sign = sign
    self.waits = waits
    self.action = action
  }

  var body: some View {
    Button {
      if !waits { action() }
    } label: {
      HStack(spacing: 7) {
        if let sign { Glyph(sign, 18) }
        Text(title).multilineTextAlignment(.center)
      }
      .font(kind == .small ? .system(.subheadline, weight: .semibold) : .key)
      .foregroundStyle(ink)
      .padding(.horizontal, kind == .small ? 14 : 18)
      .padding(.vertical, kind == .small ? 6 : 10)
      .frame(maxWidth: kind == .small || kind == .words ? nil : .infinity)
      .frame(minHeight: kind == .small ? 38 : 50)
      .waits(waits)
      .background {
        switch kind {
        case .main: Capsule().fill(Hue.key)
        case .red:
          Capsule().fill(
            LinearGradient(
              colors: [Color(hex: 0xE2596C), Color(hex: 0xBD3C50)], startPoint: .top,
              endPoint: .bottom))
        case .plain, .small:
          Capsule().fill(Hue.fill).overlay { Capsule().strokeBorder(.white.opacity(0.12)) }
        case .words: Color.clear
        }
      }
      .padding(.vertical, kind == .small ? 3 : 0)
    }
    .buttonStyle(Gives())
    .opacity(enabled ? 1 : 0.45)
    .accessibilityValue(waits ? "Waiting" : "")
  }

  private var ink: Color {
    switch kind {
    case .main: Hue.ink
    case .red: .white
    case .words: Hue.gold
    case .plain, .small: Hue.text
    }
  }
}

/// A round key of glass with a sign, 44 wide; 62 is the plus beside the bar.
struct RoundKey: View {
  let sign: Sign
  let name: String
  let size: CGFloat
  let gold: Bool
  let action: @MainActor () -> Void

  init(
    _ sign: Sign, _ name: String, size: CGFloat = 44, gold: Bool = false,
    action: @escaping @MainActor () -> Void
  ) {
    self.sign = sign
    self.name = name
    self.size = size
    self.gold = gold
    self.action = action
  }

  var body: some View {
    Button(action: action) {
      Glyph(sign, size > 50 ? 25 : 21, weight: 1.9)
        .foregroundStyle(gold ? Hue.ink : Hue.text)
        .frame(width: size, height: size)
        .glassy(gold ? Hue.gold : nil, in: .circle)
    }
    .buttonStyle(Gives())
    .accessibilityLabel(name)
    .accessibilityShowsLargeContentViewer { Text(name) }
  }
}

extension View {
  /// Liquid Glass that gives under the finger. Whoever wants less transparency or more contrast gets a solid plate.
  func glassy(_ tint: Color? = nil, in shape: some Shape = .capsule, gives: Bool = true)
    -> some View
  { modifier(Glassy(tint: tint, shape: AnyShape(shape), gives: gives)) }

  /// The plate of a card: glass the stars still show through.
  func plate(_ tint: Color = Hue.glass, corner: CGFloat = Round.card) -> some View {
    glassy(tint, in: .rect(cornerRadius: corner), gives: false)
  }

  /// It shakes its head, each time the number grows.
  func shakes(_ times: Int) -> some View {
    modifier(Shakes(times: times))
  }
}

private struct Glassy: ViewModifier {
  let tint: Color?
  let shape: AnyShape
  let gives: Bool
  @Environment(\.accessibilityReduceTransparency) private var solid
  @Environment(\.colorSchemeContrast) private var contrast

  func body(content: Content) -> some View {
    if solid || contrast == .increased {
      content.background(tint == Hue.gold ? Hue.gold : Hue.sheet, in: shape)
        .overlay(shape.stroke(Hue.faint, lineWidth: contrast == .increased ? 2 : 1))
        .contentShape(shape)
    } else {
      content.glassEffect(
        gives ? .regular.tint(tint).interactive() : .regular.tint(tint), in: shape
      )
      .contentShape(shape)
    }
  }
}

private struct Shakes: ViewModifier {
  let times: Int
  func body(content: Content) -> some View {
    let isStill = Moves.isStill
    content.keyframeAnimator(initialValue: CGFloat.zero, trigger: times) { view, x in
      view.offset(x: isStill ? 0 : x)
    } keyframes: { _ in
      KeyframeTrack {
        LinearKeyframe(-9, duration: 0.06)
        LinearKeyframe(8, duration: 0.08)
        LinearKeyframe(-6, duration: 0.08)
        LinearKeyframe(4, duration: 0.08)
        SpringKeyframe(0, duration: 0.12)
      }
    }
  }
}

// MARK: Pages

/// A page over the sky: its title, and what scrolls under it. Its ground is clear.
struct Page<Accessory: View, Content: View>: View {
  let title: String
  let over: String?
  let back: Bool
  @ViewBuilder let accessory: () -> Accessory
  @ViewBuilder let content: () -> Content
  @Environment(Desk.self) private var desk
  @State private var isUp = false

  init(
    _ title: String, over: String? = nil, back: Bool = false,
    @ViewBuilder accessory: @escaping () -> Accessory = { EmptyView() },
    @ViewBuilder content: @escaping () -> Content
  ) {
    self.title = title
    self.over = over
    self.back = back
    self.accessory = accessory
    self.content = content
  }

  var body: some View {
    ScrollViewReader { reader in
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          HStack(alignment: .bottom, spacing: 12) {
            if back { backKey }
            VStack(alignment: .leading, spacing: 0) {
              if let over {
                Text(over).font(.system(.footnote, weight: .semibold)).foregroundStyle(
                  Color(hex: 0xE6E1FB))
              }
              Text(title).font(.pageTitle).tracking(-0.8)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("title")
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .skyShade(64, 26)
            accessory()
          }
          .padding(.bottom, 14)
          .id("top")
          content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, desk.toast.shown == nil ? 112 : 172)
      }
      .scrollIndicators(.hidden)
      .scrollDismissesKeyboard(.interactively)
      .scrollEdgeEffectStyle(.soft, for: .top)
      .overlay(alignment: .bottom) {
        if desk.place.tab != nil { Dissolve(high: desk.toast.shown == nil ? 124 : 190) }
      }
      .onScrollGeometryChange(for: CGFloat.self) {
        ($0.contentOffset.y + $0.contentInsets.top).rounded()
      } action: { _, y in
        if (y > 46) != isUp { isUp = y > 46 }
        desk.bar.scrolled(to: y)
        desk.sky.scroll = Double(y)
      }
      .onChange(of: desk.bar.tops) {
        withAnimation(Moves.by(.settle)) { reader.scrollTo("top", anchor: .bottom) }
      }
      .overlay(alignment: .top) {
        HStack(spacing: 10) {
          if back { backKey }
          Text(title).font(.system(.headline)).lineLimit(1)
            .frame(maxWidth: .infinity)
          if back { Color.clear.frame(width: 44, height: 44) }
        }
        .padding(.horizontal, 16)
        .frame(height: 44)
        .opacity(isUp ? 1 : 0)
        .animation(.easeOut(duration: 0.2), value: isUp)
        .allowsHitTesting(isUp)
        .accessibilityHidden(!isUp)
      }
    }
    .foregroundStyle(Hue.text)
  }
  private var backKey: some View {
    RoundKey(.left, "Back") { desk.back() }.accessibilityIdentifier("back")
  }
}

/// What runs under the bar and under a message grows dark before them: words behind words can't be read.
private struct Dissolve: View {
  let high: CGFloat
  var body: some View {
    LinearGradient(
      stops: [
        .init(color: Color(hex: 0x060512).opacity(0), location: 0),
        .init(color: Color(hex: 0x060512).opacity(0.72), location: 0.34),
        .init(color: Color(hex: 0x060512).opacity(0.94), location: 0.6),
        .init(color: Color(hex: 0x060512).opacity(0.94), location: 1),
      ], startPoint: .top, endPoint: .bottom
    )
    .frame(height: high)
    .frame(maxHeight: .infinity, alignment: .bottom)
    .ignoresSafeArea()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

extension View {
  /// Words that stand on the sky itself: it grows darker behind them, without an edge.
  func skyShade(_ wide: CGFloat = 44, _ high: CGFloat = 20) -> some View {
    background {
      EllipticalGradient(
        stops: [
          .init(color: Color(hex: 0x060512).opacity(0.8), location: 0),
          .init(color: Color(hex: 0x060512).opacity(0.66), location: 0.42),
          .init(color: Color(hex: 0x060512).opacity(0.26), location: 0.74),
          .init(color: Color(hex: 0x060512).opacity(0), location: 1),
        ], center: .center, startRadiusFraction: 0, endRadiusFraction: 0.5
      )
      .padding(.horizontal, -wide).padding(.vertical, -high)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
    }
  }
}

/// A card of glass. Rows in it reach its edges; anything else gives itself 16 to 18.
struct Card<Content: View>: View {
  let tint: Color
  let corner: CGFloat
  let inset: CGFloat
  @ViewBuilder let content: () -> Content
  init(
    _ tint: Color = Hue.glass, corner: CGFloat = Round.card, inset: CGFloat = 0,
    @ViewBuilder content: @escaping () -> Content
  ) {
    self.tint = tint
    self.corner = corner
    self.inset = inset
    self.content = content
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 0) { content() }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(inset)
      .clipShape(.rect(cornerRadius: corner))
      .plate(tint, corner: corner)
  }
}

/// A card whose rows have a line between them.
struct RowsCard<Rows: View>: View {
  @ViewBuilder let rows: () -> Rows
  init(@ViewBuilder rows: @escaping () -> Rows) { self.rows = rows }
  var body: some View {
    Card {
      Group(subviews: rows()) { all in
        ForEach(all) { row in
          row
          if row.id != all.last?.id {
            Color.white.opacity(0.09).frame(height: 1).padding(.leading, 18).accessibilityHidden(
              true)
          }
        }
      }
    }
    .padding(.bottom, 14)
  }
}

/// The name of a group of cards, on the sky: "Today · 3".
struct GroupLabel: View {
  let text: String
  let count: Int?
  let warm: Bool
  init(_ text: String, _ count: Int? = nil, warm: Bool = false) {
    self.text = text
    self.count = count
    self.warm = warm
  }
  var body: some View {
    HStack(spacing: 4) {
      Text(count == nil ? text : "\(text) ·")
      if let count {
        Text(count, format: .number).monospacedDigit().contentTransition(.numericText())
      }
    }
    .font(.group)
    .foregroundStyle(warm ? Color(hex: 0xFFCDAE) : Color(hex: 0xE6E1FB))
    .skyShade()
    .padding(.horizontal, 10)
    .frame(minHeight: 32)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

/// A sentence between cards.
struct Says: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(.subheadline).foregroundStyle(Color(hex: 0xE6E1FB))
      .fixedSize(horizontal: false, vertical: true)
      .skyShade()
      .padding(.horizontal, 10).padding(.bottom, 14)
  }
}

/// Nothing is here, and what could be.
struct EmptyCard: View {
  let title: String
  let about: String
  init(_ title: String, _ about: String) {
    self.title = title
    self.about = about
  }
  var body: some View {
    VStack(spacing: 4) {
      Text(title).font(.cardTitle)
      Text(about).font(.subheadline).foregroundStyle(Hue.faint)
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
    .padding(.vertical, 26).padding(.horizontal, 24)
    .accessibilityElement(children: .combine)
  }
}

// MARK: Rows

/// A row: a name, a line under it, and what stands at its right. At the largest text that goes under the words.
struct Row<End: View>: View {
  let name: String
  let about: String?
  let bad: Bool
  @ViewBuilder let end: () -> End
  @Environment(\.dynamicTypeSize) private var size

  init(
    _ name: String, _ about: String? = nil, bad: Bool = false,
    @ViewBuilder end: @escaping () -> End
  ) {
    self.name = name
    self.about = about
    self.bad = bad
    self.end = end
  }
  var body: some View {
    let layout =
      size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
      : AnyLayout(HStackLayout(spacing: 12))
    layout {
      VStack(alignment: .leading, spacing: 2) {
        Text(name).font(.row).foregroundStyle(bad ? Hue.danger : Hue.text)
        if let about, !about.isEmpty {
          Text(about).font(.small).foregroundStyle(Hue.faint)
        }
      }
      .multilineTextAlignment(.leading)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      end()
    }
    .padding(.horizontal, 18).padding(.vertical, 10)
    .frame(minHeight: 60)
    .contentShape(.rect)
  }
}
extension Row where End == EmptyView {
  init(_ name: String, _ about: String? = nil, bad: Bool = false) {
    self.init(name, about, bad: bad) { EmptyView() }
  }
}

/// A row that leads on, or does something. `value` is what is chosen now.
struct RowKey: View {
  let name: String
  let about: String?
  let value: String?
  let bad: Bool
  let sign: Sign?
  let waits: Bool
  let action: @MainActor () -> Void
  init(
    _ name: String, _ about: String? = nil, value: String? = nil, bad: Bool = false,
    sign: Sign? = .right, waits: Bool = false, action: @escaping @MainActor () -> Void
  ) {
    self.name = name
    self.about = about
    self.value = value
    self.bad = bad
    self.sign = sign
    self.waits = waits
    self.action = action
  }
  var body: some View {
    Button {
      if !waits { action() }
    } label: {
      Row(name, about, bad: bad) {
        HStack(spacing: 6) {
          if let value { Text(value).foregroundStyle(Hue.faint) }
          if let sign { Glyph(sign, 16).foregroundStyle(Hue.hint) }
        }
        .waits(waits)
      }
    }
    .buttonStyle(Lights())
  }
}

/// A row with a switch. It changes at once.
struct RowSwitch: View {
  let name: String
  let about: String?
  let isOn: Bool
  let tint: Color
  let set: @MainActor (Bool) -> Void
  init(
    _ name: String, _ about: String? = nil, isOn: Bool, tint: Color = Hue.gold,
    set: @escaping @MainActor (Bool) -> Void
  ) {
    self.name = name
    self.about = about
    self.isOn = isOn
    self.tint = tint
    self.set = set
  }
  var body: some View {
    Toggle(
      isOn: Binding(
        get: { isOn },
        set: { new in
          Haptics.shared.play(.tap)
          Sounds.shared.play(.tap)
          set(new)
        })
    ) { Row(name, about).padding(.trailing, -18) }
    .tint(tint)
    .padding(.trailing, 18)
  }
}

/// What something is, and how it is.
struct Fact: View {
  let name: String
  let value: String
  init(_ name: String, _ value: String) {
    self.name = name
    self.value = value
  }
  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 12) {
        what.lineLimit(1)
        Spacer(minLength: 0)
        how.lineLimit(1)
      }
      VStack(alignment: .leading, spacing: 2) {
        what
        how
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .font(.subheadline)
    .padding(.horizontal, 18).padding(.vertical, 8)
    .frame(minHeight: 46)
    .accessibilityElement(children: .combine)
  }
  private var what: some View { Text(name).foregroundStyle(Hue.faint) }
  private var how: some View {
    Text(value).monospacedDigit().contentTransition(.numericText())
  }
}

// MARK: Choosing and typing

/// A few choices beside each other, with a thumb that slides to the one that is chosen.
struct Segments<Value: Hashable>: View {
  let name: String
  let choices: [(Value, String)]
  @Binding var chosen: Value
  /// On a card: without glass of its own.
  let inCard: Bool
  @Namespace private var space
  init(
    _ name: String, _ choices: [(Value, String)], chosen: Binding<Value>, inCard: Bool = false
  ) {
    self.name = name
    self.choices = choices
    _chosen = chosen
    self.inCard = inCard
  }
  var body: some View {
    let bar = HStack(spacing: 0) {
      ForEach(choices, id: \.0) { value, word in
        let on = value == chosen
        Button {
          guard !on else { return }
          Haptics.shared.play(.tick)
          Sounds.shared.play(.tick)
          withAnimation(Moves.by(.slide)) { chosen = value }
        } label: {
          Text(word).font(.system(.subheadline, weight: on ? .semibold : .medium))
            .lineLimit(1).minimumScaleFactor(0.7)
            .foregroundStyle(on ? Hue.text : Hue.faint)
            .padding(.horizontal, 6)
            .frame(maxWidth: .infinity).frame(minHeight: 38)
            .background {
              if on {
                Capsule().fill(.white.opacity(0.16))
                  .matchedGeometryEffect(id: "thumb", in: space)
              }
            }
            .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
    .padding(3)
    Group {
      if inCard { bar.background(Hue.well, in: .capsule) } else { bar.glassy(in: .capsule) }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(name)
  }
}

/// A chip: what is chosen for what is being written.
struct Chip: View {
  let text: String
  let sign: Sign?
  let isOn: Bool
  let action: @MainActor () -> Void
  init(
    _ text: String, sign: Sign? = nil, isOn: Bool = false, action: @escaping @MainActor () -> Void
  ) {
    self.text = text
    self.sign = sign
    self.isOn = isOn
    self.action = action
  }
  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        if let sign { Glyph(sign, 16) }
        Text(text).lineLimit(1)
      }
      .font(.system(.subheadline, weight: isOn ? .semibold : .medium))
      .foregroundStyle(isOn ? Hue.goldBright : Hue.text)
      .padding(.horizontal, 13)
      .frame(minHeight: 36)
      .background(isOn ? Hue.gold.opacity(0.18) : Hue.fill, in: .capsule)
      .overlay { Capsule().strokeBorder(isOn ? Hue.gold.opacity(0.4) : .white.opacity(0.1)) }
      .padding(.vertical, 4)
    }
    .buttonStyle(Gives())
    .accessibilityAddTraits(isOn ? .isSelected : [])
  }
}

/// − number +. Held, it goes on by itself; the number can be pressed to type it.
struct NumberSteps: View {
  let name: String
  let value: Double
  let range: ClosedRange<Double>
  let shows: Bool
  let type: (@MainActor () -> Void)?
  let step: @MainActor (Double) -> Void
  init(
    _ name: String, _ value: Double, in range: ClosedRange<Double> = 0...1e15,
    shows: Bool = true, type: (@MainActor () -> Void)? = nil,
    step: @escaping @MainActor (Double) -> Void
  ) {
    self.name = name
    self.value = value
    self.range = range
    self.shows = shows
    self.type = type
    self.step = step
  }
  var body: some View {
    HStack(spacing: 0) {
      side("−", "Less", -1).disabled(value <= range.lowerBound)
      if shows {
        if let type {
          Button(action: type) { number }.buttonStyle(.plain)
        } else {
          number
        }
      } else {
        Color.white.opacity(0.14).frame(width: 1, height: 18)
      }
      side("+", "More", 1).disabled(value >= range.upperBound)
    }
    .background(Hue.fill, in: .capsule)
    .animation(Moves.by(.slide), value: value)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(name)
    .accessibilityValue(Say.amount(value))
    .accessibilityAdjustableAction { way in
      if way == .increment, value < range.upperBound { step(1) }
      if way == .decrement, value > range.lowerBound { step(-1) }
    }
  }
  private var number: some View {
    Text(Say.amount(value)).font(.system(.body, weight: .semibold)).monospacedDigit()
      .contentTransition(.numericText(value: value))
      .lineLimit(1).minimumScaleFactor(0.6)
      .frame(minWidth: 34, minHeight: 38)
  }
  private func side(_ sign: String, _ word: String, _ by: Double) -> some View {
    Button {
      Haptics.shared.play(.tick)
      step(by)
    } label: {
      Text(sign).font(.system(size: 21, weight: .medium)).frame(width: 44, height: 38)
        .contentShape(.rect)
    }
    .buttonStyle(Holds())
    .buttonRepeatBehavior(.enabled)
    .accessibilityLabel(word)
  }
}
private struct Holds: ButtonStyle {
  @Environment(\.isEnabled) private var enabled
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .opacity(enabled ? configuration.isPressed ? 0.5 : 1 : 0.3)
  }
}

/// A field in a card or a sheet, with its name over it and what is wrong under it.
struct Field: View {
  let label: String?
  let hint: String
  @Binding var text: String
  let wrong: String?
  let lines: Bool
  @FocusState private var writes: Bool
  init(
    _ label: String? = nil, _ hint: String = "", text: Binding<String>, wrong: String? = nil,
    lines: Bool = false
  ) {
    self.label = label
    self.hint = hint
    _text = text
    self.wrong = wrong
    self.lines = lines
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let label {
        Text(label).font(.group).foregroundStyle(Hue.label).padding(.leading, 6)
          .accessibilityHidden(true)
      }
      TextField(
        label ?? hint, text: $text, prompt: Text(hint).foregroundStyle(Hue.hint),
        axis: lines ? .vertical : .horizontal
      )
      .lineLimit(lines ? 2...6 : 1...1)
      .font(.row).tint(Hue.gold)
      .focused($writes)
      .padding(.horizontal, 16).padding(.vertical, 12)
      .frame(minHeight: 50)
      .background(Hue.well, in: .rect(cornerRadius: Round.field))
      .overlay {
        RoundedRectangle(cornerRadius: Round.field).strokeBorder(
          wrong != nil ? Hue.danger : writes ? Hue.gold : .white.opacity(0.13),
          lineWidth: writes || wrong != nil ? 1.5 : 1)
      }
      .contentShape(.rect)
      .onTapGesture { writes = true }
      if let wrong {
        Text(wrong).font(.small).foregroundStyle(Hue.danger).padding(.leading, 6)
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityIdentifier("wrong")
      }
    }
    .onChange(of: wrong) { if let wrong { AccessibilityNotification.Announcement(wrong).post() } }
  }
}

/// How much of it is done, with a light at its head. Above all of it another round begins, in mint.
struct GoldBar: View {
  let part: Double
  let colour: Color
  let height: CGFloat
  init(_ part: Double, _ colour: Color = Hue.gold, height: CGFloat = 7) {
    self.part = part
    self.colour = colour
    self.height = height
  }
  var body: some View {
    let over = part > 1
    let share = over ? max(0.02, (part - 1).truncatingRemainder(dividingBy: 1)) : max(0, part)
    GeometryReader { room in
      ZStack(alignment: .leading) {
        Capsule().fill(over ? colour.opacity(0.55) : Hue.track)
        Capsule().fill(over ? Hue.mint : colour)
          .frame(width: max(share > 0 ? height : 0, room.size.width * share))
          .overlay(alignment: .trailing) {
            if share > 0 {
              Circle().fill(.white).padding(1.5)
                .shadow(color: (over ? Hue.mint : colour).opacity(0.9), radius: 5)
            }
          }
      }
    }
    .frame(height: height)
    .animation(Moves.by(.spring(response: 0.5, dampingFraction: 0.7)), value: part)
    .accessibilityElement()
    .accessibilityLabel("Done")
    .accessibilityValue("\(Say.percent(part)) percent")
  }
}

/// The circle of a task: gold fills it from the middle, and the tick is drawn.
struct Tick: View {
  let isOn: Bool
  let name: String
  let action: @MainActor () -> Void
  init(_ name: String, isOn: Bool, action: @escaping @MainActor () -> Void) {
    self.name = name
    self.isOn = isOn
    self.action = action
  }
  var body: some View {
    Button(action: action) {
      ZStack {
        Circle().strokeBorder(Hue.hint.opacity(0.85), lineWidth: 1.7)
        Circle().fill(Hue.key).scaleEffect(isOn ? 1 : 0.001)
        CheckLine().trim(from: 0, to: isOn ? 1 : 0)
          .stroke(Hue.ink, style: .init(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
          .animation(Moves.by(.easeOut(duration: 0.24).delay(isOn ? 0.12 : 0)), value: isOn)
      }
      .frame(width: 22, height: 22)
      .animation(Moves.by(.slide), value: isOn)
      .frame(width: 44, height: 44)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("\(isOn ? "Mark as not done" : "Complete"): \(name)")
  }
}
private nonisolated struct CheckLine: Shape {
  func path(in rect: CGRect) -> Path {
    let u = rect.width / 24
    var path = Path()
    path.move(to: CGPoint(x: 7.2 * u, y: 12.4 * u))
    path.addLine(to: CGPoint(x: 10.6 * u, y: 15.8 * u))
    path.addLine(to: CGPoint(x: 16.9 * u, y: 8.9 * u))
    return path
  }
}

/// What was done to it is not sent yet.
struct WaitingRing: View {
  let id: String
  @Environment(Desk.self) private var desk
  init(_ id: String) { self.id = id }
  var body: some View {
    if desk.planner.isQueued(id) {
      Circle().strokeBorder(Hue.hint, style: .init(lineWidth: 1.5, dash: [3, 2.2]))
        .frame(width: 11, height: 11)
        .accessibilityLabel("Waiting to be sent")
    }
  }
}

/// The shape of what is coming in, in dust.
struct Dust: View {
  let width: CGFloat?
  let height: CGFloat
  init(_ width: CGFloat? = nil, _ height: CGFloat) {
    self.width = width
    self.height = height
  }
  var body: some View {
    RoundedRectangle(cornerRadius: min(height / 2, 12)).fill(.white.opacity(0.1))
      .frame(width: width, height: height)
      .accessibilityHidden(true)
  }
}
/// Rows that are not here yet. Under 160 ms nothing shows.
struct DustRows: View {
  let count: Int
  @State private var shows = Standards.still
  init(_ count: Int) { self.count = count }
  var body: some View {
    VStack(spacing: 0) {
      ForEach(0..<count, id: \.self) { at in
        HStack(spacing: 16) {
          Dust(24, 24)
          Dust([190, 130, 160, 110][at % 4], 14)
          Spacer(minLength: 0)
          Dust(46, 12)
        }
        .padding(.horizontal, 18).frame(height: 60)
      }
    }
    .overlay { if !Moves.isStill { RunsThrough().blendMode(.plusLighter) } }
    .opacity(shows ? 1 : 0)
    .task {
      try? await Task.sleep(for: .milliseconds(160))
      withAnimation(.easeOut(duration: 0.2)) { shows = true }
    }
    .accessibilityElement()
    .accessibilityLabel("Coming in")
  }
}
private struct RunsThrough: View {
  @State private var at: CGFloat = -1
  var body: some View {
    GeometryReader { room in
      LinearGradient(
        colors: [.clear, .white.opacity(0.1), .clear], startPoint: .leading, endPoint: .trailing
      )
      .frame(width: room.size.width * 0.6)
      .offset(x: at * room.size.width)
      .onAppear {
        withAnimation(.linear(duration: 1.7).repeatForever(autoreverses: false)) { at = 1.2 }
      }
    }
    .allowsHitTesting(false)
  }
}
