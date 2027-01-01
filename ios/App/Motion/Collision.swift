import Foundation

/// Two galaxies fall together by gravity. Two haloes pull, and what a core drags along brakes it. The stars
/// themselves fall in both pulls on the graphics card (Sky.metal); here are the two cores, in ours as the place
/// one looks from.
nonisolated struct Collision {
  /// How strongly a halo pulls: speed squared, its soft middle, how far it reaches.
  static let haloes = (ours: V3(1.5, 0.1, 1.3), other: V3(0.75, 0.07, 0.8))
  static let size: Float = 0.55
  static let start = V3(0.2, -0.24, -3.05)
  static let merges: Float = 6.4
  static let lands: Float = 7.8
  static let length: Double = 11
  private static let step: Float = 1 / 240
  private static let speed: V3 = {
    let a = start.unit
    let b = V3(-0.42, 1, 0.36).cross(a).unit
    return b * 0.306 - a * 0.98
  }()
  /// How the other disk lies.
  static let lies: (V3, V3, V3) = {
    let n = V3(0.3, 0.8, 0.52).unit
    let u = V3(0, 1, 0).cross(n).unit
    return (u, n, n.cross(u))
  }()

  private(set) var core = start
  private(set) var since: Float = 0
  /// How much time the stars have still to fall.
  var owed: Float = 0
  private var v = speed
  private var rest: Float = 0
  private(set) var falls = (ours: V3(), other: V3())
  /// How brightly new stars burn; how much of the other one is left; how much of it stands where it always does.
  private(set) var born: Float = 0
  private(set) var light: Float = 0
  private(set) var stands: Float = 1

  init() { write() }

  private static func pull(_ h: V3, _ r2: Float) -> Float {
    h.x / ((r2 + h.y * h.y) * (1 + r2 / (h.z * h.z)).squareRoot())
  }

  mutating func move(_ dt: Float) {
    rest += dt
    let h0 = Self.step
    while rest >= h0 {
      rest -= h0
      let t = since
      since += h0
      if t < Self.lands { owed += h0 * Ease.both((t - 0.2) / 2.2) }
      if t >= Self.merges {
        core *= 1 - h0 * 8
        continue
      }
      let h = h0 * Ease.held(t / 0.8)
      let r2 = core.dot(core)
      let b = Self.pull(Self.haloes.ours, r2) + Self.pull(Self.haloes.other, r2)
      let k = 0.1225 / (r2 + 0.09)
      v -= (core * b + v * k) * h
      core += v * h
    }
    write()
  }

  private mutating func write() {
    let t = since
    let r2 = core.dot(core)
    falls.ours = core * Self.pull(Self.haloes.other, r2)
    falls.other = core * -Self.pull(Self.haloes.ours, r2)
    let after = max(0, t - Self.merges)
    let pulls = (0.3 / (r2 + 0.3)) * Ease.held(t / 1.2) * exp(-after * 1.5)
    born = t < Self.merges ? Ease.held((pulls - 0.25) * 1.5) : exp(-after * 0.8)
    light = Ease.held(t / 0.7) * (1 - Ease.both((after - 0.6) / 3.2))
    stands = max(1 - Ease.held(t / 0.7), Ease.held((t - 8.5) / 2.5))
  }
}
