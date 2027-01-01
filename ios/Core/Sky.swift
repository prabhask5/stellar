import Foundation

// What the sky shows, as numbers alone: what is in it now (`SkyPicture`), and what happens in it (`SkyEvent`). Motion
// draws both; nothing here knows how. Places and sizes are the board's, in the units of its world.

/// A device's star: a colour and a place at the rim.
public struct Star: Hashable, Sendable {
  public let number: Int
  public init(_ number: Int) { self.number = max(0, number) }

  /// 0 to 7.
  public var colour: Int { number % 8 }
  /// `0xFFD98F`.
  public var rgb: UInt32 { Self.colours[colour] }
  /// Where it stands on the disk, in radians.
  public var angle: Double { Self.angles[colour] + 0.3 * Double(number / 8) }
  public static let radius = 1.28
  public static let height = 0.34

  static let colours: [UInt32] = [
    0xFFD98F, 0xA4E6C8, 0xF3B0C8, 0xA3D3FF, 0xB9ADFF, 0xFFC39C, 0xE6EFA0, 0x93DFE6,
  ]
  static let angles = [0.45, 2.75, 4.65, 1.60, 3.70, 5.55, 0.98, 2.15]
}

/// Something that happens in the sky. Each is a function of the time since it began: nothing is kept between frames.
public struct SkyEvent: Identifiable, Equatable, Sendable {
  /// The names of the board ("Events").
  public enum Kind: String, CaseIterable, Sendable {
    /// A task is done: a supernova.
    case nova
    /// Something is written: a star is born.
    case born
    /// Taken back: it all runs inwards.
    case back
    /// Deleted: swallowed.
    case eat
    /// What was overdue moved to today. `count` of them.
    case comet
    /// A step of a goal, as strong as the share of it: light along an arm.
    case arm
    /// All of today is done.
    case arms
    /// A routine is done: a small shooting star.
    case shoot
    /// The day's routines are done.
    case meteor
    /// Any other change.
    case glint
    /// Focus begins, or is paused.
    case gather
    /// It goes on, or a break ends.
    case out
    /// A phase ends.
    case shell
    /// A break begins.
    case snow
    /// The session is ended; the nuclear list is switched on.
    case embers
    /// A date is here: two stars become one.
    case merge
    /// A device comes.
    case join
    /// A goal is reached: two galaxies.
    case collide

    /// How long it takes, in seconds.
    public var seconds: Double {
      switch self {
      case .nova, .arms: 5
      case .born, .embers: 3.6
      case .back: 1.4
      case .eat: 2.8
      case .comet: 4.6
      case .arm, .join: 2.6
      case .shoot: 2.4
      case .meteor, .merge: 5.6
      case .glint, .gather, .out: 2
      case .shell: 4.5
      case .snow: 4
      case .collide: 11
      }
    }
  }
  /// What it is about, so that it plays at the thing itself where that is seen.
  public enum About: Hashable, Sendable {
    case todo(String)
    case goal(String, list: String)
    case routine(String)
    case day(Day)
    case date(String)
    case list(String)
    case site(String)
    case quote(String)
    case device(String)
    case timer
    case settings
  }

  public let id: String
  public let kind: Kind
  public let about: About
  /// Done on another device: a light falls from its star onto the row first (300 ms), in its colour. Nil: done here, or
  /// by the clock.
  public var star: Star?
  /// 0 to 1. Of a step the share of the goal it was, of a task its weight.
  public let strength: Double
  public let count: Int
  /// It happened while the app was away: all of them land together, once.
  public var isMissed: Bool

  public init(
    _ kind: Kind, _ about: About, star: Star? = nil, strength: Double = 0.5, count: Int = 1,
    isMissed: Bool = false
  ) {
    id = Ident.make()
    self.kind = kind
    self.about = about
    self.star = star
    self.strength = strength
    self.count = count
    self.isMissed = isMissed
  }
}

