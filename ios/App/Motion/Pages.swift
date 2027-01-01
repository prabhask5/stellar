import SwiftUI

/// A part of a page that comes: with the flight from the side of the new tab, or out of the opening's light from
/// below. It can be touched from its first frame.
private struct Arrives: ViewModifier {
  let nth: Int
  let sky: Sky
  @State private var isHere = false
  @State private var fromLight = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.layoutDirection) private var direction

  func body(content: Content) -> some View {
    let n = Double(min(8, max(0, nth)))
    let isStill = reduceMotion || sky.isStill
    let move: Animation =
      isStill
      ? .easeOut(duration: 0.15)
      : fromLight
        ? .timingCurve(0.2, 1.05, 0.3, 1, duration: 0.66).delay(0.05 * n)
        : .timingCurve(0.2, 1.05, 0.3, 1, duration: 0.62).delay(0.09 + 0.034 * n)
    let away = isHere || isStill
    content
      .scaleEffect(away ? 1 : fromLight ? 0.94 : 0.93)
      .offset(
        x: away || fromLight ? 0 : (26 + 5 * n) * (sky.side == .trailing ? 1 : -1),
        y: away ? 0 : fromLight ? 44 : 14
      )
      .animation(move, value: isHere)
      .opacity(isHere ? 1 : 0)
      .animation(
        isStill
          ? .easeOut(duration: 0.15)
          : .easeOut(duration: 0.31).delay(fromLight ? 0.05 * n : 0.09 + 0.034 * n), value: isHere
      )
      .onAppear {
        fromLight = !sky.showsPage
        if sky.showsPage { come() }
      }
      .onChange(of: sky.showsPage) { _, shows in if shows { come() } }
  }
  /// (One turn later: a part that appears and is there at once would not move.)
  private func come() { Task { isHere = true } }
}

/// A page that goes: away from the new one, past the eye.
struct Leaves: Transition {
  var toward: HorizontalEdge
  func body(content: Content, phase: TransitionPhase) -> some View {
    let isGone = phase == .didDisappear
    content
      .scaleEffect(isGone ? 1.16 : 1)
      .offset(x: isGone ? (toward == .trailing ? -34 : 34) : 0)
      .opacity(isGone ? 0 : 1)
      .animation(.timingCurve(0.4, 0, 1, 0.7, duration: 0.26), value: isGone)
  }
}

extension Transition where Self == Leaves {
  /// `toward`: on which side the new page is.
  static func leaves(toward: HorizontalEdge) -> Leaves { Leaves(toward: toward) }
}

extension View {
  /// On each part of a page, from the top.
  func arrives(_ nth: Int, in sky: Sky) -> some View { modifier(Arrives(nth: nth, sky: sky)) }
}
