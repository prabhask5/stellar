import SwiftUI

// The small pictures in cards: an orbit for tasks, an arc for a share, the ring of a day, the line of a streak.

/// A ring looks closed only when all of it is done.
nonisolated enum Ring {
  static func shut(_ part: Double) -> Double { part >= 0.999 ? 1 : min(max(part, 0), 0.95) }
}

/// A sun and its planets: gold is done. More than nine are shown as nine, in proportion.
struct OrbitMark: View {
  let total: Int
  let done: Int
  var body: some View {
    let count = min(total, 9)
    let lit = total > 9 ? Int((Double(done) / Double(total) * 9).rounded()) : done
    Canvas { @Sendable at, size in
      let unit = size.width / 32
      at.translateBy(x: size.width / 2, y: size.height / 2)
      at.scaleBy(x: unit, y: unit)
      at.rotate(by: .degrees(-20))
      at.stroke(
        Path(ellipseIn: CGRect(x: -12.5, y: -6, width: 25, height: 12)),
        with: .color(.white.opacity(0.22)), lineWidth: 1.1)
      at.fill(
        Path(ellipseIn: CGRect(x: -3.6, y: -3.6, width: 7.2, height: 7.2)),
        with: .color(Color(hex: 0xFFE0A0)))
      for n in 0..<count {
        let a = Double(n) / Double(count) * 2 * .pi - 1.2
        let r = 2.2 + 0.5 * sin(a)
        at.fill(
          Path(
            ellipseIn: CGRect(
              x: 12.5 * cos(a) - r, y: 6 * sin(a) - r, width: 2 * r, height: 2 * r)),
          with: .color(n < lit ? Hue.gold : Color(hex: 0x8A82BD)))
      }
    }
    .frame(width: 32, height: 32)
    .accessibilityHidden(true)
  }
}