/// What is in the sky now.
public struct SkyPicture: Equatable, Sendable {
  /// A task of today, round its sun.
  public struct Planet: Identifiable, Equatable, Sendable {
    public let id: String
    /// 0 to 1: how long it has waited, whether it has a time, how much is written in it.
    public let mass: Double
    /// From the sun, in units of the world.
    public let orbit: Double
    public let radius: Double
    /// Where it is at the beginning, in radians, and how fast it goes round, in radians a second.
    public let angle: Double
    public let speed: Double
    /// Overdue: with cracks that glow.
    public let isHot: Bool
    public let hasRing: Bool
    /// Which of the six.
    public let look: Int
    public let moons: Int
    /// 0 to 1, always the same for this task.
    public let seed: Double
  }
  /// A list of goals, as a planet that grows.
  public struct GoalPlanet: Identifiable, Equatable, Sendable {
    public let id: String
    public let share: Double
    /// 0.22 to 0.36, of the board's tile.
    public let radius: Double
    /// One for each goal that is reached, six at most.
    public let moons: Int
    /// Its place among the lists: its colour.
    public let look: Int
    public let seed: Double
  }
  public struct DeviceStar: Identifiable, Equatable, Sendable {
    public let id: String
    public let star: Star
    /// Here now: 1.1. Away: 0.3.
    public let light: Double
  }
  /// A day of the month as a star of a chain.
  public struct ChainDay: Identifiable, Equatable, Sendable {
    public enum Look: Equatable, Sendable { case whole, part, none, free, toCome }
    public let day: Day
    public let look: Look
    /// Joined to the next one by points of light.
    public let isJoined: Bool
    public let isToday: Bool
    public var id: Day { day }
  }
  /// The timer: a moon that stands still, and the sun behind it that moves.
  public struct Eclipse: Equatable, Sendable {
    /// The sun's middle, in radii of the moon.
    public let x: Double
    public let y: Double
    /// Of the corona.
    public let light: Double
    public let phase: Phase
    /// How much of the corona is lit while nothing runs. While it runs, `share(at:)`.
    public let share: Double
    public let endsAt: Moment?
    /// In milliseconds.
    public let total: Int64

    public func share(at now: Moment) -> Double {
      guard let endsAt, total > 0 else { return share }
      return Progress.clamp(Double(endsAt - now) / Double(total))
    }
  }

  public var planets: [Planet] = []
  public var goals: [GoalPlanet] = []
  public var devices: [DeviceStar] = []
  public var month: [ChainDay] = []
  public var eclipse: Eclipse
}

extension Todo {
  /// Its weight in the sky, 0 to 1.
  public func mass(_ now: Moment) -> Double {
    let letters = Double(name.count + (note?.count ?? 0))
    let days = max(0, Double(now - createdAt) / 86_400_000)
    let waited = 0.25 * (1 - 1 / (1 + days / 7))
    return min(1, 0.35 + min(0.3, letters / 100) + waited + (time == nil ? 0 : 0.1))
  }
}

extension Contents {
  /// `now` is the server's. The same contents in the same hour give the same picture.
  public func sky(_ now: Moment, month: Day? = nil) -> SkyPicture {
    let today = today(now)
    let tasks = todayTodos(today)
    let radii = [1.35, 1.35, 1.7, 2.05, 2.4, 2.7, 2.95, 3.15, 3.3]
    let hour = Moment(ms: now.ms.flooredDivision(by: 3_600_000) * 3_600_000)
    let planets = (tasks.overdue + tasks.due).prefix(9).enumerated().map { at, it in
      let isHot = it.isOverdue(today)
      let r = isHot ? 0.95 : radii[at]
      let mass = it.mass(hour)
      let hash = Hash.of(it.id)
      return SkyPicture.Planet(
        id: it.id, mass: mass, orbit: r * 0.105, radius: (0.11 + 0.22 * mass) * 0.105,
        angle: Hash.unit(it.id, 1) * 2 * .pi, speed: 0.5 / r.squareRoot(), isHot: isHot,
        hasRing: mass > 0.75, look: Int(hash % 6), moons: mass > 0.6 ? Int(hash / 7 % 3) : 0,
        seed: Hash.unit(it.id, 2))
    }
    let goals = goalListsInOrder.enumerated().map { at, list in
      let progress = progress(of: list.id)
      return SkyPicture.GoalPlanet(
        id: list.id, share: progress.share, radius: 0.22 + 0.14 * progress.share,
        moons: min(progress.reached, 6), look: at, seed: Hash.unit(list.id, 2))
    }
    let stars = devicesInOrder.compactMap { it in
      it.star.map {
        SkyPicture.DeviceStar(id: it.id, star: $0, light: it.isOnline == true ? 1.1 : 0.3)
      }
    }
    let chain = rings(month ?? today, today).joined().filter(\.isInMonth).map { it in
      let look: SkyPicture.ChainDay.Look =
        if it.day > today {
          .toCome
        } else if let share = it.share {
          share >= 1 ? .whole : share > 0 ? .part : .none
        } else {
          .free
        }
      return SkyPicture.ChainDay(
        day: it.day, look: look,
        isJoined: it.isJoined && it.day.month == (it.day + 1).month, isToday: it.day == today)
    }
    return SkyPicture(
      planets: Array(planets), goals: goals, devices: stars, month: chain, eclipse: eclipse(now))
  }

