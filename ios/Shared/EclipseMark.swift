import SwiftUI

/// The timer's eclipse for a widget and the Live Activity, out of what the planner says of it.
struct EclipseMark: View {
  let state: FocusActivityAttributes.ContentState?
  var body: some View {
    let now = Date()
    let left: Double =
      if let state, let total = state.total_ms, total > 0 {
        if let ends = state.ends, state.isRunning {
          min(1, max(0, ends.timeIntervalSince(now) * 1000 / Double(total)))
        } else {
          Double(state.remaining_ms ?? total) / Double(total)
        }
      } else {
        1
      }
    Eclipse(
      phase: state?.phase ?? "focus", isRunning: state?.isRunning ?? false,
      isPaused: state?.isPaused ?? false, left: left
    )
    .accessibilityHidden(true)
  }
}
