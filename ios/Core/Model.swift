import Foundation
import Wire

// What is in a planner. Names of fields are the app's; the server's are in Rows.swift.

/// A time of day, on the clock of the owner's zone.
public struct TimeOfDay: Hashable, Comparable, Sendable {
  /// After midnight, 0 to 1439.
  public var minutes: Int
  public init(minutes: Int) { self.minutes = min(max(minutes, 0), 1439) }
  public init(_ hour: Int, _ minute: Int = 0) { self.init(minutes: hour * 60 + minute) }
  /// `15:30` and `15:30:00`.
  public init?(_ text: String) {
    let parts = text.split(separator: ":", omittingEmptySubsequences: false)
    guard (2...3).contains(parts.count), (1...2).contains(parts[0].count), parts[1].count == 2,
      let hour = Int(parts[0]), let minute = Int(parts[1]), (0...23).contains(hour),
      (0...59).contains(minute)
    else { return nil }
    self.init(hour, minute)
  }
  public var hour: Int { minutes / 60 }
  public var minute: Int { minutes % 60 }
  /// `15:30`, as it is sent.
  public var text: String { Day.padded(hour, 2) + ":" + Day.padded(minute, 2) }
  public static func < (a: TimeOfDay, b: TimeOfDay) -> Bool { a.minutes < b.minutes }
}

/// A task. (`Task` is Swift's.)
public struct Todo: Identifiable, Hashable, Sendable {
  public let id: String
  public var name: String
  public var note: String?
  /// A task in a list has neither.
  public var due: Day?
  public var time: TimeOfDay?
  public var list: String?
  public var isDone: Bool
  public var doneAt: Moment?
  public var order: Double
  public var createdAt: Moment

  public init(
    id: String = Ident.make(), name: String, note: String? = nil, due: Day? = nil,
    time: TimeOfDay? = nil, list: String? = nil, isDone: Bool = false, doneAt: Moment? = nil,
    order: Double = Rank.step, createdAt: Moment = .now()
  ) {
    self.id = id
    self.name = name
    self.note = note
    self.due = due
    self.time = time
    self.list = list
    self.isDone = isDone
    self.doneAt = doneAt
    self.order = order
    self.createdAt = createdAt
  }
}

/// A list of tasks, or of goals.
public struct ItemList: Identifiable, Hashable, Sendable {
  public enum Kind: String, Hashable, Sendable { case tasks, goals }
  public let id: String
  public let kind: Kind
  public var name: String
  public var emoji: String
  public var order: Double
  public var createdAt: Moment

  public init(
    id: String = Ident.make(), kind: Kind, name: String, emoji: String = "📋",
    order: Double = Rank.step, createdAt: Moment = .now()
  ) {
    self.id = id
    self.kind = kind
    self.name = name
    self.emoji = emoji
    self.order = order
    self.createdAt = createdAt
  }
}

/// How a goal or a routine is done: with a tick, or by counting up to a total.
public enum Measure: Hashable, Sendable {
  case tick
  case count(of: Double, unit: String?)

  public var total: Double? { if case .count(let total, _) = self { total } else { nil } }
  public var unit: String? { if case .count(_, let unit) = self { unit } else { nil } }
  public var isCounted: Bool { self != .tick }
}

public struct Goal: Identifiable, Hashable, Sendable {
  public let id: String
  public var list: String
  public var name: String
  public var note: String?
  public var measure: Measure
  public var amount: Double
  public var isDone: Bool
  public var doneAt: Moment?
  public var order: Double
  public var createdAt: Moment

  public init(
    id: String = Ident.make(), list: String, name: String, note: String? = nil,
    measure: Measure = .tick, amount: Double = 0, isDone: Bool = false, doneAt: Moment? = nil,
    order: Double = Rank.step, createdAt: Moment = .now()
  ) {
    self.id = id
    self.list = list
    self.name = name
    self.note = note
    self.measure = measure
    self.amount = amount
    self.isDone = isDone
    self.doneAt = doneAt
    self.order = order
    self.createdAt = createdAt
  }
}

/// On which days a routine is planned.
public enum Frequency: Hashable, Sendable {
  case daily
  /// 0 is Sunday.
  case weekdays(Set<Int>)
  /// Each so many days, counted from its first; 2 or more.
  case every(Int)
}

public struct Routine: Identifiable, Hashable, Sendable {
  public let id: String
  public var name: String
  public var note: String?
  public var emoji: String?
  public var measure: Measure
  public var starts: Day
  public var ends: Day?
  public var frequency: Frequency
  public var order: Double
  public var createdAt: Moment

  public init(
    id: String = Ident.make(), name: String, note: String? = nil, emoji: String? = nil,
    measure: Measure = .tick, starts: Day, ends: Day? = nil, frequency: Frequency = .daily,
    order: Double = Rank.step, createdAt: Moment = .now()
  ) {
    self.id = id
    self.name = name
    self.note = note
    self.emoji = emoji
    self.measure = measure
    self.starts = starts
    self.ends = ends
    self.frequency = frequency
    self.order = order
    self.createdAt = createdAt
  }
}

