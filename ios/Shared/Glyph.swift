import SwiftUI

/// Stellar's own signs, the web app's, drawn from the same paths.
nonisolated enum Sign: String, CaseIterable, Sendable {
  case universe, tasks, goals, routines, focus, gear, plus, check, close, left, right, down, up
  case trash, edit, calendar, clock, note, list, bell, sliders, full, info, copy, search
  case play, pause, stop, skip, face, nuclear, key, out

  /// Lines in a field of 24 by 24.
  var lines: String {
    switch self {
    case .universe:
      "M11 3.5c.5 4.2 2.3 6 6.5 6.5-4.2.5-6 2.3-6.5 6.5-.5-4.2-2.3-6-6.5-6.5 4.2-.5 6-2.3 6.5-6.5Z M18.5 15.5c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5Z"
    case .tasks: "M3.5 12A8.5 8.5 0 1 1 20.5 12A8.5 8.5 0 1 1 3.5 12Z M8.5 12.3l2.4 2.4 4.6-5"
    case .goals: "M6 21V4 M6 4.5h11.5l-2.3 3.75 2.3 3.75H6"
    case .routines:
      "M8.4 12A3.6 3.6 0 1 1 15.6 12A3.6 3.6 0 1 1 8.4 12Z M3.07 15.25A9.5 4.2 -20 1 1 20.93 8.75A9.5 4.2 -20 1 1 3.07 15.25Z"
    case .focus:
      "M4.5 13.5A7.5 7.5 0 1 1 19.5 13.5A7.5 7.5 0 1 1 4.5 13.5Z M12 9.5v4l2.5 1.5M9.5 2.75h5"
    case .gear:
      "M9 12A3 3 0 1 1 15 12A3 3 0 1 1 9 12Z M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"
    case .plus: "M12 5v14M5 12h14"
    case .check: "M5 12.5 L9.5 17 L19 7"
    case .close: "M6 6l12 12M18 6 L6 18"
    case .left: "M14.5 5.5l-6.5 6.5 6.5 6.5"
    case .right: "M9.5 5.5l6.5 6.5-6.5 6.5"
    case .down: "M5.5 9.5l6.5 6.5 6.5-6.5"
    case .up: "M12 19V5M6 11l6-6 6 6"
    case .trash:
      "M4.5 7h15M9.5 7V4.75h5V7M6.5 7l.9 12a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-12M10 11v5.5M14 11v5.5"
    case .edit:
      "M4.5 19.5h4l10.2-10.2a2 2 0 0 0-2.8-2.8L5.7 16.7l-1.2 2.8ZM14.5 8l2.5 2.5"
    case .calendar:
      "M7 5.5h10a3 3 0 0 1 3 3v8.5a3 3 0 0 1-3 3h-10a3 3 0 0 1-3-3v-8.5a3 3 0 0 1 3-3Z M4 10h16M8.5 3.5v4M15.5 3.5v4"
    case .clock: "M3.5 12A8.5 8.5 0 1 1 20.5 12A8.5 8.5 0 1 1 3.5 12Z M12 7.5V12l3 2"
    case .note: "M5 7h14M5 12h14M5 17h8"
    case .list:
      "M6 4.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3a1.5 1.5 0 0 1 1.5-1.5Z M15 4.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3a1.5 1.5 0 0 1 1.5-1.5Z M6 13.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3a1.5 1.5 0 0 1 1.5-1.5Z M15 13.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3a1.5 1.5 0 0 1 1.5-1.5Z"
    case .bell:
      "M6.5 10a5.5 5.5 0 0 1 11 0c0 5 2 6.5 2 6.5h-15s2-1.5 2-6.5ZM10 19.5a2.1 2.1 0 0 0 4 0"
    case .sliders:
      "M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9 M13 7.5A2 2 0 1 1 17 7.5A2 2 0 1 1 13 7.5Z M7 16.5A2 2 0 1 1 11 16.5A2 2 0 1 1 7 16.5Z"
    case .full:
      "M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"
    case .info: "M3.5 12A8.5 8.5 0 1 1 20.5 12A8.5 8.5 0 1 1 3.5 12Z M12 11v5.5M12 7.8v.1"
    case .copy:
      "M11 8.5h6a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-6a2.5 2.5 0 0 1-2.5-2.5v-6a2.5 2.5 0 0 1 2.5-2.5Z M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"
    case .search: "M4.5 11A6.5 6.5 0 1 1 17.5 11A6.5 6.5 0 1 1 4.5 11Z M16 16l4.5 4.5"
    case .play:
      "M7.5 4.2v15.6a1.2 1.2 0 0 0 1.8 1l12.4-7.8a1.2 1.2 0 0 0 0-2L9.3 3.2a1.2 1.2 0 0 0-1.8 1z"
    case .pause: "M6.5 4.5h3.6v15H6.5z M13.9 4.5h3.6v15h-3.6z"
    case .stop:
      "M7 5.5h10A1.5 1.5 0 0 1 18.5 7v10a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 17V7A1.5 1.5 0 0 1 7 5.5z"
    case .skip: "M5 5v14l10.5-7zM16.5 5H19v14h-2.5z"
    case .face:
      "M4.5 9V6.5a2 2 0 0 1 2-2H9M15 4.5h2.5a2 2 0 0 1 2 2V9M19.5 15v2.5a2 2 0 0 1-2 2H15M9 19.5H6.5a2 2 0 0 1-2-2V15M9 9.5v1.5M15 9.5v1.5M12 9.5v3.2h-1M9 15.3c1.8 1.5 4.2 1.5 6 0"
    case .nuclear:
      "M10.3 12A1.7 1.7 0 1 1 13.7 12A1.7 1.7 0 1 1 10.3 12Z M14.05 15.55L17 20.66A10 10 0 0 1 7 20.66L9.95 15.55A4.1 4.1 0 0 0 14.05 15.55ZM7.9 12L2 12A10 10 0 0 1 7 3.34L9.95 8.45A4.1 4.1 0 0 0 7.9 12ZM14.05 8.45L17 3.34A10 10 0 0 1 22 12L16.1 12A4.1 4.1 0 0 0 14.05 8.45Z"
    case .key:
      "M4 12A4 4 0 1 1 12 12A4 4 0 1 1 4 12Z M12 12h8.5M17 12v3.5M20 12v2.5"
    case .out:
      "M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M15 8l4 4-4 4M19 12H9.5"
    }
  }

  var isSolid: Bool {
    switch self {
    case .play, .pause, .stop, .skip, .nuclear: true
    default: false
    }
  }

  static let paths: [Sign: Path] = Dictionary(
    uniqueKeysWithValues: allCases.map { ($0, Path(drawn: $0.lines)) })
}

