import Foundation

/// How each sound is made, from three instruments.
nonisolated struct Recipe {
  static let rate = 48_000.0
  private var all: [Float] = []

  static func samples(_ sound: Sound) -> [Float] {
    var r = Recipe()
    r.make(sound)
    // at a loudness of 0.32, and what is louder is held
    return r.all.map { tanh($0 * 0.42) * 0.8 }
  }

  private mutating func room(_ end: Double) {
    let n = Int((end + 0.03) * Self.rate)
    if n > all.count { all += [Float](repeating: 0, count: n - all.count) }
  }
  /// One sine: up in 6 ms, then down to nothing.
  private mutating func tone(_ at: Double, _ f: Double, _ d: Double, _ g: Double, to: Double? = nil)
  {
    room(at + d)
    let n = Int(d * Self.rate)
    let first = Int(at * Self.rate)
    let rises = 0.006
    var phase = 0.0
    for i in 0..<n {
      let t = Double(i) / Self.rate
      let pitch = to.map { f * pow($0 / f, t / d) } ?? f
      phase += pitch / Self.rate
      let loud = t < rises ? g * t / rises : g * pow(0.0004 / g, (t - rises) / (d - rises))
      all[first + i] += Float(sin(2 * .pi * phase) * loud)
    }
  }
  private mutating func glass(_ at: Double, _ f: Double, _ d: Double = 0.7, _ g: Double = 0.16) {
    for (m, l) in [(1, 1), (2.76, 0.42), (5.4, 0.2), (8.9, 0.09)] where f * m < 20_000 {
      tone(at, f * m, d / m.squareRoot(), g * l)
    }
  }
  private mutating func drum(_ at: Double, _ f: Double, _ d: Double = 0.5, _ g: Double = 0.5) {
    tone(at, f * 1.7, d, g, to: f * 0.55)
  }
  /// White noise through a band that moves.
  private mutating func air(
    _ at: Double, _ d: Double, _ from: Double, _ to: Double, _ g: Double = 0.12, _ q: Double = 1.2
  ) {
    room(at + d)
    var noise = Chance(UInt32(from) &+ 17)
    let n = Int(d * Self.rate)
    let first = Int(at * Self.rate)
    var (x1, x2, y1, y2) = (0.0, 0.0, 0.0, 0.0)
    for i in 0..<n {
      let u = Double(i) / Double(n)
      let w = 2 * Double.pi * from * pow(to / from, u) / Self.rate
      let alpha = sin(w) / (2 * q)
      let x = noise.exact() * 2 - 1
      let y = (alpha * x - alpha * x2 + 2 * cos(w) * y1 - (1 - alpha) * y2) / (1 + alpha)
      (x2, x1, y2, y1) = (x1, x, y1, y)
      let loud = u < 0.4 ? 0.0004 + (g - 0.0004) * u / 0.4 : g * pow(0.0004 / g, (u - 0.4) / 0.6)
      all[first + i] += Float(y * loud)
    }
  }
  private mutating func scale(
    _ all: [Double], _ apart: Double, _ d: Double, _ g: Double, at: Double = 0
  ) {
    for (i, f) in all.enumerated() { glass(at + Double(i) * apart, f, d, g) }
  }

  private mutating func make(_ sound: Sound) {
    switch sound {
    case .tick: glass(0, 1980, 0.08, 0.05)
    case .tap: glass(0, 1320, 0.14, 0.07)
    case .open:
      air(0, 0.26, 500, 1800, 0.05)
      glass(0.05, 880, 0.3, 0.05)
    case .close: air(0, 0.22, 1500, 420, 0.05)
    case .travel: air(0, 0.6, 260, 1500, 0.08, 0.8)
    case .born:
      air(0, 0.45, 700, 2600, 0.05)
      glass(0.42, 1174, 0.8, 0.14)
      glass(0.5, 1760, 0.6, 0.08)
    case .done:
      glass(0, 1046, 0.35, 0.13)
      drum(0.3, 74, 0.55, 0.42)
      glass(0.31, 1568, 1, 0.15)
      glass(0.38, 2093, 0.8, 0.07)
    case .undo:
      glass(0, 1568, 0.3, 0.09)
      glass(0.09, 1046, 0.4, 0.1)
    case .del:
      air(0, 0.6, 1400, 130, 0.13)
      drum(0.52, 56, 0.4, 0.35)
    case .step: glass(0, 1174, 0.2, 0.09)
    case .day: scale([784, 988, 1174, 1568], 0.09, 0.9, 0.12)
    case .goal:
      drum(0, 48, 1.2, 0.7)
      scale([523, 659, 784, 1046, 1318], 0.06, 1.1, 0.12, at: 0.02)
    case .total:
      air(0, 0.7, 1700, 190, 0.1)
      drum(0.68, 42, 0.8, 0.6)
      glass(0.7, 392, 0.8, 0.16)
      glass(0.7, 588, 0.8, 0.08)
    case .pause:
      glass(0, 784, 0.4, 0.09)
      air(0, 0.3, 900, 350, 0.04)
    case .resume:
      glass(0, 588, 0.3, 0.08)
      glass(0.08, 784, 0.5, 0.1)
    case .end: scale([1046, 784, 588], 0.13, 1.1, 0.15)
    case .wrong:
      drum(0, 150, 0.14, 0.3)
      drum(0.13, 120, 0.18, 0.3)
    case .lost:
      glass(0, 660, 0.3, 0.08)
      glass(0.12, 495, 0.5, 0.08)
    case .back:
      glass(0, 660, 0.25, 0.08)
      glass(0.1, 990, 0.5, 0.1)
    case .spark:
      glass(0, 1760, 0.4, 0.07)
      glass(0.5, 1174, 0.6, 0.12)
      glass(0.66, 1760, 0.5, 0.08)
    case .burst:
      drum(0, 40, 1.1, 0.85)
      air(0, 1, 2200, 240, 0.15, 0.6)
      glass(0.95, 784, 0.5, 0.1)
    case .lock:
      drum(0, 62, 0.4, 0.5)
      glass(0.02, 494, 0.5, 0.09)
    case .light: scale([392, 588, 784, 1176], 0.12, 1.1, 0.12)
    }
  }
}
