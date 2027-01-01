import Foundation
import Standards

/// Ways into the app from outside it: a widget, a control, Siri, the icon that is held. They leave where to go in the
/// store that all parts share, and the app goes there as it comes into sight, without its opening.
nonisolated enum Doorway {
  static let newTask = URL(string: "stellar://new-task")!
  static let universe = URL(string: "stellar://universe")!
  static let tasks = URL(string: "stellar://tasks")!
  static let goals = URL(string: "stellar://goals")!
  static let routines = URL(string: "stellar://routines")!
  static let focus = URL(string: "stellar://focus")!

  private static let key = "doorway"
  static let opened = Notification.Name("stellar.doorway")

  private struct Left: Codable {
    let to: URL
    let at: Date
  }
  static func leave(_ to: URL) {
    Standards.shared.set(Left(to: to, at: Date()), for: key)
    NotificationCenter.default.post(name: opened, object: nil)
  }
  /// Once. What was left longer ago than a moment was for an app that never came.
  static func take() -> URL? {
    guard let left = Standards.shared.value(Left.self, for: key) else { return nil }
    Standards.shared.set(nil, for: key)
    return Date().timeIntervalSince(left.at) < 20 ? left.to : nil
  }
}