struct Glyph: View {
  let sign: Sign
  let weight: CGFloat
  @ScaledMetric(relativeTo: .body) private var side: CGFloat

  init(_ sign: Sign, _ size: CGFloat = 22, weight: CGFloat = 1.8) {
    self.sign = sign
    self.weight = weight
    _side = ScaledMetric(wrappedValue: size, relativeTo: .body)
  }

  var body: some View {
    GlyphShape(sign: sign, weight: weight)
      .frame(width: min(side, 44), height: min(side, 44))
      .accessibilityHidden(true)
  }
}

nonisolated struct GlyphShape: Shape {
  let sign: Sign
  let weight: CGFloat

  func path(in rect: CGRect) -> Path {
    let scale = min(rect.width, rect.height) / 24
    let path = (Sign.paths[sign] ?? Path()).applying(
      CGAffineTransform(translationX: rect.minX, y: rect.minY).scaledBy(x: scale, y: scale))
    return sign.isSolid
      ? path
      : path.strokedPath(
        StrokeStyle(lineWidth: weight * scale, lineCap: .round, lineJoin: .round))
  }
}

nonisolated extension Path {
  /// The lines of an SVG path: what Stellar's signs use of it (M L H V C S A Z, both cases).
  init(drawn text: String) {
    self.init()
    var read = PathWords(text)
    var at = CGPoint.zero
    var start = CGPoint.zero
    var bend: CGPoint?
    var word: Character = "M"
    while let next = read.word(after: word) {
      word = next
      let own = word.isLowercase
      let from = own ? at : .zero
      func point() -> CGPoint {
        let x = read.number()
        return CGPoint(x: from.x + x, y: from.y + read.number())
      }
      var nextBend: CGPoint?
      switch word.lowercased() {
      case "m":
        at = point()
        start = at
        move(to: at)
        word = own ? "l" : "L"
      case "l":
        at = point()
        addLine(to: at)
      case "h":
        at.x = from.x + read.number()
        addLine(to: at)
      case "v":
        at.y = from.y + read.number()
        addLine(to: at)
      case "c", "s":
        let first =
          word.lowercased() == "c"
          ? point() : CGPoint(x: 2 * at.x - (bend ?? at).x, y: 2 * at.y - (bend ?? at).y)
        let second = point()
        at = point()
        addCurve(to: at, control1: first, control2: second)
        nextBend = second
      case "a":
        let radii = CGSize(width: read.number(), height: read.number())
        let turn = read.number()
        let large = read.flag()
        let sweep = read.flag()
        let to = point()
        arc(from: at, to: to, radii: radii, turn: turn * .pi / 180, large: large, sweep: sweep)
        at = to
      default:
        closeSubpath()
        at = start
      }
      bend = nextBend
    }
  }

  private mutating func arc(
    from: CGPoint, to: CGPoint, radii: CGSize, turn: CGFloat, large: Bool, sweep: Bool
  ) {
    guard from != to, radii.width > 0, radii.height > 0 else { return addLine(to: to) }
    let (c, s) = (cos(turn), sin(turn))
    let half = CGPoint(x: (from.x - to.x) / 2, y: (from.y - to.y) / 2)
    let p = CGPoint(x: c * half.x + s * half.y, y: -s * half.x + c * half.y)
    let grow = max(
      1,
      (p.x * p.x / (radii.width * radii.width) + p.y * p.y / (radii.height * radii.height))
        .squareRoot())
    let (rx, ry) = (radii.width * grow, radii.height * grow)
    let under = rx * rx * p.y * p.y + ry * ry * p.x * p.x
    let root = max(0, (rx * rx * ry * ry - under) / under).squareRoot() * (large == sweep ? -1 : 1)
    let m = CGPoint(x: root * rx * p.y / ry, y: -root * ry * p.x / rx)
    let middle = CGPoint(
      x: c * m.x - s * m.y + (from.x + to.x) / 2, y: s * m.x + c * m.y + (from.y + to.y) / 2)
    let begin = atan2((p.y - m.y) / ry, (p.x - m.x) / rx)
    var span = atan2((-p.y - m.y) / ry, (-p.x - m.x) / rx) - begin
    if sweep, span <= 0 { span += 2 * .pi }
    if !sweep, span >= 0 { span -= 2 * .pi }
    let parts = max(1, Int((abs(span) / (.pi / 2)).rounded(.up)))
    let step = span / CGFloat(parts)
    let pull = 4 / 3 * tan(step / 4)
    func on(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: middle.x + c * rx * x - s * ry * y, y: middle.y + s * rx * x + c * ry * y)
    }
    for part in 0..<parts {
      let a = begin + step * CGFloat(part)
      let b = a + step
      addCurve(
        to: on(cos(b), sin(b)),
        control1: on(cos(a) - pull * sin(a), sin(a) + pull * cos(a)),
        control2: on(cos(b) + pull * sin(b), sin(b) - pull * cos(b)))
    }
  }
}

