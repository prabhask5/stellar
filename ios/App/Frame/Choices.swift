import Foundation
import Observation

/// What is this iPhone's alone, and not the planner's.
@MainActor @Observable final class Choices {
  var sound: Bool {
    didSet {
      keep(sound, "sound")
      Sounds.shared.isOn = sound
    }
  }
  var haptics: Bool {
    didSet {
      keep(haptics, "haptics")
      Haptics.shared.isOn = haptics
    }
  }
  /// The lightest sky, whatever the planner says.
  var savesBattery: Bool { didSet { keep(savesBattery, "savesBattery") } }
  /// Notifications were switched on here.
  var rings: Bool { didSet { keep(rings, "rings") } }
  /// The timer on the Lock Screen and in the Dynamic Island.
  var showsTimer: Bool { didSet { keep(showsTimer, "showsTimer") } }
  /// iOS was asked about notifications: once.
  var wasAsked: Bool { didSet { keep(wasAsked, "wasAsked") } }

  @ObservationIgnored private let kept: UserDefaults?
  init(in kept: UserDefaults? = .standard) {
    self.kept = kept
    func had(_ key: String, _ other: Bool) -> Bool { kept?.object(forKey: key) as? Bool ?? other }
    sound = had("sound", true)
    haptics = had("haptics", true)
    savesBattery = had("savesBattery", false)
    rings = had("rings", false)
    showsTimer = had("showsTimer", true)
    wasAsked = had("wasAsked", false)
    Sounds.shared.isOn = sound
    Haptics.shared.isOn = haptics
  }
  private func keep(_ value: Bool, _ key: String) { kept?.set(value, forKey: key) }
}
