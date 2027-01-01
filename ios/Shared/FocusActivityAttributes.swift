import ActivityKit
import Foundation

/// The timer on the Lock Screen and in the Dynamic Island. The type's name and every field are the planner's, which
/// starts it and keeps it current by pushes: neither can be changed here.
nonisolated struct FocusActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// `running`, `paused`, `awaiting`, `idle`.
    var status: String
    /// `focus`, `short_break`, `long_break`.
    var phase: String
    var round: Int
    /// Seconds since 1970.
    var started_at: Int?
    var ends_at: Int?
    var remaining_ms: Int?
    var total_ms: Int?
    var version: Int

    var ends: Date? { ends_at.map { Date(timeIntervalSince1970: TimeInterval($0)) } }
    var starts: Date? {
      guard let ends, let total_ms else { return nil }
      return ends.addingTimeInterval(-TimeInterval(total_ms) / 1000)
    }
    var isRunning: Bool { status == "running" }
    var isPaused: Bool { status == "paused" }
    var phaseName: String {
      switch phase {
      case "short_break": "Short break"
      case "long_break": "Long break"
      default: "Focus"
      }
    }
  }
}
