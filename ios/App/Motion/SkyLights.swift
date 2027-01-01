import SwiftUI

nonisolated extension V3 {
  /// The colour on the screen of a light.
  var colour: Color { Color(.sRGBLinear, red: Double(x), green: Double(y), blue: Double(z)) }
}

/// What flies over the glass: a spark from the finger into the sky, and the wave that comes back through the page.
struct SkyLights: View {
  let sky: Sky

  var body: some View {
    let isEmpty = sky.sparks.isEmpty && sky.rings.isEmpty
    TimelineView(.animation(paused: isEmpty)) { now in
      Canvas { context, _ in
        guard !isEmpty else { return }
        context.blendMode = .plusLighter
        for ring in sky.rings { Self.draw(ring, now.date, context) }
        for spark in sky.sparks { Self.draw(spark, now.date, context) }
      }
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private static let wide = UnitCurve.bezier(
    startControlPoint: UnitPoint(x: 0.15, y: 0.6), endControlPoint: UnitPoint(x: 0.4, y: 1))
  private static let falls = UnitCurve.bezier(
    startControlPoint: UnitPoint(x: 0.5, y: 0.1), endControlPoint: UnitPoint(x: 0.9, y: 0.6))

  private static func draw(_ ring: Sky.Ring, _ now: Date, _ context: GraphicsContext) {
    let t = now.timeIntervalSince(ring.began) / 0.9
    guard t >= 0, t < 1 else { return }
    let u = wide.value(at: t)
    let most = 0.7 * min(1.3, ring.strength)
    let light = most * (u < 0.12 ? u / 0.12 : 1 - (u - 0.12) / 0.88)
    let r = 100 * (0.15 + (7 * ring.strength.squareRoot() - 0.15) * u)
    let colour = ring.colour.colour
    context.fill(
      Path(
        ellipseIn: CGRect(x: ring.at.x - r, y: ring.at.y - r, width: 2 * r, height: 2 * r)),
      with: .radialGradient(
        Gradient(stops: [
          .init(color: colour.opacity(0), location: 0.62),
          .init(color: colour.opacity(0.5 * light), location: 0.8),
          .init(color: colour.opacity(0), location: 1),
        ]), center: ring.at, startRadius: 0, endRadius: r))
  }

  private static func draw(_ spark: Sky.Spark, _ now: Date, _ context: GraphicsContext) {
    let t = now.timeIntervalSince(spark.began) / 0.3
    guard t >= 0, t < 1 else { return }
    let u = falls.value(at: t)
    let w = 1 - u
    let (a, b) = (spark.from, spark.to)
    let m = CGPoint(x: (a.x + b.x) / 2 + (b.y - a.y) * 0.18, y: (a.y + b.y) / 2 - 60)
    let at = CGPoint(
      x: w * w * a.x + 2 * w * u * m.x + u * u * b.x,
      y: w * w * a.y + 2 * w * u * m.y + u * u * b.y)
    let r = 9 * (1.15 - 0.5 * u)
    context.fill(
      Path(ellipseIn: CGRect(x: at.x - r, y: at.y - r, width: 2 * r, height: 2 * r)),
      with: .radialGradient(
        Gradient(stops: [
          .init(color: .white, location: 0.18),
          .init(color: spark.colour.colour, location: 0.4),
          .init(color: spark.colour.colour.opacity(0), location: 0.7),
        ]), center: at, startRadius: 0, endRadius: r))
  }
}
