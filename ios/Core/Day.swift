import Foundation
import Synchronization

/// A calendar date, without a time and without a zone: a day of the owner's.
public struct Day: Hashable, Comparable, Sendable, Identifiable {
  /// Whole days since 1 January 1970.
  public let number: Int

  public init(number: Int) { self.number = number }
  public init(year: Int, month: Int, day: Int) {
    let y = month <= 2 ? year - 1 : year
    let era = (y >= 0 ? y : y - 399) / 400
    let yearOfEra = y - era * 400
    let dayOfYear = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1
    number = era * 146_097 + yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear - 719_468
  }
  /// `2026-12-31`, and nothing else.
  public init?(_ text: String) {
    let parts = text.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
      let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2]),
      (1...12).contains(month), day >= 1, day <= Day.days(in: month, of: year)
    else { return nil }
    self.init(year: year, month: month, day: day)
  }

  public var id: Int { number }
  public static func < (a: Day, b: Day) -> Bool { a.number < b.number }
  public static func + (day: Day, days: Int) -> Day { Day(number: day.number + days) }
  public static func - (day: Day, days: Int) -> Day { Day(number: day.number - days) }

  /// Year, month and day at once: each of them alone costs as much.
  public var parts: (year: Int, month: Int, day: Int) {
    let z = number + 719_468
    let era = (z >= 0 ? z : z - 146_096) / 146_097
    let dayOfEra = z - era * 146_097
    let yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36_524 - dayOfEra / 146_096) / 365
    let dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
    let m = (5 * dayOfYear + 2) / 153
    let month = m + (m < 10 ? 3 : -9)
    return (yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, dayOfYear - (153 * m + 2) / 5 + 1)
  }
  public var year: Int { parts.year }
  /// 1 to 12.
  public var month: Int { parts.month }
  public var dayOfMonth: Int { parts.day }
  /// 0 is Sunday.
  public var weekday: Int { ((number + 4) % 7 + 7) % 7 }

  /// `2026-12-31`.
  public var text: String {
    let (year, month, day) = parts
    return Self.padded(year, 4) + "-" + Self.padded(month, 2) + "-" + Self.padded(day, 2)
  }

  public static func days(in month: Int, of year: Int) -> Int {
    switch month {
    case 2: year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) ? 29 : 28
    case 4, 6, 9, 11: 30
    default: 31
    }
  }
  static func padded(_ number: Int, _ width: Int) -> String {
    let digits = String(number)
    return String(repeating: "0", count: max(0, width - digits.count)) + digits
  }

  /// The date it is at a moment in a zone.
  public static func of(_ moment: Moment, in zone: String) -> Day { moment.wall(in: zone).day }
  public static func today(_ now: Date = Date(), in zone: TimeZone = .current) -> Day {
    of(Moment(now), in: zone.identifier)
  }
}

extension Day: Codable {
  public init(from decoder: any Decoder) throws {
    number = try decoder.singleValueContainer().decode(Int.self)
  }
  public func encode(to encoder: any Encoder) throws {
    var one = encoder.singleValueContainer()
    try one.encode(number)
  }
}

/// A moment as the server and the web app keep it: whole milliseconds since 1970.
public struct Moment: Hashable, Comparable, Sendable, Codable {
  public let ms: Int64

  public init(ms: Int64) { self.ms = ms }
  public init(_ date: Date) { ms = Int64((date.timeIntervalSince1970 * 1000).rounded(.down)) }
  public static func now() -> Moment { Moment(Date()) }

  public var date: Date { Date(timeIntervalSince1970: Double(ms) / 1000) }
  public static func < (a: Moment, b: Moment) -> Bool { a.ms < b.ms }

  /// What a clock on the wall shows at this moment in a zone.
  public func wall(in zone: String) -> (day: Day, minutes: Int) {
    let seconds = ms.flooredDivision(by: 1000) + Int64(Zones.offset(at: self, in: zone))
    let day = seconds.flooredDivision(by: 86_400)
    return (Day(number: Int(day)), Int((seconds - day * 86_400) / 60))
  }

  /// The moment at which a zone shows this date and these minutes after midnight. One that a change of the clocks leaves
  /// out is the one just after the change.
  public init(day: Day, minutes: Int, in zone: String) {
    let wall = Int64(day.number) * 86_400_000 + Int64(minutes) * 60_000
    func offset(_ at: Int64) -> Int64 { Int64(Zones.offset(at: Moment(ms: at), in: zone)) * 1000 }
    ms = wall - offset(wall - offset(wall))
  }