nonisolated private struct PathWords {
  private let all: [UInt8]
  private var at = 0

  init(_ text: String) { all = Array(text.utf8) }

  private mutating func skip() {
    while at < all.count, all[at] == 0x20 || all[at] == 0x2C || all[at] == 0x0A { at += 1 }
  }

  /// The next command, or the same once more when numbers follow it.
  mutating func word(after last: Character) -> Character? {
    skip()
    guard at < all.count else { return nil }
    let sign = Character(UnicodeScalar(all[at]))
    guard sign.isLetter else { return last.lowercased() == "z" ? nil : last }
    at += 1
    return sign
  }

  mutating func flag() -> Bool {
    skip()
    guard at < all.count else { return false }
    at += 1
    return all[at - 1] == 0x31
  }

  mutating func number() -> CGFloat {
    skip()
    let from = at
    var dot = false
    while at < all.count {
      let sign = all[at]
      if sign == 0x2D, at > from { break }
      if sign == 0x2E {
        if dot { break }
        dot = true
      } else if sign != 0x2D, !(0x30...0x39).contains(sign) {
        break
      }
      at += 1
    }
    guard at > from else {
      at += 1
      return 0
    }
    return CGFloat(Double(String(decoding: all[from..<at], as: UTF8.self)) ?? 0)
  }
}