  public func eclipse(_ now: Moment) -> SkyPicture.Eclipse {
    let (x, y, light): (Double, Double, Double) =
      switch timer.status {
      case .idle, .awaiting: (-0.17, 0.15, 0.5)
      case .paused: (0.2, 0.15, 0.55)
      case .running: timer.phase.isBreak ? (0.3, 0.38, 1.15) : (0, 0, 1.15)
      }
    let isRunning = timer.status == .running
    return SkyPicture.Eclipse(
      x: x, y: y, light: light, phase: timer.phase,
      share: isRunning ? 1 : timer.shareLeft(at: now, focus),
      endsAt: isRunning ? timer.endsAt : nil, total: timer.total ?? focus.length(timer.phase))
  }

  // MARK: What happens

  /// What the sky plays as these contents become others: the same for a press here (no star) and for what another device
  /// did. `of` says whose star it was, by table and row.
  func sky(
    to new: Contents, now: Moment,
    of star: (_ table: String, _ row: String) -> Star? = { _, _ in nil }
  ) -> [SkyEvent] {
    var out: [SkyEvent] = []
    let today = new.today(now)

    var moved: [Star?: Int] = [:]
    for (id, was, it) in Self.differ(todos, new.todos) {
      let from = star(Table.tasks, id)
      switch (was, it) {
      case (nil, let it?): out.append(.init(.born, .todo(id), star: from, strength: it.mass(now)))
      case (_?, nil):
        // (with its list it goes as one thing)
        if was?.list.map({ taskLists[$0] != nil && new.taskLists[$0] == nil }) != true {
          out.append(.init(.eat, .todo(id), star: from))
        }
      case (let was?, let it?):
        if it.isDone != was.isDone {
          out.append(
            .init(it.isDone ? .nova : .back, .todo(id), star: from, strength: it.mass(now)))
        } else if was.isOverdue(today), it.due == today, it.list == nil {
          moved[from, default: 0] += 1
        } else {
          out.append(.init(.glint, .todo(id), star: from))
        }
      case (nil, nil): break
      }
    }
    for (from, count) in moved.sorted(by: { ($0.key?.number ?? -1) < ($1.key?.number ?? -1) }) {
      out.append(.init(.comet, .day(today), star: from, count: count))
    }
    if let last = out.last(where: { $0.kind == .nova }), new.todayTodos(today).isClear,
      !todayTodos(today).isClear
    {
      out.append(.init(.arms, .day(today), star: last.star))
    }

    for (id, was, it) in Self.differ(goals, new.goals) {
      guard let list = (it ?? was)?.list else { continue }
      let from = star(Table.goals, id)
      let about = SkyEvent.About.goal(id, list: list)
      if let was, let it {
        if it.isReached, !was.isReached {
          out.append(.init(.collide, about, star: from))
        } else if it.measure.isCounted, it.amount > was.amount {
          let share = it.measure.total.map { (it.amount - was.amount) / $0 } ?? 0.1
          out.append(.init(.arm, about, star: from, strength: Progress.clamp(share)))
        } else {
          out.append(.init(was.isReached && !it.isReached ? .back : .glint, about, star: from))
        }
      } else if it != nil {
        out.append(.init(.born, about, star: from))
      } else if new.goalLists[list] != nil {
        out.append(.init(.eat, about, star: from))
      }
    }

    var keys: [RoutineLog.Key] = []
    if logs != new.logs {
      keys = Set(logs.keys).union(new.logs.keys).filter { logs[$0] != new.logs[$0] }
        .sorted { ($0.day, $0.routine) < ($1.day, $1.routine) }
    }
    var whole: Set<Day> = []
    for key in keys {
      // (a routine that was written anew took its days along)
      guard let routine = new.routines[key.routine], routines[key.routine] == routine else {
        continue
      }
      let (was, it) = (routine.share(logs[key]), routine.share(new.logs[key]))
      let from = star(Table.logs, key.text)
      let about = SkyEvent.About.routine(key.routine)
      if it >= 1, was < 1 {
        if (new.share(on: key.day) ?? 0) >= 1, (share(on: key.day) ?? 0) < 1 {
          if whole.insert(key.day).inserted {
            out.append(.init(.meteor, .day(key.day), star: from))
          }
        } else {
          out.append(.init(.shoot, about, star: from))
        }
      } else {
        out.append(.init(was >= 1 && it < 1 ? .back : .glint, about, star: from))
      }
    }

    func others<T: Equatable>(
      _ old: [String: T], _ new: [String: T], _ table: String,
      _ about: (String) -> SkyEvent.About
    ) {
      for (id, was, it) in Self.differ(old, new) {
        let kind: SkyEvent.Kind = was == nil ? .born : it == nil ? .eat : .glint
        out.append(.init(kind, about(id), star: star(table, id)))
      }
    }
    others(taskLists, new.taskLists, Table.taskLists) { .list($0) }
    others(goalLists, new.goalLists, Table.goalLists) { .list($0) }
    others(routines, new.routines, Table.routines) { .routine($0) }
    others(events, new.events, Table.events) { .date($0) }
    others(quotes, new.quotes, Table.quotes) { .quote($0) }
    for (id, was, it) in Self.differ(sites, new.sites) {
      // (into the nuclear list a site is pulled in)
      let isPulled = was == nil && it?.list == .nuclear
      out.append(.init(isPulled ? .eat : .glint, .site(id), star: star(Table.sites, id)))
    }
    if focus != new.focus {
      let isArmed = new.focus.nuclearListOn && !focus.nuclearListOn
      out.append(
        .init(isArmed ? .embers : .glint, .settings, star: star(Table.one, Table.focusSettings)))
    }
    if preferences != new.preferences {
      out.append(.init(.glint, .settings, star: star(Table.one, Table.settings)))
    }
    return out + timer.sky(to: new.timer, star: star(Table.one, Table.timer), now: now)
  }

