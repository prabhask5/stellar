import Foundation

/// The bodies of the icon's mark, as triangles: place, normal, and how far along the ring.
nonisolated struct Solid {
  private(set) var all: [Float] = []

  private struct Corner {
    var at: V3
    var normal: V3
    var along: Float = 0
  }
  private mutating func put(_ c: Corner) {
    all += [c.at.x, c.at.y, c.at.z, c.normal.x, c.normal.y, c.normal.z, c.along]
  }
  private mutating func net(_ rows: [[Corner]]) {
    for (a, b) in zip(rows, rows.dropFirst()) {
      for i in 0..<(a.count - 1) {
        for c in [a[i], b[i], a[i + 1], a[i + 1], b[i], b[i + 1]] { put(c) }
      }
    }
  }

  static func ball(_ r: Float) -> Solid {
    var s = Solid()
    s.net(
      (0...16).map { i in
        let a = Float(i) / 16 * .pi
        return (0...24).map { k in
          let b = Float(k) / 24 * Ease.turn
          let n = V3(sin(a) * cos(b), cos(a), sin(a) * sin(b))
          return Corner(at: n * r, normal: n)
        }
      })
    return s
  }
  static var ring: Solid {
    var s = Solid()
    s.net(
      (0...12).map { i in
        let a = Float(i) / 12 * Ease.turn
        return (0...160).map { k in
          let b = Float(k) / 160 * Ease.turn
          let out = V3(cos(b), sin(b), 0)
          let n = out * cos(a) + V3(0, 0, sin(a))
          return Corner(at: out * 2.2 + n * 0.1, normal: n, along: Float(k) / 160)
        }
      })
    return s
  }
  /// The star of four points, drawn out to 0.16, with rounded edges.
  static var star: Solid {
    var line: [(SIMD2<Float>, SIMD2<Float>)] = []
    let n = 22
    for quarter in 0..<4 {
      let a = Float(quarter) * .pi / 2
      func turned(_ p: SIMD2<Float>) -> SIMD2<Float> {
        SIMD2(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a))
      }
      let p: [SIMD2<Float>] = [[0, -1.64], [0.13, -0.56], [0.56, -0.13], [1.64, 0]]
      for i in 0...n {
        let t = Float(i) / Float(n)
        let w = 1 - t
        let at0 = p[0] * (w * w * w) + p[1] * (3 * w * w * t)
        let at = at0 + p[2] * (3 * w * t * t) + p[3] * (t * t * t)
        let way0 = (p[1] - p[0]) * (w * w) + (p[2] - p[1]) * (2 * w * t)
        let way = way0 + (p[3] - p[2]) * (t * t)
        let l = (way * way).sum().squareRoot()
        line.append((turned(at), turned(SIMD2(way.y, -way.x) / max(1e-6, l))))
      }
    }
    if let first = line.first { line.append(first) }
    var s = Solid()
    let rounds = 5
    let inner: Float = 0.74
    var rows: [[Corner]] = []
    for side in [Float(1), -1] {
      let steps = side > 0 ? Array(0...rounds) : Array((0...rounds).reversed())
      for k in steps {
        let a = Float(k) / Float(rounds) * .pi / 2
        let z = side * (0.08 + 0.2 * cos(a))
        // (It grows towards its edge, which is the icon's: the points stay sharp.)
        let wide = inner + (1 - inner) * sin(a)
        rows.append(
          line.map { p, out in
            Corner(
              at: V3(p.x * wide, p.y * wide, z),
              normal: V3(out.x * sin(a), out.y * sin(a), side * max(0.15, cos(a))).unit)
          })
      }
    }
    s.net(rows)
    for side in [Float(1), -1] {
      let normal = V3(0, 0, side)
      for (a, b) in zip(line, line.dropFirst()) {
        for p in [SIMD2<Float>(), a.0, b.0] {
          s.put(Corner(at: V3(p.x * inner, p.y * inner, side * 0.28), normal: normal))
        }
      }
    }
    return s
  }
}
