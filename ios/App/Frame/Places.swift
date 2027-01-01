import Foundation

/// Where one can be.
enum Place: Hashable, Codable {
  case universe, tasks, goals, routines, focus
  case settings(Setting)
  /// A link to something that was deleted.
  case gone

  enum Setting: String, Hashable, Codable, CaseIterable {
    case list, sky, general, notifications, feel, lock, newPasscode, faceOffer, passcode, devices
    case tokens, `extension`, connection, kept, data, quotes, about
  }
  var tab: Tab? {
    switch self {
    case .universe: .universe
    case .tasks: .tasks
    case .goals: .goals
    case .routines: .routines
    case .focus: .focus
    case .settings, .gone: nil
    }
  }
}

enum Tab: String, CaseIterable, Identifiable {
  case universe, tasks, goals, routines, focus
  var id: Self { self }
  var place: Place {
    switch self {
    case .universe: .universe
    case .tasks: .tasks
    case .goals: .goals
    case .routines: .routines
    case .focus: .focus
    }
  }
  var name: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
  var sign: Sign {
    switch self {
    case .universe: .universe
    case .tasks: .tasks
    case .goals: .goals
    case .routines: .routines
    case .focus: .focus
    }
  }
}

/// The ways in from outside: `stellar://tasks`, `stellar://new-task`, `stellar://focus`.
enum Way {
  static func place(_ link: URL) -> Place? {
    let name = link.scheme == "stellar" ? link.host() : link.pathComponents.dropFirst().first
    return switch name {
    case nil, "", "universe": .universe
    case "tasks": .tasks
    case "goals": .goals
    case "routines": .routines
    case "focus": .focus
    case "settings": .settings(.list)
    default: nil
    }
  }
}
