import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// The timer after the app is left: an eclipse whose corona burns down. Nothing is sent each second, the system counts.
struct FocusLive: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: FocusActivityAttributes.self) { context in
      OnLockScreen(state: context.state, isStale: context.isStale)
        .activityBackgroundTint(Hue.void.opacity(0.72))
        .activitySystemActionForegroundColor(Hue.goldBright)
        .environment(\.colorScheme, .dark)
        .widgetURL(Doorway.focus)
    } dynamicIsland: { context in
      let state = context.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          EclipseMark(state: state).frame(width: 84, height: 84)
        }
        DynamicIslandExpandedRegion(.trailing) {
          VStack(alignment: .trailing, spacing: 0) {
            Phase(state: state, isStale: context.isStale)
            Clock(state: state).font(.system(size: 42, weight: .ultraLight)).monospacedDigit()
              .multilineTextAlignment(.trailing).lineLimit(1).minimumScaleFactor(0.6)
            Text("Round \(state.round)").font(.caption).foregroundStyle(Hue.faint)
          }
        }
        DynamicIslandExpandedRegion(.bottom) { Keys(state: state) }
      } compactLeading: {
        EclipseMark(state: state).frame(width: 26, height: 26)
      } compactTrailing: {
        Clock(state: state).font(.system(size: 14, weight: .semibold)).monospacedDigit()
          .foregroundStyle(state.colour).multilineTextAlignment(.trailing).frame(maxWidth: 52)
      } minimal: {
        EclipseMark(state: state).frame(width: 26, height: 26)
      }
      .widgetURL(Doorway.focus)
      .keylineTint(state.colour)
    }
  }
}

nonisolated extension FocusActivityAttributes.ContentState {
  var colour: Color {
    switch phase {
    case "short_break": Hue.lilac
    case "long_break": Hue.azure
    default: Hue.gold
    }
  }
}

/// The name of the phase, in its colour.
private struct Phase: View {
  let state: FocusActivityAttributes.ContentState
  let isStale: Bool
  var body: some View {
    Text(
      state.isPaused
        ? "Paused"
        : isStale ? (state.phase == "focus" ? "Break" : "Focus") : state.phaseName
    )
    .font(.system(.subheadline, weight: .semibold)).foregroundStyle(state.colour)
  }
}

private struct Keys: View {
  let state: FocusActivityAttributes.ContentState
  var body: some View {
    HStack(spacing: 10) {
      if state.isRunning {
        key("Pause", .pause, PauseFocusIntent())
      } else if state.isPaused {
        key("Resume", .play, ResumeFocusIntent())
      } else {
        key("Start", .play, StartFocusIntent())
      }
      key("Skip", .skip, SkipPhaseIntent())
    }
  }
  private func key(_ name: String, _ sign: Sign, _ intent: some AppIntent) -> some View {
    Button(intent: intent) {
      HStack(spacing: 7) {
        Glyph(sign, 15)
        Text(name).font(.system(.subheadline, weight: .semibold))
      }
      .frame(maxWidth: .infinity).frame(height: 38)
      .background(.white.opacity(0.14), in: .capsule)
    }
    .buttonStyle(.plain)
  }
}

private struct OnLockScreen: View {
  let state: FocusActivityAttributes.ContentState
  let isStale: Bool
  var body: some View {
    HStack(spacing: 16) {
      EclipseMark(state: state).frame(width: 84, height: 84)
      VStack(alignment: .leading, spacing: 0) {
        Phase(state: state, isStale: isStale)
        if !isStale {
          Clock(state: state).font(.system(size: 44, weight: .ultraLight)).monospacedDigit()
            .lineLimit(1).minimumScaleFactor(0.6)
        }
        Text("Round \(state.round)").font(.caption).foregroundStyle(Hue.faint)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      TimerKey(state: state, size: 50)
    }
    .foregroundStyle(Hue.text)
    .padding(14)
  }
}
