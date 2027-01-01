import Standards
import SwiftUI
import UIKit

/// The star with its moon: something is being asked for. In the colour of what it stands in.
struct WaitMark: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private static let start = Date()

  var body: some View {
    let isStill = reduceMotion || Standards.still
    TimelineView(.animation(paused: isStill)) { now in
      let t = isStill ? 0.1 : now.date.timeIntervalSince(Self.start)
      Canvas { context, size in
        let middle = CGPoint(x: size.width / 2, y: size.height / 2)
        let a = t * 2 * .pi
        let near = sin(a)
        // larger and brighter in front, smaller and dimmer behind
        let r = 2.25 * (near > 0 ? 1 + 0.4 * near : 1 + 0.45 * near)
        let moon = CGPoint(x: middle.x + 14 * cos(a), y: middle.y + 4 * near)
        var paler = context
        paler.opacity = near > 0 ? 1 : 1 + 0.65 * near
        func dot(_ c: GraphicsContext, _ p: CGPoint, _ r: Double) {
          c.fill(
            Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)),
            with: .foreground)
        }
        if near <= 0 { dot(paler, moon, r) }
        var glow = context
        glow.addFilter(.blur(radius: 4))
        glow.opacity = 0.7
        dot(glow, middle, 5)
        dot(context, middle, 4)
        if near > 0 { dot(paler, moon, r) }
      }
    }
    .frame(width: 34, height: 20)
    .accessibilityElement()
    .accessibilityLabel("Working")
  }
}

/// What was pressed waits: nothing for 0.1 s, then the mark in place of its words, at the same size.
private struct Waits: ViewModifier {
  let isWaiting: Bool
  @State private var shows = false

  func body(content: Content) -> some View {
    content
      .opacity(shows ? 0 : 1)
      .overlay { if shows { WaitMark().transition(.opacity) } }
      .animation(.easeOut(duration: 0.1), value: shows)
      .allowsHitTesting(!isWaiting)
      .task(id: isWaiting) {
        guard isWaiting else {
          shows = false
          return
        }
        if !Standards.still { try? await Task.sleep(for: .milliseconds(100)) }
        if !Task.isCancelled { shows = true }
      }
  }
}
extension View {
  func waits(_ isWaiting: Bool) -> some View { modifier(Waits(isWaiting: isWaiting)) }
}

/// The dots of a passcode.
struct LockDots: View {
  var filled: Int
  var of: Int
  /// Counts up with each wrong one.
  var shaken = 0
  var isChecking = false
  var isGone = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private static let start = Date()

  var body: some View {
    let isStill = reduceMotion || Standards.still
    TimelineView(.animation(paused: !isChecking || isStill)) { now in
      HStack(spacing: of > 8 ? 10 : 15) {
        ForEach(0..<max(1, of), id: \.self) { i in
          dot(i).offset(y: lift(i, now.date, isStill))
        }
      }
    }
    .keyframeAnimator(initialValue: 0.0, trigger: shaken) { dots, x in
      dots.offset(x: isStill ? 0 : x)
    } keyframes: { _ in
      KeyframeTrack {
        for x in [-11.0, 10, -8, 5, -2, 0] { CubicKeyframe(x, duration: 0.07) }
      }
    }
    .frame(height: 16)
    .accessibilityElement()
    .accessibilityLabel("Passcode")
    .accessibilityValue(isChecking ? "Being checked" : "\(filled) of \(of)")
  }

