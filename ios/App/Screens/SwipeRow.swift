import SwiftUI

/// Which row of a page is open: opening another one, or scrolling, closes it.
@MainActor @Observable final class OpenRow {
  var id: String?
}

/// A row that is moved with a finger: to the right it is done, to the left there is *Move* and *Delete*, and all the
/// way to the left deletes.
struct SwipeRow<Content: View>: View {
  let id: String
  let isDone: Bool
  /// Nil: there is no day to move (a task of a list).
  let move: (@MainActor () -> Void)?
  let done: @MainActor () -> Void
  let delete: @MainActor () -> Void
  @ViewBuilder let content: () -> Content

  @Environment(OpenRow.self) private var open: OpenRow?
  @State private var x: CGFloat = 0
  @State private var from: CGFloat = 0
  @State private var passed = false

  private var keys: CGFloat { move == nil ? 84 : 150 }

  var body: some View {
    content()
      .background(.white.opacity(x == 0 ? 0 : 0.04))
      .offset(x: x)
      .background(alignment: .leading) {
        if x > 0 {
          Glyph(isDone ? .close : .check, 26, weight: 2.6)
            .foregroundStyle(x >= 84 ? Hue.ink : Hue.gold)
            .frame(width: 44, height: 44)
            .background(x >= 84 ? Hue.gold : .clear, in: .circle)
            .scaleEffect(min(1, 0.5 + x / 168))
            .frame(width: max(x, 44))
        }
      }
      .background(alignment: .trailing) {
        if x < 0 { away.frame(width: max(-x, 1), alignment: .trailing).clipped() }
      }
      .contentShape(.rect)
      .gesture(SidewaysPan(changed: changed, ended: ended))
      .onChange(of: open?.id) { if open?.id != id, x < 0, from != 0 { shut() } }
      .accessibilityActions {
        if let move { Button("Move to another day", action: move) }
        Button("Delete", action: delete)
      }
  }

  private var away: some View {
    HStack(spacing: 6) {
      if let move, !passed {
        side("Move", .calendar, Hue.fill, Hue.text) {
          shut()
          move()
        }
      }
      side("Delete", .trash, Hue.dangerKey, .white) {
        shut()
        delete()
      }
    }
    .padding(.horizontal, 6)
    .frame(width: passed ? max(-x, 1) : max(keys, -x))
    .animation(Moves.by(.slide), value: passed)
  }
  private func side(
    _ name: String, _ sign: Sign, _ ground: Color, _ ink: Color,
    _ act: @escaping @MainActor () -> Void
  ) -> some View {
    Button(action: act) {
      VStack(spacing: 2) {
        Glyph(sign, 18)
        Text(name).font(.caption.weight(.semibold)).lineLimit(1)
      }
      .foregroundStyle(ink)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(ground, in: .rect(cornerRadius: 18))
      .padding(.vertical, 5)
    }
    .buttonStyle(Gives())
  }

  private func changed(_ by: CGFloat) {
    if from == 0, by != 0, open?.id != id { open?.id = id }
    var to = from + by
    if to > 0 { to = min(130, to < 84 ? to : 84 + (to - 84) * 0.5) }
    if to < -240 { to = -240 + (to + 240) * 0.3 }
    x = to
    let now = to >= 84 || to <= -232
    if now != passed {
      passed = now
      if now { Haptics.shared.play(.tick) }
    }
  }
  private func ended(_ by: CGFloat, _ speed: CGFloat) {
    let at = from + by
    if at >= 84 {
      shut()
      done()
    } else if at <= -232 {
      shut()
      delete()
    } else if at < -64 || (at < -24 && speed < -500) {
      withAnimation(Moves.by(.slide)) { x = -keys }
      from = -keys
      open?.id = id
    } else {
      shut()
    }
  }
  private func shut() {
    withAnimation(Moves.by(.slide)) { x = 0 }
    from = 0
    passed = false
    if open?.id == id { open?.id = nil }
  }
}

/// A finger that goes sideways. One that goes up or down scrolls the page, and is none of this.
private struct SidewaysPan: UIGestureRecognizerRepresentable {
  let changed: @MainActor (CGFloat) -> Void
  let ended: @MainActor (CGFloat, CGFloat) -> Void

  final class Judge: NSObject, UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ finger: UIGestureRecognizer) -> Bool {
      guard let pan = finger as? UIPanGestureRecognizer else { return true }
      let speed = pan.velocity(in: pan.view)
      return abs(speed.x) > abs(speed.y) * 1.3
    }
  }
  func makeCoordinator(converter: CoordinateSpaceConverter) -> Judge { Judge() }
  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.maximumNumberOfTouches = 1
    pan.delegate = context.coordinator
    return pan
  }
  func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
    let by = pan.translation(in: pan.view).x
    switch pan.state {
    case .began, .changed: changed(by)
    case .ended: ended(by, pan.velocity(in: pan.view).x)
    case .cancelled, .failed: ended(0, 0)
    default: break
    }
  }
}
