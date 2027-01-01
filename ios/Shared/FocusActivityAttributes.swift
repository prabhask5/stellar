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
    /// Seconds since 1970; what is left and the whole are in milliseconds.
    var startedAt: Int?
    var endsAt: Int?
    var remaining: Int?
    var total: Int?
    var version: Int

    enum CodingKeys: String, CodingKey {
      case status, phase, round, version
      case startedAt = "started_at"
      case endsAt = "ends_at"
      case remaining = "remaining_ms"
      case total = "total_ms"
    }

    var ends: Date? { endsAt.map { Date(timeIntervalSince1970: TimeInterval($0)) } }
    var starts: Date? {
      guard let ends, let total else { return nil }
      return ends.addingTimeInterval(-TimeInterval(total) / 1000)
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
