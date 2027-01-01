import SwiftUI

/// Stellar's colours (packages/ui-tokens/tokens.json). Dark only, and one accent: gold.
nonisolated enum Hue {
  static let void = Color(hex: 0x070615)
  static let text = Color(hex: 0xF5F3FF)
  static let faint = Color(hex: 0xC3BEE0)
  static let label = Color(hex: 0xD3CDEE)
  static let hint = Color(hex: 0xA9A3CC)

  static let gold = Color(hex: 0xF6C76E)
  static let goldBright = Color(hex: 0xFFDC9C)
  /// What is written on gold.
  static let ink = Color(hex: 0x1A1206)
  static let goldTop = Color(hex: 0xFFD994)
  static let goldBottom = Color(hex: 0xF3BD5C)

  static let ember = Color(hex: 0xFF9A78)
  static let lilac = Color(hex: 0xB9ADFF)
  static let azure = Color(hex: 0xA3D3FF)
  static let rose = Color(hex: 0xF3B0C8)
  static let mint = Color(hex: 0xA4E6C8)
  static let peach = Color(hex: 0xFFC39C)
  static let honey = Color(hex: 0xFFD79A)
  static let violet = Color(hex: 0x9D8CFF)
  static let danger = Color(hex: 0xFF9AA6)
  static let dangerKey = Color(hex: 0xC9475A)

  static let line = Color.white.opacity(0.17)
  static let well = Color.white.opacity(0.06)
  static let fill = Color.white.opacity(0.11)
  static let track = Color.white.opacity(0.12)
  static let glass = Color(hex: 0x1A153E).opacity(0.5)
  static let warm = Color(hex: 0x6B4A3C).opacity(0.5)
  static let sheet = Color(hex: 0x181438)

  static let key = LinearGradient(
    colors: [goldTop, goldBottom], startPoint: .top, endPoint: .bottom)

  /// A goal list's colour, by its place among them.
  static func planet(_ at: Int) -> Color { [gold, lilac, rose, azure][((at % 4) + 4) % 4] }

  /// From dusk to light: how much of a day's routines is done, 0 to 1, or nil on a free day.
  static func day(_ part: Double?) -> Color {
    guard let part else { return violet }
    return part < 0.34 ? lilac : part < 0.67 ? azure : part < 1 ? honey : mint
  }

  /// A device's star (docs/iphone-app.md, part 3).
  static func star(_ number: Int) -> Color {
    let all: [UInt32] = [
      0xFFD98F, 0xA4E6C8, 0xF3B0C8, 0xA3D3FF, 0xB9ADFF, 0xFFC39C, 0xE6EFA0, 0x93DFE6,
    ]
    return Color(hex: all[((number % 8) + 8) % 8])
  }
}

nonisolated extension Color {
  init(hex: UInt32) {
    self.init(
      .sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255,
      blue: Double(hex & 255) / 255)
  }
}

/// Every size follows the owner's text size.
nonisolated extension Font {
  static let pageTitle = Font.system(.largeTitle, weight: .bold)
  static let cardTitle = Font.system(.title3, weight: .semibold)
  static let key = Font.system(.body, weight: .semibold)
  static let row = Font.system(.body)
  static let small = Font.system(.footnote)
  static let group = Font.system(.subheadline, weight: .semibold)
}

nonisolated enum Round {
  static let card: CGFloat = 28
  static let great: CGFloat = 32
  static let well: CGFloat = 20
  static let field: CGFloat = 18
}

/// How things move. Every movement is a spring from where it is, so that a second touch never jumps.
nonisolated extension Animation {
  static let press = Animation.spring(response: 0.22, dampingFraction: 0.7)
  static let slide = Animation.spring(response: 0.42, dampingFraction: 0.78)
  static let settle = Animation.spring(response: 0.55, dampingFraction: 0.86)
  static let away = Animation.easeOut(duration: 0.22)
}

/// A distance that has no room for more decimals than one can see.
nonisolated enum Say {
  /// A part as a percentage that says 100 only when all of it is done.
  static func percent(_ part: Double) -> Int {
    part >= 1 ? Int((part * 100).rounded()) : max(0, min(99, Int((part * 100).rounded())))
  }

  static func amount(_ number: Double) -> String {
    if abs(number) >= 1e12 {
      return number.formatted(
        .number.notation(.compactName).precision(.fractionLength(0...2)))
    }
    return number.formatted(.number.precision(.fractionLength(0...2)))
  }

  /// `25:00`, and from an hour on `1:05:00`.
  static func clock(_ seconds: Double) -> String {
    let all = Int(max(0, seconds).rounded(.up))
    let (h, m, s) = (all / 3600, all / 60 % 60, all % 60)
    return h > 0
      ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", all / 60, s)
  }
}
