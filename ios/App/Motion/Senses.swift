import AVFoundation
import CoreHaptics
import Standards
import UIKit

/// What is heard: struck glass, a breath of air, one low drum.
nonisolated enum Sound: String, CaseIterable, Sendable {
  case tick, tap, open, close, travel, born, done, undo, del, step, day, goal, total, pause, resume
  case end, wrong, lost, back, spark, burst, lock, light
}

/// Short effects only. The silent switch keeps them quiet, and what somebody listens to goes on.
final class Sounds {
  static let shared = Sounds()
  /// The switch in Settings.
  var isOn = true

  private let engine = AVAudioEngine()
  private var players: [AVAudioPlayerNode] = []
  private var made: [Sound: AVAudioPCMBuffer] = [:]
  private var last: [Sound: Date] = [:]
  private var next = 0
  private var isReady = false
  private var rests: Task<Void, Never>?

  /// Makes all of them, away from the main thread. Called once; what is asked for before is not heard.
  func prepare() async {
    guard !isReady, !Standards.still else { return }
    isReady = true
    guard let format = AVAudioFormat(standardFormatWithSampleRate: Recipe.rate, channels: 1) else {
      return
    }
    for _ in 0..<6 {
      let player = AVAudioPlayerNode()
      engine.attach(player)
      guard (try? engine.connectNode(player, to: engine.mainMixerNode, format: format)) != nil
      else { continue }
      players.append(player)
    }
    // (The opening's two first: it is running.)
    for sound in [.spark, .burst] + Sound.allCases.filter({ $0 != .spark && $0 != .burst }) {
      let samples = await Self.samples(sound)
      let count = AVAudioFrameCount(samples.count)
      guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count),
        let room = buffer.floatChannelData?[0]
      else { continue }
      buffer.frameLength = count
      for (i, sample) in samples.enumerated() { room[i] = sample }
      made[sound] = buffer
    }
  }
  @concurrent private nonisolated static func samples(_ sound: Sound) async -> [Float] {
    Recipe.samples(sound)
  }

  func play(_ sound: Sound) {
    guard isOn, let buffer = made[sound], !players.isEmpty else { return }
    let now = Date()
    if let was = last[sound], now.timeIntervalSince(was) < 0.06 { return }
    last[sound] = now
    if !engine.isRunning {
      try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers)
      guard (try? engine.start()) != nil else { return }
    }
    let player = players[next]
    next = (next + 1) % players.count
    player.scheduleBuffer(buffer, at: nil, options: .interrupts)
    guard (try? player.playAudio()) != nil else { return }
    rests?.cancel()
    rests = Task {
      try? await Task.sleep(for: .seconds(2.5))
      if !Task.isCancelled { engine.pause() }
    }
  }
}

final class Haptics {
  enum Feel: CaseIterable { case tick, tap, thud, rise, success, warning, error }
  static let shared = Haptics()
  /// The switch in Settings.
  var isOn = true

  private var engine: CHHapticEngine?
  private var players: [Feel: any CHHapticPatternPlayer] = [:]

  /// How strong each beat is, 60 ms apart (0: a pause), and how sharp.
  private static func beats(_ feel: Feel) -> ([Float], Float) {
    switch feel {
    case .tick: ([0.35], 0.8)
    case .tap: ([0.6], 0.5)
    case .thud: ([1, 0.45, 0.2], 0.2)
    case .rise: ([0.2, 0.35, 0.5, 0.7, 0.95], 0.5)
    case .success: ([0.55, 0, 0.95], 0.5)
    case .warning: ([0.8, 0, 0.55], 0.5)
    case .error: ([0.9, 0.7, 0, 0.9], 0.5)
    }
  }

  private func start() -> Bool {
    if engine != nil { return true }
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics, let made = try? CHHapticEngine()
    else { return false }
    made.playsHapticsOnly = true
    made.isAutoShutdownEnabled = true
    // (iOS may end it at any time: the next touch makes another.)
    made.resetHandler = { @Sendable in Task { @MainActor in Haptics.shared.forget() } }
    engine = made
    return true
  }
  private func forget() {
    engine = nil
    players = [:]
  }

  func play(_ feel: Feel) {
    guard isOn, !Standards.still, start(), let engine else { return }
    do {
      try engine.start()
      let player: any CHHapticPatternPlayer
      if let was = players[feel] {
        player = was
      } else {
        let (beats, sharp) = Self.beats(feel)
        let events = beats.enumerated().filter { $0.element > 0 }.map { i, strong in
          CHHapticEvent(
            eventType: .hapticTransient,
            parameters: [
              CHHapticEventParameter(parameterID: .hapticIntensity, value: strong),
              CHHapticEventParameter(parameterID: .hapticSharpness, value: sharp),
            ], relativeTime: Double(i) * 0.06)
        }
        player = try engine.makePlayer(with: CHHapticPattern(events: events, parameters: []))
        players[feel] = player
      }
      try player.start(atTime: CHHapticTimeImmediate)
    } catch { forget() }
  }
}