/// What was done of a routine on a day.
public struct RoutineLog: Hashable, Sendable {
  public struct Key: Hashable, Sendable {
    public let routine: String
    public let day: Day
    public init(routine: String, day: Day) {
      self.routine = routine
      self.day = day
    }
    /// As the server writes it: `id:2026-12-31`.
    var text: String { routine + ":" + day.text }
    init?(_ text: String) {
      guard let at = text.lastIndex(of: ":"), let day = Day(String(text[text.index(after: at)...]))
      else { return nil }
      self.init(routine: String(text[..<at]), day: day)
    }
  }
  public let key: Key
  public var isDone: Bool
  public var amount: Double
  public init(routine: String, day: Day, isDone: Bool, amount: Double) {
    key = Key(routine: routine, day: day)
    self.isDone = isDone
    self.amount = amount
  }
}

/// A date to count down to.
public struct DateEvent: Identifiable, Hashable, Sendable {
  public let id: String
  public var name: String
  public var emoji: String
  public var day: Day
  /// Nil: the whole day.
  public var time: TimeOfDay?
  public init(
    id: String = Ident.make(), name: String, emoji: String = "📅", day: Day, time: TimeOfDay? = nil
  ) {
    self.id = id
    self.name = name
    self.emoji = emoji
    self.day = day
    self.time = time
  }
}

public enum BlockList: String, CaseIterable, Hashable, Sendable {
  /// Blocked while a focus phase runs or is paused.
  case focus
  /// Blocked at any time.
  case nuclear
}

public struct BlockedSite: Identifiable, Hashable, Sendable {
  /// `focus:youtube.com`: a list has a site once, whoever added it.
  public var id: String { list.rawValue + ":" + site }
  public let list: BlockList
  /// `youtube.com`: it and everything below it.
  public let site: String
  public var createdAt: Moment
  public init(list: BlockList, site: String, createdAt: Moment = .now()) {
    self.list = list
    self.site = site
    self.createdAt = createdAt
  }
}

public struct Quote: Identifiable, Hashable, Sendable {
  public let id: String
  public var text: String
  /// May be empty.
  public var author: String
  /// It came with the planner, and cannot be removed.
  public var isBuiltIn: Bool
  public var createdAt: Moment
  public init(
    id: String = Ident.make(), text: String, author: String = "", isBuiltIn: Bool = false,
    createdAt: Moment = .now()
  ) {
    self.id = id
    self.text = text
    self.author = author
    self.isBuiltIn = isBuiltIn
    self.createdAt = createdAt
  }
}

public enum Phase: String, CaseIterable, Hashable, Sendable {
  case focus
  case shortBreak = "short_break"
  case longBreak = "long_break"
  public var isBreak: Bool { self != .focus }
}

/// The one timer, the same on every device. It never ticks: what is left follows from when it ends.
public struct FocusTimer: Hashable, Sendable {
  public enum Status: String, Hashable, Sendable {
    case idle, running, paused
    /// The phase before is over, and this one waits to be started.
    case awaiting
  }
  public enum Action: String, CaseIterable, Hashable, Sendable {
    case start, pause, resume, skip, end
    /// The phase is over. Nobody presses this one.
    case advance
  }
  public var status = Status.idle
  public var phase = Phase.focus
  public var round = 1
  public var startedAt: Moment?
  /// While it runs.
  public var endsAt: Moment?
  /// In milliseconds, while it is paused.
  public var left: Int64?
  /// How long the phase is, in milliseconds.
  public var total: Int64?
  /// One sitting, from the first start to the end.
  public var session: String?
  public var version: Int64 = 0
  public var lastPhase: Phase?
  public var lastAt: Moment?
  public init() {}
}

/// The timer's lengths, and the switches of the two block lists.
public struct FocusSettings: Hashable, Sendable {
  /// In minutes, 1 to 600.
  public var focus = 25
  public var shortBreak = 5
  public var longBreak = 15
  /// 1 to 12.
  public var rounds = 4
  public var startsBreaks = false
  public var startsFocus = false
  public var focusListOn = true
  public var nuclearListOn = true
  public init() {}
}

/// A phase that is over.
public struct FocusSession: Identifiable, Hashable, Sendable {
  public let id: String
  public var startedAt: Moment
  public var endedAt: Moment
  public var phase: Phase
  /// In seconds.
  public var planned: Int
  public var actual: Int
  /// False: ended early.
  public var isComplete: Bool
  public var round: Int
  public init(
    id: String = Ident.make(), startedAt: Moment, endedAt: Moment, phase: Phase, planned: Int,
    actual: Int, isComplete: Bool, round: Int
  ) {
    self.id = id
    self.startedAt = startedAt
    self.endedAt = endedAt
    self.phase = phase
    self.planned = planned
    self.actual = actual
    self.isComplete = isComplete
    self.round = round
  }
}

