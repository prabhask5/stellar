import Foundation

/// How things are said: names of days, times, amounts. In English, as the whole of Stellar is.
public enum Words {
  static let months = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December",
  ]
  static let weekdays = [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  ]

  public static func month(_ month: Int) -> String { months[(month - 1 + 120) % 12] }
  /// "December 2026".
  public static func month(of day: Day) -> String { "\(month(day.month)) \(day.year)" }
  /// 0 is Sunday.
  public static func weekday(_ n: Int) -> String { weekdays[(n % 7 + 7) % 7] }
  /// "M", "T": the head of a calendar, from the day a week begins on.
  public static func initials(_ weekStart: Int) -> [String] {
    (0..<7).map { String(weekday($0 + weekStart).prefix(1)) }
  }

  /// "Nov 21", with its year where that is another than today's.
  public static func short(_ day: Day, today: Day? = nil) -> String {
    let base = "\(month(day.month).prefix(3)) \(day.dayOfMonth)"
    return today.map { $0.year != day.year } == true ? "\(base), \(day.year)" : base
  }
  /// "Saturday, Nov 21".
  public static func long(_ day: Day) -> String { "\(weekday(day.weekday)), \(short(day))" }
  /// "Today", "Tomorrow", "Yesterday", "Saturday", "Nov 21".
  public static func relative(_ day: Day, today: Day) -> String {
    switch day.number - today.number {
    case 0: "Today"
    case 1: "Tomorrow"
    case -1: "Yesterday"
    case 2..<7: weekday(day.weekday)
    default: short(day, today: today)
    }
  }
  /// "3:30 PM".
  public static func time(_ time: TimeOfDay) -> String {
    let hour = time.hour % 12 == 0 ? 12 : time.hour % 12
    return "\(hour):\(Day.padded(time.minute, 2)) \(time.hour >= 12 ? "PM" : "AM")"
  }
  public static func greeting(_ hour: Int) -> String {
    hour < 5
      ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
  }

  /// "22:57", "1:02:03".
  public static func clock(_ ms: Int64) -> String {
    let all = Int(max(0, (ms + 999) / 1000))
    let rest = "\(Day.padded(all % 3600 / 60, 2)):\(Day.padded(all % 60, 2))"
    return all >= 3600 ? "\(all / 3600):\(rest)" : rest
  }
  /// "1h 15m", "45m", "0m".
  public static func duration(minutes: Double) -> String {
    let all = Int(max(0, minutes.rounded()))
    let (hours, rest) = (all / 60, all % 60)
    return hours == 0 ? "\(rest)m" : rest == 0 ? "\(hours)h" : "\(hours)h \(rest)m"
  }

  /// "12", "2.5", "12,000", "0.004", "1.2T".
  public static func amount(_ n: Double) -> String {
    let size = abs(n)
    if size >= 1e15 {
      var power = Int(log10(size).rounded(.down))
      var digits = (size / pow(10, Double(power)) * 10).rounded()
      if digits >= 100 { (digits, power) = (10, power + 1) }
      return (n < 0 ? "-" : "") + trim(String(format: "%.1f", digits / 10)) + "e\(power)"
    }
    if size >= 1e12 { return grouped(n / 1e12, 2) + "T" }
    if size > 0, size < 0.1 {
      let places = 1 - Int(log10(size).rounded(.down))
      return trim(String(format: "%.\(min(places, 20))f", n))
    }
    return grouped(n, 2)
  }
  /// For small places: "12K", "2.5T".
  public static func compact(_ n: Double) -> String {
    for (size, sign) in [(1e12, "T"), (1e9, "B"), (1e6, "M"), (1e4, "K")] where abs(n) >= size {
      let unit = sign == "K" ? 1e3 : size
      return trim(String(format: abs(n) / unit >= 100 ? "%.0f" : "%.1f", n / unit)) + sign
    }
    return amount(n)
  }
  private static func grouped(_ n: Double, _ places: Int) -> String {
    let text = trim(String(format: "%.\(places)f", abs(n)))
    let parts = text.split(separator: ".")
    var whole = ""
    for (i, digit) in parts[0].reversed().enumerated() {
      if i > 0, i % 3 == 0 { whole.append(",") }
      whole.append(digit)
    }
    let out = String(whole.reversed()) + (parts.count > 1 ? "." + parts[1] : "")
    return n < 0 && out != "0" ? "-" + out : out
  }
  private static func trim(_ text: String) -> String {
    guard text.contains(".") else { return text }
    var out = text
    while out.last == "0" { out.removeLast() }
    if out.last == "." { out.removeLast() }
    return out
  }

  /// "Every day", "Mon, Wed, Fri", "Weekdays", "Every 3 days".
  public static func frequency(_ it: Frequency) -> String {
    switch it {
    case .daily: return "Every day"
    case .every(let n): return "Every \(n) days"
    case .weekdays(let days):
      switch days {
      case Set(0...6): return "Every day"
      case []: return "No days selected"
      case Set(1...5): return "Weekdays"
      case [0, 6]: return "Weekends"
      default:
        return days.sorted { ($0 + 6) % 7 < ($1 + 6) % 7 }.map { String(weekday($0).prefix(3)) }
          .joined(separator: ", ")
      }
    }
  }

  public static func phase(_ phase: Phase) -> String {
    switch phase {
    case .focus: "Focus"
    case .shortBreak: "Short break"
    case .longBreak: "Long break"
    }
  }

  /// Beside a date that is further off: "1mo 19d", "3d 4h", "12m".
  public static func countdown(_ it: Countdown) -> String {
    if it.isPast { return "Passed" }
    if it.isToday { return "Today" }
    let days = it.weeks * 7 + it.days
    let parts =
      it.years > 0
      ? [(it.years, "y"), (it.months, "mo")]
      : it.months > 0
        ? [(it.months, "mo"), (days, "d")]
        : days > 0 ? [(days, "d"), (it.hours, "h")] : [(it.hours, "h"), (it.minutes, "m")]
    let said = parts.filter { $0.0 > 0 }.map { "\($0.0)\($0.1)" }
    return said.isEmpty ? "Now" : said.joined(separator: " ")
  }

  /// "Too many tries. Again in 24 seconds."
  public static func wait(_ seconds: Int) -> String {
    let (n, unit) =
      seconds < 120
      ? (seconds, "second")
      : seconds < 7200 ? ((seconds + 59) / 60, "minute") : (seconds / 3600, "hour")
    return "Too many tries. Again in \(n) \(unit)\(n == 1 ? "" : "s")."
  }

  /// Of a longer name its first 20 letters.
  static func named(_ name: String) -> String {
    "“" + (name.count > 20 ? name.prefix(20).trimmingCharacters(in: .whitespaces) + "…" : name)
      + "”"
  }
}

extension News {
  /// The line, and what stands under it.
  public var words: (text: String, about: String?) {
    switch self {
    case .noSignal: ("No signal.", "Keep going. It is sent later.")
    case .notAnswering: ("Your server isn’t answering.", "Nothing is lost. It keeps trying.")
    case .back(let sent): ("Back online.", sent > 0 ? "\(sent) sent." : nil)
    case .signedOut: ("You are signed out.", "This token was stopped. What you do is kept here.")
    case .refused(let it): ("\(it.what) was not taken.", "It is kept here.")
    case .changedElsewhere: ("Changed on another device.", nil)
    case .twice: ("Changed on two devices.", "Both are kept.")
    case .stays(let name):
      ("\(Words.named(name)) stays.", "It was changed on another device after you deleted it here.")
    case .timerUsedElsewhere:
      ("Your timer was used elsewhere meanwhile.", "That one counts.")
    case .phaseOver(let phase, _, let minutes):
      phase == .focus
        ? ("Focus complete", "Time for a \(minutes)-minute break.")
        : ("Break over", "Ready for the next focus round.")
    case .joined(let device): ("\(device.name) is here", nil)
    case .notKept: ("This iPhone has no room left.", "That could not be written down.")
    }
  }
}
