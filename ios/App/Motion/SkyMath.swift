import Foundation

// Small mathematics for the sky. No picture, no phone: this is the same on every machine.

typealias V3 = SIMD3<Float>
typealias V4 = SIMD4<Float>

nonisolated enum Ease {
  static let turn = Float.pi * 2
  static func held(_ x: Float) -> Float { min(1, max(0, x)) }
  static func part(_ t: Float, _ from: Float, _ to: Float) -> Float {
    held((t - from) / (to - from))
  }
  static func out(_ t: Float) -> Float {
    let r = 1 - held(t)
    return 1 - r * r * r
  }
  static func into(_ t: Float) -> Float {
    let x = held(t)
    return x * x * x
  }
  static func both(_ t: Float) -> Float {
    let x = held(t)
    if x < 0.5 { return 4 * x * x * x }
    let r = 2 - 2 * x
    return 1 - r * r * r / 2
  }
  static func bell(_ t: Float) -> Float { sin(Float.pi * held(t)) }
  static func mix(_ a: Float, _ b: Float, _ t: Float) -> Float { a + (b - a) * t }
  static func mix(_ a: V3, _ b: V3, _ t: Float) -> V3 { a + (b - a) * t }
  /// How far a blast has come: fast at once, slower with all it sweeps up.
  static func blast(_ t: Float) -> Float { pow(held(t), 0.4) }
  /// How far something has turned that falls in and keeps its swing.
  static func swing(_ left: Float, _ by: Float) -> Float { by * (1 / (left + 0.13) - 1 / 1.13) }
}

/// mulberry32: the same sky on every phone.
nonisolated struct Chance {
  private var state: UInt32
  init(_ seed: UInt32) { state = seed }
  mutating func next() -> Float { Float(exact()) }
  mutating func exact() -> Double {
    state = state &+ 0x6D2B_79F5
    var t = (state ^ (state >> 15)) &* (state | 1)
    t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
    return Double(t ^ (t >> 14)) / 4_294_967_296
  }
  mutating func gauss() -> Double {
    let a = exact()
    let b = exact()
    return (-2 * log(a == 0 ? 1e-9 : a)).squareRoot() * cos(2 * Double.pi * b)
  }
}

nonisolated extension SIMD3 where Scalar == Float {
  func dot(_ o: V3) -> Float { (self * o).sum() }
  var length: Float { dot(self).squareRoot() }
  var unit: V3 { self / Swift.max(1e-9, length) }
  func cross(_ o: V3) -> V3 {
    V3(y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x)
  }
}

/// Four columns, laid out as Metal's float4x4.
nonisolated struct M4: Sendable {
  var x = V4(1, 0, 0, 0)
  var y = V4(0, 1, 0, 0)
  var z = V4(0, 0, 1, 0)
  var w = V4(0, 0, 0, 1)

  static func * (a: M4, v: V4) -> V4 { a.x * v.x + a.y * v.y + a.z * v.z + a.w * v.w }
  static func * (a: M4, b: M4) -> M4 { M4(x: a * b.x, y: a * b.y, z: a * b.z, w: a * b.w) }

  static func scale(_ s: Float) -> M4 {
    M4(x: V4(s, 0, 0, 0), y: V4(0, s, 0, 0), z: V4(0, 0, s, 0))
  }
  static func move(_ p: V3) -> M4 { M4(w: V4(p, 1)) }
  static func aboutX(_ a: Float) -> M4 {
    M4(y: V4(0, cos(a), sin(a), 0), z: V4(0, -sin(a), cos(a), 0))
  }
  static func aboutY(_ a: Float) -> M4 {
    M4(x: V4(cos(a), 0, -sin(a), 0), z: V4(sin(a), 0, cos(a), 0))
  }
  static func aboutZ(_ a: Float) -> M4 {
    M4(x: V4(cos(a), sin(a), 0, 0), y: V4(-sin(a), cos(a), 0, 0))
  }
}

/// The sky's colours, as light: linear.
nonisolated enum Glow {
  static let sky = light(0xA9CBFF)
  static let lilac = light(0xC3B2FF)
  static let rose = light(0xFFB3C8)
  static let sea = light(0xA8ECD9)
  static let sun = light(0xFFD9A0)
  static let cream = light(0xFFF4DC)
  static let ember = light(0xFF7A55)
  static let gold = light(0xFFD98F)
  static let knot = light(0xFF6F9C)
  static let white = V3(1, 1, 1)
  static let devices: [V3] = [
    0xFFD98F, 0xA4E6C8, 0xF3B0C8, 0xA3D3FF, 0xB9ADFF, 0xFFC39C, 0xE6EFA0, 0x93DFE6,
  ].map(light)
  static let angles: [Float] = [0.45, 2.75, 4.65, 1.6, 3.7, 5.55, 0.98, 2.15]
  /// Light, middle and dark of the six kinds of planets.
  static let planets: [(V3, V3, V3)] = [
    (0xFFF0CF, 0xF2C98A, 0xB98352), (0xECE6FF, 0xB3A4F2, 0x6A58B8),
    (0xFFE4EC, 0xEFAAC2, 0xA8607F), (0xE2F2FF, 0x9CC8F5, 0x4F79B8),
    (0xE4FFF3, 0xA4E6C8, 0x4D937A), (0xFFE9D8, 0xFFC39C, 0xB4705A),
  ].map { (light($0.0), light($0.1), light($0.2)) }

  static func light(_ hex: UInt32) -> V3 {
    func one(_ v: UInt32) -> Float {
      let c = Float(v & 255) / 255
      return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }
    return V3(one(hex >> 16), one(hex >> 8), one(hex))
  }
}