/// The owner's settings, which are the server's and the same on every device.
public struct Preferences: Hashable, Sendable {
  public enum Quality: String, CaseIterable, Sendable { case auto, cinematic, balanced, minimal }
  /// The owner's zone: "today" is a day there, never the phone's.
  public var zone = TimeZone.current.identifier
  /// 1 is Monday, 0 Sunday.
  public var weekStart = 1
  public var birthdate: Day?
  public var lifespan = 80
  public var quality = Quality.auto
  public var showsCompleted = false
  /// The galaxies around one's own.
  public var skyNeighbours = true
  /// What happens on other devices.
  public var skyRemote = true
  /// The page steps aside for a goal that is reached, and for a timer left alone.
  public var skyAside = true
  public init() {}
}

/// Somewhere the owner is signed in.
public struct Device: Identifiable, Hashable, Sendable {
  public enum Kind: String, Sendable { case web, pwa, `extension`, ios }
  public let id: String
  public var name: String
  public var kind: Kind
  public var star: Star?
  public var lastSeen: Moment?
  /// Nil: nobody can tell.
  public var isOnline: Bool?
  public init(
    id: String, name: String, kind: Kind = .web, star: Star? = nil, lastSeen: Moment? = nil,
    isOnline: Bool? = nil
  ) {
    self.id = id
    self.name = name
    self.kind = kind
    self.star = star
    self.lastSeen = lastSeen
    self.isOnline = isOnline
  }
}

/// Everything in a planner, as it is shown: what the server said, and over it what was done here. A value, so that a page
/// is never drawn of two halves. What is asked of it is in Views.swift and Rules.swift.
public struct Contents: Equatable, Sendable {
  public var preferences = Preferences()
  public var timer = FocusTimer()
  public var focus = FocusSettings()
  public var todos: [String: Todo] = [:]
  public var taskLists: [String: ItemList] = [:]
  public var goalLists: [String: ItemList] = [:]
  public var goals: [String: Goal] = [:]
  public var routines: [String: Routine] = [:]
  public var logs: [RoutineLog.Key: RoutineLog] = [:]
  public var events: [String: DateEvent] = [:]
  public var sites: [String: BlockedSite] = [:]
  public var quotes: [String: Quote] = [:]
  public var sessions: [String: FocusSession] = [:]
  public var devices: [String: Device] = [:]
  public init() {}
}

/// How far the first sync is: "1,284 of 2,310", and what is coming in.
public struct Arriving: Equatable, Sendable {
  public var here: Int
  public var of: Int
  /// "Focus sessions".
  public var what: String
  public init(here: Int, of: Int, what: String) {
    self.here = here
    self.of = of
    self.what = what
  }
}

/// Something that lies in *Kept here*.
public struct KeptWords: Identifiable, Hashable, Sendable {
  public enum Why: Hashable, Sendable {
    /// The server would not take it; the sentence says why.
    case refused(String)
    /// Changed on two devices at once. `stands` is in the planner now.
    case twice(stands: String)
  }
  public let id: String
  /// "A task", "A goal".
  public let what: String
  /// The words that are kept. Empty where there are none (a tick, a step).
  public let words: String
  public let why: Why
  /// *Send it again* can work. False where its row was deleted meanwhile.
  public let canSend: Bool
  public let at: Moment
  /// Of words that were changed twice: where the kept ones would go.
  var target: Target?
  struct Target: Hashable, Codable, Sendable {
    let table: String
    let row: String
    let field: String
  }
  public init(
    id: String, what: String, words: String, why: Why, canSend: Bool = true, at: Moment = .now()
  ) {
    self.id = id
    self.what = what
    self.words = words
    self.why = why
    self.canSend = canSend
    self.at = at
  }
  init(twice id: String, what: String, words: String, stands: String, at: Moment, target: Target) {
    self.init(id: id, what: what, words: words, why: .twice(stands: stands), at: at)
    self.target = target
  }
}

/// What the planner has to say by itself, out of the Dynamic Island. `words` has the sentences.
public enum News: Equatable, Sendable {
  case noSignal
  case notAnswering
  /// The first answer after either, and how many changes were sent.
  case back(sent: Int)
  /// The token was stopped. Everything stays readable, and what is done waits.
  case signedOut
  /// The server would not take it: it lies in *Kept here*.
  case refused(KeptWords)
  /// Changed on another device while it was looked at: these rows.
  case changedElsewhere(Set<String>)
  case twice(KeptWords)
  /// Deleted here, and changed elsewhere after that.
  case stays(name: String)
  case timerUsedElsewhere
  case phaseOver(Phase, next: Phase, minutes: Int)
  case joined(Device)
  /// The iPhone has no room to write it down: it is not done.
  case notKept
}

/// What was done by a press: the line above the tab bar, and the way back.
public struct Done: Sendable {
  public let words: String
  public let undo: (@MainActor @Sendable () -> Void)?
  public init(_ words: String, undo: (@MainActor @Sendable () -> Void)? = nil) {
    self.words = words
    self.undo = undo
  }
}

/// A UUID in small letters, as the server writes them.
public enum Ident {
  public static func make() -> String { UUID().uuidString.lowercased() }
}
