import Foundation

/// The opening: the icon's star is lit, bursts, and what it throws out winds up into one's own galaxy. Every
/// moment follows from the time alone, in milliseconds.
nonisolated enum Film {
  static let length: Float = 2600
  /// The page begins to come.
  static let page: Float = 1880
  static let burst: Float = 1270

  struct Scene {
    var pose: SkyEngine.Pose
    var reveal: Float
    var wind: Float
    var gas: Float
    var roll: Float
    var ground: Float
    var heart: Float
    var flash: Float
    var warp: Float
    var neighbours: Float
  }

  /// Where one looks from. `goal` is the place of the page it ends on.
  static func scene(_ ms: Float, goal: SkyEngine.Pose) -> Scene {
    typealias E = Ease
    let after = ms >= burst
    let blow = E.part(ms, burst, 2350)
    var p = goal
    if after {
      let o = E.out(E.part(ms, burst, 2450))
      let b = E.both(E.part(ms, burst, 2450))
      let far = E.mix(0.5, exp(goal.a.z), o)
      let at = goal.target * b
      p.a = V4(
        goal.a.x - 2.3 * (1 - E.both(E.part(ms, burst, 2500))), E.mix(1.25, goal.a.y, b), log(far),
        at.x)
      let s = E.both(E.part(ms, 1700, 2500))
      p.b = V4(at.y, at.z, E.mix(0.5, goal.b.z, s), E.mix(0.46, goal.b.w, s))
      p.exposure = E.mix(1, goal.exposure, s)
    } else {
      p.a = V4(0, 0, log(E.mix(14.5, 12.6, E.both(E.part(ms, 250, 1200)))), 0)
      p.b = V4(0, 0, 0.5, 0.46)
      p.exposure = 1
    }
    let since = ms - burst
    return Scene(
      pose: p, reveal: after ? 9 : 0,
      wind: after ? E.out(blow) * 1.02 + (blow >= 1 ? 1 : 0) : 0,
      gas: E.mix(0.18, 1, E.part(ms, burst, 1900)) * E.held(ms / 60),
      roll: after ? 0.5 * (1 - E.out(E.part(ms, burst, 2400))) : 0,
      ground: 1 - E.held(ms / 240), heart: after ? 1.9 * exp(-since / 260) : -0.62,
      flash: after ? 1.1 * exp(-since / 110) : 0, warp: E.bell(E.part(ms, burst, 2000)) * 0.9,
      neighbours: E.part(ms, 1700, 2400))
  }

  /// The points of light of this moment, and the mark while it stands.
  static func write(_ ms: Float, _ sky: SkyEngine) -> SkyMark? {
    ms < burst ? spark(ms, sky) : blast(ms, sky)
  }

  private static func spark(_ ms: Float, _ sky: SkyEngine) -> SkyMark? {
    typealias E = Ease
    let falls = E.into(E.part(ms, 980, burst))
    let lit = E.out(E.part(ms, 40, 240))
    sky.put(
      V3(), Glow.sun, (1.2 + 0.5 * E.part(ms, 240, 600)) * lit * (1 + 5 * falls),
      E.mix(0.16, 1.25, E.part(ms, 240, 700)) * (1 - 0.7 * falls))
    sky.put(
      V3(), Glow.white, 2.2 * lit * (1 - 0.7 * E.part(ms, 240, 500) + 2 * falls),
      0.18 + 0.3 * falls)
    for i in 0..<260 {
      let n = Float(i)
      let r0 = 3.4 * ((n + 0.5) / 260).squareRoot() + 0.7
      let q = E.into(E.part(ms, 820 + Float(i % 40) * 3, burst))
      let r = r0 * (1 - q) * 1.2
      let a = n * 2.399 + q * 4
      let k = E.part(ms, 360 + r0 * 90, 700 + r0 * 90)
      sky.put(
        V3(cos(a) * r, sin(a) * r, sin(n * 7.1) * 2 * (1 - q)),
        i % 3 == 0 ? Glow.sun : Glow.lilac, k * (0.35 + 0.12 * Float(i % 5)) * (1 + 3 * q),
        0.014 + 0.007 * Float(i % 4))
    }
    let wide = E.part(ms, 330, 760)
    if wide > 0, wide < 1 {
      let r = 3.6 * E.out(wide)
      for i in 0..<420 {
        let a = Float(i) / 420 * E.turn
        sky.put(V3(cos(a) * r, sin(a) * r, 0), Glow.cream, 0.45 * (1 - wide), 0.09)
      }
    }
    let breath = sin(Float.pi * E.part(ms, 820, 1000))
    for k in 0..<4 {
      let long =
        (k % 2 == 1 ? 1.6 : 2.6) * E.out(E.part(ms, 320, 760)) * (1 - falls) * (1 + 0.25 * breath)
      guard long > 0.05 else { continue }
      let a = Float(k) * .pi / 2
      for i in 20..<120 {
        let u = Float(i) / 120
        sky.put(
          V3(cos(a) * long * u * 1.5, sin(a) * long * u * 1.5, -0.4), Glow.sun,
          0.42 * pow(1 - u, 1.6), 0.14 * (1 - u) + 0.02)
      }
    }
    return ms > 200 ? mark(ms, falls, breath) : nil
  }

  private static func mark(_ ms: Float, _ falls: Float, _ breath: Float) -> SkyMark {
    typealias E = Ease
    let x = E.part(ms, 240, 680) - 1
    let pop = max(0.02, 1 + 2.9 * x * x * x + 1.9 * x * x)
    let lean = 0.384 * E.out(E.part(ms, 300, 900))
    let turn = -0.9 * (1 - E.out(E.part(ms, 240, 900))) + falls * 2.6
    let whole = M4.aboutY(turn) * M4.aboutZ(lean) * M4.scale(E.mix(1, 0.04, falls))
    let flat: Float = 82 / 220
    let high = (1 - flat * flat).squareRoot()
    let at = E.mix(-4.4, 0.09, E.out(E.part(ms, 430, 1040)))
    let k = max(0.001, E.out(E.part(ms, 440, 640)))
    func moon(_ a: Float) -> M4 {
      whole * M4.move(V3(cos(a) * 2.2, sin(a) * 2.2 * flat, -sin(a) * 2.2 * high)) * M4.scale(k)
    }
    var m = SkyMark()
    m.star = whole * M4.aboutZ((1 - pop) * 1.6 - lean) * M4.scale(pop)
    m.ring = whole * M4.aboutX(-acos(flat))
    m.moon = moon(at)
    m.small = moon(at + 3.05)
    m.drawn = E.both(E.part(ms, 430, 900))
    m.gain = 0.95 + 0.35 * breath + 3.5 * falls
    m.hasMoons = ms > 440
    return m
  }

  private static func blast(_ ms: Float, _ sky: SkyEngine) -> SkyMark? {
    typealias E = Ease
    let u = E.part(ms, burst, 2100)
    if u < 1 {
      let (o, l) = (3.6 * E.out(u), 1.6 * pow(1 - u, 1.5))
      for i in 0..<520 {
        let n = Float(i)
        let a = n * 2.399
        let y = (n * 0.618).truncatingRemainder(dividingBy: 1) * 2 - 1
        let h = (1 - y * y).squareRoot()
        let r = o * (0.5 + 0.5 * (n * 0.371).truncatingRemainder(dividingBy: 1))
        sky.put(V3(h * cos(a) * r, y * r * 0.8, h * sin(a) * r), SkyEngine.four(i), l, 0.022)
      }
    }
    for q in 0..<2 {
      let from = 1290 + Float(q) * 140
      let w = E.part(ms, from, from + 960)
      guard w > 0, w < 1 else { continue }
      let r = 2 * E.out(w)
      for i in 0..<520 {
        let a = Float(i) / 520 * E.turn
        sky.put(
          V3(cos(a) * r, 0, sin(a) * r), q == 0 ? Glow.cream : Glow.rose, 0.34 * (1 - w), 0.045)
      }
    }
    return nil
  }
}