  /// `2026-12-31T19:12:00.000Z`.
  public var text: String {
    let seconds = ms.flooredDivision(by: 1000)
    let days = seconds.flooredDivision(by: 86_400)
    let rest = Int(seconds - days * 86_400)
    let time = [rest / 3600, rest / 60 % 60, rest % 60].map { Day.padded($0, 2) }
    return Day(number: Int(days)).text + "T" + time.joined(separator: ":") + "."
      + Day.padded(Int(ms - seconds * 1000), 3) + "Z"
  }

  /// What Postgres, PostgREST and JavaScript write: a date, `T` or a space, a time with any fraction, and `Z` or an
  /// offset.
  public init?(_ text: String) {
    var it = text.utf8.makeIterator()
    var next = it.next()
    func digit() -> Int64? {
      guard let now = next, now >= 0x30, now <= 0x39 else { return nil }
      next = it.next()
      return Int64(now - 0x30)
    }
    func number(_ width: Int) -> Int64? {
      var out: Int64 = 0
      for _ in 0..<width {
        guard let one = digit() else { return nil }
        out = out * 10 + one
      }
      return out
    }
    func takes(_ letters: UInt8...) -> Bool {
      guard let now = next, letters.contains(now) else { return false }
      next = it.next()
      return true
    }
    guard let year = number(4), takes(0x2D), let month = number(2), takes(0x2D),
      let day = number(2), takes(0x54, 0x74, 0x20), let hour = number(2), takes(0x3A),
      let minute = number(2), (1...12).contains(month), day >= 1,
      day <= Day.days(in: Int(month), of: Int(year)), hour < 24, minute < 60
    else { return nil }
    var second: Int64 = 0
    var fraction: Int64 = 0
    if takes(0x3A) {
      guard let found = number(2), found <= 60 else { return nil }
      second = found
      if takes(0x2E) {
        var scale: Int64 = 100
        guard next.map({ $0 >= 0x30 && $0 <= 0x39 }) == true else { return nil }
        while let one = digit() {
          fraction += one * scale
          scale /= 10
        }
      }
    }
    var offset: Int64 = 0
    if !takes(0x5A, 0x7A) {
      let back = next == 0x2D
      guard takes(0x2B, 0x2D), let hours = number(2) else { return nil }
      _ = takes(0x3A)
      offset = (hours * 60 + (number(2) ?? 0)) * (back ? -60 : 60)
    }
    guard next == nil else { return nil }
    let days = Int64(Day(year: Int(year), month: Int(month), day: Int(day)).number)
    ms = (days * 86_400 + hour * 3600 + minute * 60 + second - offset) * 1000 + fraction
  }
}

extension Int64 {
  func flooredDivision(by other: Int64) -> Int64 {
    let (quotient, rest) = quotientAndRemainder(dividingBy: other)
    return rest < 0 ? quotient - 1 : quotient
  }
}

/// How far the clocks of a zone are from UTC. What was found holds for the whole stretch between two changes of the clocks.
enum Zones {
  private struct Stretch {
    let from: Int64
    let to: Int64
    let offset: Int
  }
  private struct Zone {
    let zone: TimeZone
    var stretches: [Stretch] = []
  }
  private static let known = Mutex<[String: Zone]>([:])

  /// In seconds. A zone this iPhone does not know is read as UTC.
  static func offset(at moment: Moment, in name: String) -> Int {
    known.withLock { all in
      let second = moment.ms.flooredDivision(by: 1000)
      var zone = all[name] ?? Zone(zone: TimeZone(identifier: name) ?? .gmt)
      // (the last one that was asked for is nearly always the one)
      if let it = zone.stretches.last(where: { $0.from <= second && second < $0.to }) {
        return it.offset
      }
      let new = stretch(around: second, zone.zone)
      zone.stretches.append(new)
      all[name] = zone
      return new.offset
    }
  }

  /// A month of a year has one offset, or a change in it: then only the hour around the moment is kept.
  private static func stretch(around second: Int64, _ zone: TimeZone) -> Stretch {
    func offset(_ at: Int64) -> Int {
      zone.secondsFromGMT(for: Date(timeIntervalSince1970: Double(at)))
    }
    let here = offset(second)
    // Every quarter of an hour of the 28 days around it would be too many to ask: a change lasts longer than a day.
    for width in [Int64(28 * 86_400), 86_400, 900] {
      let from = second.flooredDivision(by: width) * width
      let to = from + width
      let steps = stride(from: from, through: to, by: Int(max(width / 28, 900)))
      if steps.allSatisfy({ offset($0) == here }), offset(to - 1) == here {
        return Stretch(from: from, to: to, offset: here)
      }
    }
    return Stretch(from: second, to: second + 1, offset: here)
  }
}