  private func dot(_ i: Int) -> some View {
    let isOn = i < filled || isGone
    return Circle()
      .strokeBorder(Color(hex: 0xD9D3F7), lineWidth: 1.6)
      .opacity(isOn ? 0 : 1)
      .overlay {
        Circle().fill(
          RadialGradient(
            stops: [
              .init(color: .white, location: 0), .init(color: Hue.gold, location: 0.6),
              .init(color: Color(hex: 0xB98352), location: 1),
            ], center: UnitPoint(x: 0.36, y: 0.3), startRadius: 0, endRadius: 11)
        )
        .shadow(color: Hue.gold.opacity(0.7), radius: 8)
        .opacity(isOn ? 1 : 0)
      }
      .frame(width: 13, height: 13)
      .scaleEffect(isOn ? 1.18 : 1)
      .animation(.spring(response: 0.16, dampingFraction: 0.63), value: isOn)
      // right: they hop one after another, and all of it flies through you
      .keyframeAnimator(initialValue: 0.0, trigger: isGone) { [isGone, reduceMotion] one, y in
        one.offset(y: isGone && !reduceMotion ? y : 0)
      } keyframes: { _ in
        KeyframeTrack {
          LinearKeyframe(0, duration: 0.001 + 0.038 * Double(i))
          SpringKeyframe(-16, duration: 0.15, spring: .snappy)
          SpringKeyframe(0, duration: 0.19, spring: .snappy)
        }
      }
  }
  /// A wave through them while it is looked at.
  private func lift(_ i: Int, _ now: Date, _ isStill: Bool) -> Double {
    guard isChecking, !isStill else { return 0 }
    let t = (now.timeIntervalSince(Self.start) - 0.085 * Double(i)) / 1.05
    let u = t - t.rounded(.down)
    return u < 0.55 ? -9 * sin(u / 0.55 * .pi) : 0
  }
}

/// A goal list's planet: it grows with its share, has a moon for each goal reached, and swells when one is.
struct PlanetPicture: View {
  /// Which of the lists.
  var hue: Int
  /// The list's share, 0 to 1.
  var size: Double
  var moons = 0
  var seed = 0.3
  /// Counts up when it is to swell.
  var swells = 0
  @State private var isSeen = false
  @State private var began: Date?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.scenePhase) private var phase
  private static let start = Date()

  var body: some View {
    let isStill = reduceMotion || Standards.still
    let swelling = began != nil && !isStill
    TimelineView(
      .animation(
        minimumInterval: swelling ? nil : 1 / 24, paused: isStill || !isSeen || phase != .active)
    ) { now in
      PlanetDisk(
        size: size, rings: isStill ? 0 : ring(now.date), hue: hue, moons: moons, seed: seed,
        time: isStill
          ? 1 : now.date.timeIntervalSince(Self.start).truncatingRemainder(dividingBy: 3600))
    }
    .animation(isStill ? nil : .spring(response: 0.7, dampingFraction: 0.8), value: size)
    .onScrollVisibilityChange(threshold: 0.02) { isSeen = $0 }
    .onAppear { isSeen = true }
    .onDisappear { isSeen = false }
    .onChange(of: swells) {
      let now = Date()
      began = now
      Task {
        try? await Task.sleep(for: .seconds(2))
        if began == now { began = nil }
      }
    }
    .accessibilityHidden(true)
  }
  private func ring(_ now: Date) -> Double {
    guard let began else { return 0 }
    let u = now.timeIntervalSince(began)
    return u < 2 ? 0.16 * exp(-3 * u) * cos(14 * u) : 0
  }
}

private struct PlanetDisk: View, Animatable {
  var size: Double
  var rings: Double
  var hue: Int
  var moons: Int
  var seed: Double
  var time: Double
  var animatableData: Double {
    get { size }
    set { size = newValue }
  }

  private static let colours: [(Color, Color, Color)] = [
    (Color(hex: 0xFFF0CF), Color(hex: 0xF2C98A), Color(hex: 0xB98352)),
    (Color(hex: 0xECE6FF), Color(hex: 0xB3A4F2), Color(hex: 0x6A58B8)),
    (Color(hex: 0xFFE4EC), Color(hex: 0xEFAAC2), Color(hex: 0xA8607F)),
    (Color(hex: 0xE2F2FF), Color(hex: 0x9CC8F5), Color(hex: 0x4F79B8)),
    (Color(hex: 0xE4FFF3), Color(hex: 0xA4E6C8), Color(hex: 0x4D937A)),
    (Color(hex: 0xFFE9D8), Color(hex: 0xFFC39C), Color(hex: 0xB4705A)),
  ]

  var body: some View {
    let c = Self.colours[((hue % 6) + 6) % 6]
    let r = (0.22 + 0.14 * min(1, max(0, size))) * (1 + rings)
    GeometryReader { room in
      let side = min(room.size.width, room.size.height)
      Rectangle().fill(.white)
        .frame(width: side, height: side)
        .colorEffect(
          ShaderLibrary.planetPicture(
            .float2(side, side), .color(c.0), .color(c.1), .color(c.2),
            .float4(r, Double(((hue % 3) + 3) % 3), seed, time), .float(Double(min(6, moons))))
        )
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}
