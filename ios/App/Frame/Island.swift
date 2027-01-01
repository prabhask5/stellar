import SwiftUI

/// What arrives comes out of the Dynamic Island, and what has to be answered goes back into it after eight seconds.
/// An iPhone without one lets it come from under its edge.
@MainActor @Observable final class Island {
  struct Word: Identifiable {
    let key: String
    let text: String
    let about: String?
    let verb: String?
    let colour: Color
    /// Something is missing: no moon goes round it.
    let lost: Bool
    /// Its key is an offer, and nothing is missed without it: it goes by itself after six seconds.
    let goes: Bool
    /// False: it came to nothing. The word stays, and shakes its head.
    let run: (@MainActor () async -> Bool)?
    var id: String { key }
  }
  enum Face { case none, looks, knew }

  private(set) var word: Word?
  /// Open, or a small sign that can be pressed.
  private(set) var isOpen = false
  private(set) var waits = false
  private(set) var shaken = 0
  /// How many changes are kept while there is no way to the server. Nil when there is one.
  var kept: Int?
  /// Face ID looks, or knew whoever it was.
  var face = Face.none

  @ObservationIgnored private var line: [Word] = []
  @ObservationIgnored private var timer: Task<Void, Never>?
  @ObservationIgnored private var asks = false

  /// What wants an answer comes before how things are. The same thing again takes the place of the one before.
  func say(
    _ key: String, _ text: String, _ about: String? = nil, _ verb: String? = nil,
    _ colour: Color = Hue.gold, lost: Bool = false, goes: Bool = false,
    run: (@MainActor () async -> Bool)? = nil
  ) {
    let new = Word(
      key: key, text: text, about: about, verb: verb, colour: colour, lost: lost, goes: goes,
      run: run)
    line.removeAll { $0.key == key }
    guard let word, word.key != key else { return show(new) }
    if asks || (word.run != nil && new.run == nil && isOpen) { return line.append(new) }
    if word.run != nil { line.insert(word, at: 0) }
    show(new)
  }
  /// It is over by itself.
  func take(back key: String) {
    line.removeAll { $0.key == key }
    if word?.key == key { next() }
  }

  /// Its key. It waits where it was pressed, and takes no second press.
  func press() {
    guard let word, let run = word.run, !asks else { return }
    asks = true
    timer?.cancel()
    Task {
      let sign = Task {
        try? await Task.sleep(for: .milliseconds(120))
        if !Task.isCancelled { waits = true }
      }
      let fine = await run()
      sign.cancel()
      waits = false
      asks = false
      if fine {
        if self.word?.key == word.key { next() }
      } else {
        shaken += 1
        Haptics.shared.play(.error)
        rest()
      }
    }
  }
  /// The small sign, pressed. With nothing to say but that there is no signal it says that again.
  func open() {
    if word == nil {
      return say(
        "signal", "No signal.", "Keep going. It is sent later.", nil, Hue.peach, lost: true)
    }
    isOpen = true
    rest()
  }
  /// Pushed back up.
  func putAway() {
    guard !asks else { return }
    timer?.cancel()
    if word?.run == nil { next() } else { isOpen = false }
  }

  private func show(_ word: Word) {
    self.word = word
    isOpen = true
    rest()
  }
  private func rest() {
    timer?.cancel()
    let wantsAnswer = word?.run != nil
    let goes = !wantsAnswer || word?.goes == true
    timer = Task {
      try? await Task.sleep(for: .seconds(!wantsAnswer ? 4 : goes ? 6 : 8))
      guard !Task.isCancelled else { return }
      if goes { next() } else { isOpen = false }
    }
  }
  private func next() {
    timer?.cancel()
    isOpen = false
    word = nil
    guard !line.isEmpty else { return }
    timer = Task {
      // (it shuts before it opens with the next)
      try? await Task.sleep(for: .milliseconds(460))
      if !Task.isCancelled, word == nil, !line.isEmpty { show(line.removeFirst()) }
    }
  }
}

struct IslandView: View {
  let island: Island
  /// The top of the safe area: under 55 the iPhone has no island.
  let top: CGFloat
  /// The app is locked: nothing of what it says is for whoever holds the iPhone.
  let isLocked: Bool
  /// Where it is while it can be pressed.
  let stands: @MainActor (CGRect) -> Void