  private static func differ<T: Equatable>(_ old: [String: T], _ new: [String: T])
    -> [(id: String, was: T?, now: T?)]
  {
    guard old != new else { return [] }
    return Set(old.keys).union(new.keys).sorted().compactMap { id in
      let (was, it) = (old[id], new[id])
      return was == it ? nil : (id, was, it)
    }
  }
}

extension FocusTimer {
  /// What the sky plays as the timer becomes another, whoever pressed. A phase that ended longer ago than 20 s was not
  /// seen ending.
  func sky(to new: FocusTimer, star: Star?, now: Moment) -> [SkyEvent] {
    func onBreak(_ it: FocusTimer) -> Bool {
      it.phase.isBreak && (it.status == .running || it.status == .paused)
    }
    guard new.version >= version else { return [] }
    var out: [SkyEvent] = []
    if new.lastAt != lastAt, let at = new.lastAt, now - at < 20_000 {
      // (the clock belongs to nobody)
      out.append(.init(new.lastPhase == .focus ? .shell : .out, .timer))
    }
    if new.blocks, !blocks { out.append(.init(.gather, .timer, star: star)) }
    if onBreak(new), !onBreak(self) { out.append(.init(.snow, .timer, star: star)) }
    if out.isEmpty, new.phase == phase {
      if status == .running, new.status == .paused { out = [.init(.gather, .timer, star: star)] }
      if status == .paused, new.status == .running { out = [.init(.out, .timer, star: star)] }
    }
    if out.isEmpty, status != .idle, new.status == .idle {
      out = [.init(.embers, .timer, star: star)]
    }
    return out
  }
}

/// The same number for the same id on every device (packages/shared/src/hash.ts).
enum Hash {
  static func of(_ text: String, _ salt: UInt32 = 0) -> UInt32 {
    var h: UInt32 = 0x811C_9DC5 ^ salt
    for unit in text.utf16 { h = (h ^ UInt32(unit)) &* 0x0100_0193 }
    h ^= h >> 16
    h = h &* 0x85EB_CA6B
    h ^= h >> 13
    h = h &* 0xC2B2_AE35
    return h ^ (h >> 16)
  }
  static func unit(_ text: String, _ salt: UInt32 = 0) -> Double {
    Double(of(text, salt)) / 4_294_967_296
  }
}