/// A share as an arc. `moon`: a white dot at its head.
struct ArcMark: View {
  let part: Double
  let colour: Color
  var moon = false
  var body: some View {
    ZStack {
      Circle().stroke(.white.opacity(0.14), lineWidth: 3.4)
      if part > 0 {
        Circle().trim(from: 0, to: Ring.shut(part))
          .stroke(colour, style: .init(lineWidth: 3.4, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
      if moon {
        Circle().fill(.white).frame(width: 6, height: 6).offset(y: -11)
          .rotationEffect(.degrees(360 * min(1, max(0, part))))
      }
    }
    .frame(width: 22, height: 22)
    .padding(5)
    .animation(Moves.by(.settle), value: part)
    .accessibilityHidden(true)
  }
}

/// A day of the month in Routines: its ring closes when all of it is done.
struct DayRing: View {
  let number: Int
  /// Nil: nothing is planned.
  let part: Double?
  let isToday: Bool
  var body: some View {
    let whole = (part ?? 0) >= 0.999
    ZStack {
      Circle().fill(whole && isToday ? Hue.gold : Color(hex: 0x17123A))
      Circle().stroke(
        (isToday ? Hue.gold : Color(hex: 0x5A5289)).opacity(
          isToday ? 0.6 : part == nil ? 0.35 : 0.8),
        lineWidth: 2.6)
      if let part, part > 0 {
        Circle().trim(from: 0, to: Ring.shut(part))
          .stroke(
            whole ? Color(hex: 0xFFD98F) : Color(hex: 0xD8B27A),
            style: .init(lineWidth: 2.6, lineCap: .round)
          )
          .rotationEffect(.degrees(-90))
      }
      Text(number, format: .number)
        .font(.system(size: 14, weight: whole && isToday ? .bold : .medium)).monospacedDigit()
        .foregroundStyle(whole && isToday ? Hue.ink : part == nil ? Hue.hint : Hue.text)
    }
    .frame(width: 32, height: 32)
    .animation(Moves.by(.settle), value: part)
  }
}

/// Whole days beside each other are joined, and a streak runs on into the next week.
nonisolated struct StreakLine: Shape {
  /// Whether each day of the month is whole, the first one first.
  let whole: [Bool]
  /// How many places are empty before the first.
  let empty: Int
  let high: CGFloat

  func path(in rect: CGRect) -> Path {
    let wide = rect.width / 7
    func middle(_ day: Int) -> CGPoint {
      let at = day + empty
      return CGPoint(
        x: CGFloat(at % 7) * wide + wide / 2, y: CGFloat(at / 7) * high + high / 2)
    }
    var path = Path()
    for day in whole.indices.dropFirst() where whole[day] && whole[day - 1] {
      let (from, to) = (middle(day - 1), middle(day))
      path.move(to: from)
      if from.y == to.y {
        path.addLine(to: to)
      } else {
        path.addLine(to: CGPoint(x: rect.maxX, y: from.y))
        path.move(to: CGPoint(x: 0, y: to.y))
        path.addLine(to: to)
      }
    }
    return path
  }
}

/// Columns of minutes, the last one in gold.
struct Columns: View {
  let values: [Double]
  /// What stands under each, if anything.
  let names: [String]
  let gap: CGFloat
  var high: CGFloat = 88
  var body: some View {
    let most = max(values.max() ?? 0, 1)
    HStack(alignment: .bottom, spacing: gap) {
      ForEach(values.indices, id: \.self) { at in
        VStack(spacing: 6) {
          UnevenRoundedRectangle(
            topLeadingRadius: 5, bottomLeadingRadius: 2, bottomTrailingRadius: 2,
            topTrailingRadius: 5
          )
          .fill(
            LinearGradient(
              colors: at == values.count - 1
                ? [Hue.goldTop, Hue.goldBottom.opacity(0.45)]
                : [Hue.lilac.opacity(0.85), Hue.lilac.opacity(0.2)],
              startPoint: .top, endPoint: .bottom)
          )
          .frame(height: max(5, values[at] / most * high))
          if at < names.count {
            Text(names[at]).font(.caption2).foregroundStyle(
              at == values.count - 1 ? Hue.gold : Hue.hint)
          }
        }
        .frame(maxWidth: .infinity)
      }
    }
    .frame(height: high + (names.isEmpty ? 0 : 20), alignment: .bottom)
    .animation(Moves.by(.settle), value: values)
  }
}

/// Things beside each other, and the next line when there is no more room.
nonisolated struct Flow: Layout {
  var gap: CGFloat = 8

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let wide = proposal.width ?? .infinity
    let places = places(wide, subviews)
    return CGSize(
      width: proposal.width ?? places.map(\.maxX).max() ?? 0, height: places.map(\.maxY).max() ?? 0)
  }
  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    for (view, place) in zip(subviews, places(bounds.width, subviews)) {
      view.place(
        at: CGPoint(x: bounds.minX + place.minX, y: bounds.minY + place.minY),
        proposal: .init(place.size))
    }
  }
  private func places(_ wide: CGFloat, _ views: Subviews) -> [CGRect] {
    var all: [CGRect] = []
    var (x, y, row) = (CGFloat.zero, CGFloat.zero, CGFloat.zero)
    for view in views {
      var size = view.sizeThatFits(.unspecified)
      size.width = min(size.width, wide)
      if x > 0, x + size.width > wide {
        x = 0
        y += row + gap
        row = 0
      }
      all.append(CGRect(origin: CGPoint(x: x, y: y), size: size))
      x += size.width + gap
      row = max(row, size.height)
    }
    return all
  }
}

/// An emoji on its little ground.
struct EmojiTile: View {
  let emoji: String
  var size: CGFloat = 42
  var body: some View {
    Text(emoji).font(.system(size: size * 0.52))
      .frame(width: size, height: size)
      .background(Hue.fill, in: .rect(cornerRadius: size * 0.32))
      .accessibilityHidden(true)
  }
}