  private enum Form: Equatable { case shut, small, open, face }
  private var form: Form {
    if island.face != .none { return .face }
    if isLocked { return .shut }
    if island.isOpen, island.word != nil { return .open }
    if island.word != nil || island.kept != nil { return .small }
    return .shut
  }
  private var has: Bool { top >= 55 }
  private var size: CGSize {
    switch form {
    case .shut: CGSize(width: 126, height: has ? 37 : 1)
    case .small: CGSize(width: 196, height: 37)
    case .open: CGSize(width: 374, height: 92)
    case .face: CGSize(width: 132, height: has ? 122 : 88)
    }
  }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: form == .open || form == .face ? 42 : 20)
    ZStack(alignment: .bottom) {
      switch form {
      case .open:
        if let word = island.word {
          opened(word).transition(.opacity.combined(with: .offset(y: -8)))
        }
      case .small: small.transition(.opacity)
      case .face:
        Glyph(island.face == .knew ? .check : .face, 44).foregroundStyle(
          island.face == .knew ? Hue.mint : .white
        )
        .padding(.bottom, 22).transition(.opacity)
      case .shut: EmptyView()
      }
    }
    .frame(minWidth: 0, maxWidth: size.width, minHeight: size.height)
    .frame(height: form == .open ? nil : size.height)
    .foregroundStyle(.white)
    .background {
      // (black where the camera is, and glass below it)
      if form == .open {
        Color.clear.glassEffect(.regular.tint(.black.opacity(0.6)), in: shape)
        LinearGradient(
          stops: [
            .init(color: .black, location: 0), .init(color: .black, location: has ? 0.4 : 0),
            .init(color: .black.opacity(has ? 0.1 : 0.4), location: 0.9),
          ], startPoint: .top, endPoint: .bottom
        ).clipShape(shape)
      } else {
        shape.fill(.black)
      }
    }
    .clipShape(shape)
    .contentShape(shape)
    .onTapGesture { if form == .small { island.open() } }
    .gesture(
      DragGesture(minimumDistance: 8).onEnded {
        if $0.translation.height < -10 { island.putAway() }
      }
    )
    .onGeometryChange(for: CGRect.self) {
      $0.frame(in: .global)
    } action: {
      stands(form == .open || form == .small ? $0 : .zero)
    }
    .allowsHitTesting(form == .open || form == .small)
    .accessibilityHidden(form != .open && form != .small)
    .padding(.horizontal, 14)
    .padding(.top, has ? 14 : form == .shut ? -2 : top + 4)
    .opacity(form != .shut ? 1 : 0)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .animation(Moves.by(.spring(response: 0.5, dampingFraction: 0.7)), value: form)
    .ignoresSafeArea()
    .onChange(of: island.word?.key) {
      guard let word = island.word else { return }
      AccessibilityNotification.Announcement([word.text, word.about ?? ""].joined(separator: " "))
        .post()
    }
  }

  private func opened(_ word: Island.Word) -> some View {
    HStack(spacing: 12) {
      Orb(colour: word.colour, lost: word.lost).frame(width: 34, height: 34)
      VStack(alignment: .leading, spacing: 1) {
        Text(word.text).font(.system(.subheadline, weight: .semibold)).accessibilityIdentifier(
          "arrived")
        if let about = word.about { Text(about).font(.small).opacity(0.75) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
      if let verb = word.verb {
        Button {
          island.press()
        } label: {
          Text(verb).font(.system(.subheadline, weight: .semibold)).lineLimit(1).fixedSize()
            .foregroundStyle(word.colour)
            .padding(.horizontal, 16).frame(minHeight: 40)
            .waits(island.waits)
            .background(.white.opacity(0.16), in: .capsule)
            .padding(.vertical, 2)
        }
        .buttonStyle(Gives())
        .shakes(island.shaken)
      }
    }
    .padding(EdgeInsets(top: has ? 42 : 14, leading: 18, bottom: 13, trailing: 12))
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
  }

  private var small: some View {
    HStack {
      Orb(colour: island.word?.colour ?? Hue.peach, lost: island.word?.lost ?? true)
        .frame(width: 24, height: 24)
      Spacer(minLength: 0)
      if let kept = island.kept {
        Text(kept > 0 ? kept.formatted() : "–").font(.system(size: 13, weight: .semibold))
          .monospacedDigit().contentTransition(.numericText())
      }
    }
    .padding(.horizontal, 11)
    .frame(height: 37)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      island.word?.text ?? "No signal. \(island.kept ?? 0) to send."
    )
    .accessibilityAddTraits(.isButton)
    .accessibilityIdentifier("kept")
  }
}

/// A star and its moon, in the colour of what is said. Without a moon something is missing.
private struct Orb: View {
  let colour: Color
  let lost: Bool
  @Environment(\.scenePhase) private var phase
  var body: some View {
    let isStill = Moves.isStill
    TimelineView(.animation(minimumInterval: 1 / 30, paused: lost || isStill || phase != .active)) {
      time in
      let now = time.date.timeIntervalSinceReferenceDate
      Canvas { @Sendable [colour, lost] at, size in
        let u = size.width / 34
        at.translateBy(x: size.width / 2, y: size.height / 2)
        at.fill(
          Path(ellipseIn: CGRect(x: -6 * u, y: -6 * u, width: 12 * u, height: 12 * u)),
          with: .color(colour))
        at.rotate(by: .degrees(-20))
        at.stroke(
          Path(ellipseIn: CGRect(x: -14 * u, y: -5.4 * u, width: 28 * u, height: 10.8 * u)),
          with: .color(colour.opacity(0.55)),
          style: .init(lineWidth: 1.4 * u, dash: lost ? [2 * u, 4 * u] : []))
        guard !lost else { return }
        let turn =
          isStill
          ? 0.6
          : now.truncatingRemainder(dividingBy: 1.4) / 1.4
            * 2 * .pi
        let moon = CGPoint(x: 14 * u * cos(turn), y: 5.4 * u * sin(turn))
        at.fill(
          Path(
            ellipseIn: CGRect(
              x: moon.x - 2.4 * u, y: moon.y - 2.4 * u, width: 4.8 * u, height: 4.8 * u)),
          with: .color(.white))
      }
    }
    .accessibilityHidden(true)
  }
}
