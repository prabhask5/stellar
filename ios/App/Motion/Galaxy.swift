import Foundation

/// The galaxy, made once from a fixed seed: the web app's own generator. Every star keeps its orbit, and the
/// graphics card moves it.
///
///     orbit = (radius, how round, how it lies, where on it)
///     about = (how fast, height, age from 0 young to 1 old, size)
nonisolated struct Galaxy: Sendable {
  struct Layer: Sendable {
    var orbit: [V4] = []
    var about: [V4] = []
    var count: Int { orbit.count }
  }
  static let stars = 34_000
  static let speed: Float = 0.018
  private static let pitch = tan(13 * Double.pi / 180)

  var stars = Layer()
  var haze = Layer()
  var knots = Layer()
  var dust = Layer()
  var far = Layer()
  var web = Layer()
  /// Stars of the two great arms that something can happen at: radius, where, height.
  var bright: [V3] = []

  /// The angle of an arm's ridge.
  static func arm(_ a: Double) -> Double { log(max(a, 0.06) / 0.06) / pitch }
  static func arm(_ a: Float) -> Float { Float(arm(Double(a))) }

  static func make(_ count: Int = stars) -> Galaxy {
    var g = Galaxy()
    let speed = 0.018
    let turn = 2 * Double.pi
    func put(
      _ l: inout Layer, _ a: Double, _ round: Double, _ lies: Double, _ at: Double, _ fast: Double,
      _ height: Double, _ age: Double, _ size: Double
    ) {
      l.orbit.append(V4(Float(a), Float(round), Float(lies), Float(at)))
      l.about.append(V4(Float(fast), Float(height), Float(age), Float(size)))
    }
    for path in [\Galaxy.stars, \.haze] {
      g[keyPath: path].orbit.reserveCapacity(count)
      g[keyPath: path].about.reserveCapacity(count)
    }
    var r = Chance(20_261_125)
    var arms: [Int] = []
    var hot: [Int] = []
    var heart: [Int] = []
    func field(_ a: Double) -> Double { speed + 0.05 * exp(-a / 0.09) }

    for i in 0..<count {
      let kind = r.exact()
      let few = r.exact()
      var size = 0.0018 + 0.0034 * few * few * few
      if kind < 0.13 {
        let a = abs(r.gauss()) * 0.07 + 0.004
        let bar = r.exact() < 0.45
        let at = r.exact() * turn
        let height = r.gauss() * 0.035 * (bar ? 0.5 : 1)
        let age = 0.78 + 0.22 * r.exact()
        put(&g.stars, a, bar ? 0.38 : 0.85, 0.5, at, bar ? speed : field(a), height, age, size)
        heart.append(i)
        continue
      }
      let edge = 1 - exp(-1.1 / 0.32)
      let a = -0.32 * log(1 - r.exact() * edge) + 0.05
      let height = r.gauss() * (0.008 + 0.02 * exp(-a / 0.15))
      if kind < 0.74 {
        let pick = r.exact()
        let side = r.exact() < 0.5
        let great = pick < 0.8
        let arm = great ? (side ? 0 : Double.pi) : side ? Double.pi / 2 : -Double.pi / 2
        let off = (great ? 0.2 : 0.32) * (0.6 + 0.8 * a) * r.gauss()
        var age = 0.3 + 0.45 * r.exact()
        let ridge = great && abs(off) < 0.12 && a > 0.18
        if ridge, r.exact() < 0.35 {
          age = 0.04 + 0.2 * r.exact()
          size *= 1.6
        }
        put(&g.stars, a, 1, 0, Self.arm(a) + arm + off, speed, height, age, size)
        if ridge {
          arms.append(i)
          if abs(off) < 0.07, a > 0.22, a < 0.95 { hot.append(i) }
        }
      } else {
        let at = r.exact() * turn
        put(&g.stars, a, 1, 0, at, field(a), height, 0.4 + 0.45 * r.exact(), size)
      }
    }
    func star(_ i: Int) -> (o: SIMD4<Double>, p: SIMD4<Double>) {
      (SIMD4<Double>(g.stars.orbit[i]), SIMD4<Double>(g.stars.about[i]))
    }
    // where stars are born
    let n = Double(count)
    for _ in 0..<Int((n * 0.012).rounded(.up)) {
      let s = star(hot[Int(r.exact() * min(Double(hot.count), n * 0.0025))])
      let a = s.o.x * (1 + r.gauss() * 0.03)
      let at = s.o.w + r.gauss() * 0.06
      let big = r.exact()
      put(&g.knots, a, 1, 0, at, speed, s.p.y * 0.5, 1, 0.01 + 0.028 * big * big)
    }
    // starlight one can't tell apart
    for _ in 0..<Int((n * 0.1).rounded(.up)) {
      let u = r.exact()
      let from = u < 0.68 ? arms : u < 0.82 ? heart : []
      let pick = r.exact()
      let s = star(from.isEmpty ? Int(pick * n) : from[Int(pick * Double(from.count))])
      let a = s.o.x * (1 + r.gauss() * 0.01)
      let at = s.o.w + r.gauss() * 0.02
      put(&g.haze, a, s.o.y, s.o.z, at, s.p.x, s.p.y, s.p.z, 0.022 + 0.028 * r.exact())
    }
    // dust on the inner side of the arms
    let seeds = Int((n * 0.02).rounded())
    var lanes: [(Double, Double)] = []
    for _ in 0..<seeds {
      let a = 0.1 + 0.85 * pow(r.exact(), 0.8)
      let arm = r.exact() < 0.5 ? 0 : Double.pi
      lanes.append((a, Self.arm(a) + arm - (0.07 + 0.05 * a) + r.gauss() * 0.06))
    }
    for _ in 0..<Int((n * 0.075).rounded(.up)) {
      let (a, at) = lanes[Int(r.exact() * Double(seeds))]
      let b = a * (1 + r.gauss() * 0.012)
      let where_ = at + r.gauss() * 0.025
      let height = r.gauss() * 0.005
      put(&g.dust, b, 1, 0, where_, speed, height, 1, 0.02 + 0.04 * r.exact())
    }
    g.bright = hot.prefix(600).map { i in
      V3(g.stars.orbit[i].x, g.stars.orbit[i].w, g.stars.about[i].y)
    }

    var f = Chance(7)
    for _ in 0..<3600 {
      let y = f.exact() * 2 - 1
      let radius = (1 - y * y).squareRoot() * 60
      let at = f.exact() * turn
      let age = 0.3 + 0.4 * f.exact()
      let big = f.exact()
      put(&g.far, radius, 1, 0, at, 0, y * 60, age, 0.11 + 0.24 * big * big)
    }

    var w = Chance(99)
    typealias D3 = SIMD3<Double>
    var nodes: [D3] = []
    for _ in 0..<60 {
      let x = w.gauss() * 22
      let y = w.gauss() * 15
      nodes.append(D3(x, y, w.gauss() * 22))
    }
    for _ in 0..<9000 {
      let a = nodes[Int(w.exact() * 60)]
      var b = nodes[0]
      var near = 1e9
      _ = w.exact()
      for _ in 0..<4 {
        let d = nodes[Int(w.exact() * 60)]
        let way = d - a
        let l = (way * way).sum().squareRoot()
        if l < near, l > 0.1 {
          near = l
          b = d
        }
      }
      let u = pow(w.exact(), 1.4)
      let loose = 0.25 + 0.9 * sin(Double.pi * u)
      let x = w.gauss() * loose
      let y = w.gauss() * loose
      let p = a + (b - a) * u + D3(x, y, w.gauss() * loose)
      let age = w.exact() < 0.6 ? 0.12 : 0.8
      let big = w.exact()
      let radius = (p.x * p.x + p.z * p.z).squareRoot()
      put(&g.web, radius, 1, 0, atan2(p.z, p.x), 0, p.y, age, 0.07 + 0.2 * big * big * big)
    }
    return g
  }
}
