import SwiftUI

/// The timer's eclipse as a plain drawing, for widgets, the Live Activity and the Lock Screen: a moon before its sun.
/// The corona is lit for what is left. It can be read in one colour, too.
nonisolated struct Eclipse: View {
  /// `focus`, `short_break` or `long_break`.
  var phase: String
  var isRunning: Bool
  var isPaused: Bool
  /// From 1 to 0.
  var left: Double

  private var colour: Color {
    switch phase {
    case "short_break": Hue.lilac
    case "long_break": Hue.azure
    default: Color(hex: 0xFFCF80)
    }
  }
  /// Where the sun stands behind the moon, in the moon's radius, x to the right and y upwards.
  private var bite: CGPoint {
    if isRunning { return phase == "focus" ? .zero : CGPoint(x: 0.3, y: 0.38) }
    return isPaused ? CGPoint(x: 0.2, y: 0.15) : CGPoint(x: -0.17, y: 0.15)
  }

  var body: some View {
    Canvas { context, size in
      let middle = CGPoint(x: size.width / 2, y: size.height / 2)
      let half = min(size.width, size.height) / 2
      let r = half * 0.66
      func round(_ at: CGPoint, _ r: Double) -> Path {
        Path(ellipseIn: CGRect(x: at.x - r, y: at.y - r, width: 2 * r, height: 2 * r))
      }
      let part = isRunning || isPaused ? min(1, max(0, left)) : 1
      let light = isRunning ? 1.0 : 0.6
      // what shines is drawn round a hole: in one colour the moon is the ground
      var outside = Path(CGRect(origin: .zero, size: size))
      outside.addPath(round(middle, r))
      var sky = context
      sky.clip(to: outside, style: FillStyle(eoFill: true))

      sky.fill(
        round(middle, half),
        with: .radialGradient(
          Gradient(colors: [colour.opacity(0.3 * light), colour.opacity(0)]), center: middle,
          startRadius: r, endRadius: half))
      if part > 0 {
        var wedge = Path()
        wedge.move(to: middle)
        wedge.addArc(
          center: middle, radius: half * 1.5, startAngle: .degrees(-90),
          endAngle: .degrees(-90 + 360 * min(0.9999, part)), clockwise: false)
        wedge.closeSubpath()
        var lit = sky
        lit.clip(to: wedge)
        lit.fill(
          round(middle, half),
          with: .radialGradient(
            Gradient(stops: [
              .init(color: colour.opacity(0.95 * light), location: 0),
              .init(color: colour.opacity(0.4 * light), location: 0.35),
              .init(color: colour.opacity(0), location: 1),
            ]), center: middle, startRadius: r, endRadius: half))
      }
      // the sun looks out
      let sun = CGPoint(x: middle.x + bite.x * r, y: middle.y - bite.y * r)
      if bite != .zero {
        sky.fill(
          round(sun, r * 1.02),
          with: .radialGradient(
            Gradient(colors: [Color(hex: 0xFFF1D0), colour]), center: sun, startRadius: r * 0.6,
            endRadius: r * 1.02))
      }
      // the rim: all of it faint, what is left bright, and its head
      let line = max(1, half * 0.05)
      context.stroke(round(middle, r), with: .color(colour.opacity(0.3)), lineWidth: line)
      if part > 0 {
        var arc = Path()
        arc.addArc(
          center: middle, radius: r, startAngle: .degrees(-90),
          endAngle: .degrees(-90 + 360 * min(0.9999, part)), clockwise: false)
        context.stroke(
          arc, with: .color(colour), style: StrokeStyle(lineWidth: line, lineCap: .round))
        if part < 1, isRunning || isPaused {
          let a = (part * 360 - 90) * .pi / 180
          context.fill(
            round(CGPoint(x: middle.x + r * cos(a), y: middle.y + r * sin(a)), line * 1.15),
            with: .color(.white))
        }
      }
    }
    .accessibilityHidden(true)
  }
}
