import SwiftUI

extension View {
  /// Held and moved to another place among its neighbours. `move` is told before which one it goes, nil for the end.
  func reorders(
    _ id: String, among ids: [String], move: @escaping @MainActor (String, String?) -> Void
  ) -> some View {
    modifier(Reorders(id: id, ids: ids, move: move))
  }
}

private struct Reorders: ViewModifier {
  let id: String
  let ids: [String]
  let move: @MainActor (String, String?) -> Void
  @State private var isOver = false

  func body(content: Content) -> some View {
    content
      .draggable(id)
      .dropDestination(for: String.self) { dropped, _ in
        guard let other = dropped.first, other != id, let from = ids.firstIndex(of: other),
          let to = ids.firstIndex(of: id)
        else { return false }
        Haptics.shared.play(.tap)
        put(other, from: from, to: to)
        return true
      } isTargeted: {
        isOver = $0
        if $0 { Haptics.shared.play(.tick) }
      }
      .overlay {
        if isOver {
          RoundedRectangle(cornerRadius: 20).strokeBorder(Hue.gold.opacity(0.7), lineWidth: 1.5)
            .allowsHitTesting(false)
        }
      }
      .accessibilityActions {
        if let at = ids.firstIndex(of: id) {
          if at > 0 { Button("Move up") { put(id, from: at, to: at - 1) } }
          if at < ids.count - 1 { Button("Move down") { put(id, from: at, to: at + 1) } }
        }
      }
  }
  private func put(_ one: String, from: Int, to: Int) {
    let before = from < to ? (to + 1 < ids.count ? ids[to + 1] : nil) : ids[to]
    withAnimation(Moves.by(.slide)) { move(one, before) }
  }
}
