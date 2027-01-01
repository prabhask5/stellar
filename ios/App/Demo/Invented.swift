#if STEPS
  import Core
  import Foundation
  import Wire

  /// An invented planner, the same each time: Thursday, 31 December 2026, at four in the afternoon.
  nonisolated enum Invented {
    static let zone = "Europe/Lisbon"
    static let today = Day(year: 2026, month: 12, day: 31)
    static let now = at(today, 16)
    static let account = (try? Address(typed: "planner.example.com")).map {
      Account(address: $0, token: "sp_FAKE7Qd20000000000000000000000000000")
    }
    static func at(_ day: Day, _ hour: Int, _ minute: Int = 0) -> Moment {
      Moment(day: day, minutes: hour * 60 + minute, in: zone)
    }

    static func contents(_ change: (inout Contents) -> Void = { _ in }) -> Contents {
      var it = Contents()
      it.preferences.zone = zone
      it.preferences.birthdate = Day(year: 1991, month: 4, day: 12)
      it.preferences.lifespan = 85
      lists(&it)
      goals(&it)
      routines(&it)
      focus(&it)
      for (at, one) in [
        ("This iPhone", 0, true), ("Laptop", 1, true), ("Old tablet", 2, false),
      ].enumerated() {
        let id = "device-\(at)"
        it.devices[id] = Device(
          id: id, name: one.0, kind: at == 0 ? .ios : .web, star: Star(one.1),
          lastSeen: self.at(one.2 ? today : Day(year: 2026, month: 12, day: 3), 15, 58),
          isOnline: one.2)
      }
      for (at, one) in [
        ("What we do every day matters more than what we do once in a while.", "", true),
        ("Somewhere, something incredible is waiting to be known.", "Carl Sagan", false),
      ].enumerated() {
        it.quotes["quote-\(at)"] = Quote(
          id: "quote-\(at)", text: one.0, author: one.1, isBuiltIn: one.2,
          createdAt: self.at(today - 40, 9))
      }
      change(&it)
      return it
    }

    private static func lists(_ it: inout Contents) {
      var order = 0.0
      func todo(
        _ id: String, _ name: String, _ due: Int? = nil, _ time: TimeOfDay? = nil,
        note: String? = nil, list: String? = nil, done: Bool = false, waited: Int = 2
      ) {
        order += Rank.step
        it.todos[id] = Todo(
          id: id, name: name, note: note, due: due.map { today + $0 }, time: time, list: list,
          isDone: done, doneAt: done ? at(today, 8, 5) : nil, order: order,
          createdAt: at(today - waited, 9))
      }
      todo("landlord", "Reply to the landlord", -1, waited: 9)
      todo("dentist", "Call the dentist", 0, TimeOfDay(15, 30))
      todo("week", "Plan the week", 0, note: "Three outcomes, not thirty tasks.", waited: 6)
      todo("reviews", "Review pull requests", 0)
      todo("pages", "Morning pages", 0, done: true)
      todo("prints", "Pick up the prints", 2, TimeOfDay(17, 0))
      todo("plants", "Water the plants", 4)
      todo("passport", "Renew the passport", waited: 30)
      for (id, emoji, name, names) in [
        ("groceries", "🛒", "Groceries", ["Oat milk", "Lemons", "Olive oil", "Bread"]),
        (
          "reading", "📚", "Reading list",
          ["The Left Hand of Darkness", "Invisible Cities", "Piranesi"]
        ),
        (
          "lisbon", "✈️", "Trip to Lisbon",
          ["Book the tram tour", "Adapter plugs", "Tell the neighbours"]
        ),
      ] {
        order += Rank.step
        it.taskLists[id] = ItemList(
          id: id, kind: .tasks, name: name, emoji: emoji, order: order,
          createdAt: at(today - 60, 9))
        for name in names { todo("\(id)-\(name)", name, list: id, done: name == "Bread") }
      }
    }

    private static func goals(_ it: inout Contents) {
      var order = 0.0
      func list(_ id: String, _ emoji: String, _ name: String) {
        order += Rank.step
        it.goalLists[id] = ItemList(
          id: id, kind: .goals, name: name, emoji: emoji, order: order,
          createdAt: at(today - 300, 9))
      }
      func goal(
        _ list: String, _ name: String, _ amount: Double = 0, of total: Double? = nil,
        _ unit: String? = nil, done: Bool = false
      ) {
        order += Rank.step
        let id = "\(list)-\(name)"
        it.goals[id] = Goal(
          id: id, list: list, name: name,
          measure: total.map { .count(of: $0, unit: unit) } ?? .tick, amount: amount,
          isDone: done, doneAt: done ? at(today - 12, 18) : nil, order: order,
          createdAt: at(today - 300, 9))
      }
      list("health", "🏃", "Health")
      goal("health", "Run 500 km", 412, of: 500, "km")
      goal("health", "Swim across the lake")
      goal("health", "Sleep before midnight for a month", done: true)
      list("learning", "📖", "Learning")
      goal("learning", "Read 20 books", 17, of: 20, "books")
      goal("learning", "Finish the Portuguese course", done: true)
      goal("learning", "Learn one piano piece by heart", done: true)
      list("home", "🏡", "Home")
      goal("home", "Paint the hallway")
      goal("home", "Build the bookshelf")
      list("world", "🌍", "See the world")
      goal("world", "Visit 5 new cities", 6, of: 5, "cities", done: true)
      goal("world", "See the northern lights", done: true)
      for (id, emoji, name, day, time) in [
        ("run", "🏃", "Half marathon", Day(year: 2027, month: 1, day: 12), TimeOfDay(9, 0)),
        ("trip", "✈️", "Lisbon trip", Day(year: 2027, month: 2, day: 19), nil),
        ("thesis", "🎓", "Thesis deadline", Day(year: 2027, month: 4, day: 14), nil),
        ("ada", "🎂", "Ada’s birthday", Day(year: 2026, month: 12, day: 20), nil),
      ] {
        it.events[id] = DateEvent(id: id, name: name, emoji: emoji, day: day, time: time)
      }
    }

    private static func routines(_ it: inout Contents) {
      let begins = Day(year: 2026, month: 10, day: 1)
      it.routines["meditate"] = Routine(
        id: "meditate", name: "Meditate", emoji: "🧘", starts: begins, order: 1024,
        createdAt: at(begins, 9))
      it.routines["water"] = Routine(
        id: "water", name: "Drink water", emoji: "💧", measure: .count(of: 8, unit: "glasses"),
        starts: begins, order: 2048, createdAt: at(begins, 9))
      it.routines["read"] = Routine(
        id: "read", name: "Read", emoji: "📖", measure: .count(of: 20, unit: "pages"),
        starts: begins, frequency: .weekdays([0, 1, 3, 4]), order: 3072,
        createdAt: at(begins, 9))
      // (how much of each day of December was done, then the same again for the months before)
      let shares = [
        0.62, 1, 0.4, 1, 1, 1, 0.8, 1, 1, 0.7, 1, 0.35, 1, 1, 1, 0.3, 1, 1, 1, 1, 0.75, 1, 1, 1, 1,
        0.8, 1, 0.9, 1, 0.93,
      ]
      for back in 1...91 {
        let day = today - back
        let share = shares[((day.dayOfMonth - 1) % 30 + 30) % 30]
        func log(_ routine: String, _ amount: Double, _ isDone: Bool) {
          let log = RoutineLog(routine: routine, day: day, isDone: isDone, amount: amount)
          it.logs[log.key] = log
        }
        log("meditate", 0, share > 0.5)
        log("water", (8 * (share >= 1 ? 1 : share * 0.9)).rounded(), share >= 1)
        if [0, 1, 3, 4].contains(day.weekday) {
          log("read", (20 * (share >= 1 ? 1 : share * 0.8)).rounded(), share >= 1)
        }
      }
      let water = RoutineLog(routine: "water", day: today, isDone: false, amount: 5)
      it.logs[water.key] = water
    }

    private static func focus(_ it: inout Contents) {
      it.focus.startsBreaks = true
      let all: [(Int, Int, Int, Phase, Int, Bool)] = [
        (0, 14, 40, .focus, 25, true), (0, 15, 5, .shortBreak, 5, true),
        (0, 15, 10, .focus, 13, false), (1, 9, 20, .focus, 25, true),
        (1, 8, 50, .focus, 25, true), (1, 8, 35, .longBreak, 15, true),
        (2, 10, 0, .focus, 25, true), (3, 10, 0, .focus, 50, true), (3, 11, 0, .focus, 50, true),
        (4, 9, 0, .focus, 25, true), (5, 9, 0, .focus, 50, true), (5, 11, 0, .focus, 25, true),
        (6, 9, 0, .focus, 50, true), (8, 9, 0, .focus, 25, true), (11, 9, 0, .focus, 75, true),
        (15, 9, 0, .focus, 40, true), (19, 9, 0, .focus, 60, true), (24, 9, 0, .focus, 75, true),
      ]
      for (n, one) in all.enumerated() {
        let begins = at(today - one.0, one.1, one.2)
        it.sessions["session-\(n)"] = FocusSession(
          id: "session-\(n)", startedAt: begins,
          endedAt: Moment(ms: begins.ms + Int64(one.4) * 60_000), phase: one.3,
          planned: (one.3 == .focus ? 25 : one.4) * 60, actual: one.4 * 60, isComplete: one.5,
          round: 1)
      }
      for (n, site) in [
        "youtube.com", "x.com", "instagram.com", "news.example.com",
      ].enumerated() {
        it.sites["focus-\(site)"] = BlockedSite(
          id: "focus-\(site)", list: .focus, site: site, createdAt: at(today - 20 - n, 9))
      }
      for (n, site) in [
        "tiktok.com", "reddit.com", "discord.com", "netflix.com", "twitch.tv",
      ].enumerated() {
        it.sites["nuclear-\(site)"] = BlockedSite(
          id: "nuclear-\(site)", list: .nuclear, site: site, createdAt: at(today - 20 - n, 9))
      }
    }

    static func timer(
      _ status: FocusTimer.Status, _ phase: Phase = .focus, left: Double, of minutes: Double,
      round: Int = 1
    ) -> FocusTimer {
      var it = FocusTimer()
      it.status = status
      it.phase = phase
      it.round = round
      it.version = 7
      it.total = Int64(minutes * 60_000)
      if status == .running {
        it.endsAt = Moment(ms: now.ms + Int64(left * 60_000))
        it.startedAt = Moment(ms: now.ms - Int64((minutes - left) * 60_000))
      } else if status == .paused {
        it.left = Int64(left * 60_000)
      }
      it.session = "session-now"
      return it
    }
    static let kept = [
      KeptWords(
        id: "k1", what: "A task", words: "Buy tickets for the 31st of February",
        why: .refused("There is no such day."), at: now),
      KeptWords(
        id: "k2", what: "A note", words: "Ask about the key for the cellar too",
        why: .refused("Its task was deleted on another device. Your words are kept."),
        canSend: false, at: now),
      KeptWords(
        id: "k3", what: "A task", words: "Call the dentist about Friday",
        why: .twice(stands: "Call the dentist about Thursday"), at: now),
    ]
  }

  /// A server that is not there. Its passcode is 123456, and everything that is asked it knows.
  nonisolated struct InventedServer: Transport {
    enum Way: Sendable { case fine, noSignal, behind, silent }
    var way = Way.fine

    func pour(_ request: URLRequest) async throws -> Pouring { throw URLError(.timedOut) }

    func answer(_ request: URLRequest) async throws -> Reply {
      if way == .noSignal { throw URLError(.notConnectedToInternet) }
      if way == .silent { try await Task.sleep(for: .seconds(3600)) }
      let path = (request.url?.path() ?? "").replacing("/api/", with: "")
      let sent = request.httpBody.flatMap { try? JSONDecoder().decode(JSON.self, from: $0) }
      if let proof = sent?["proof"], proof["passcode"]?.text != "123456" {
        return say(403, #"{"error":{"code":"wrong_passcode","message":"Not that one."}}"#)
      }
      switch (request.httpMethod ?? "GET", path) {
      case ("GET", "v1/instance"):
        return say(
          200,
          #"{"name":"Stellar","version":"1.6.0","api_version":1,"configured":true,"proof":["passcode"],"passcode_length":6}"#
        )
      case ("GET", "v1/devices"):
        return say(
          200,
          #"{"devices":[{"id":"device-0","name":"This iPhone","kind":"ios","star":0,"online":true,"current":true,"last_seen_at":"2026-12-31T15:58:00Z","created_at":"2026-12-01T09:12:00Z"},{"id":"device-1","name":"Laptop","kind":"web","star":1,"online":true,"current":false,"last_seen_at":"2026-12-31T15:58:00Z","created_at":"2026-05-12T09:12:00Z"},{"id":"device-2","name":"Old tablet","kind":"web","star":2,"online":false,"current":false,"last_seen_at":"2026-12-03T09:12:00Z","created_at":"2026-05-12T09:12:00Z"}]}"#
        )
      case ("POST", "v1/tokens/read"):
        return say(
          200,
          #"{"tokens":[{"id":"k1","name":"iPhone app","hint":"sp_7Qd2","current":true,"created_at":"2026-12-01T09:12:00Z","last_used_at":"2026-12-31T15:58:00Z"},{"id":"k2","name":"Shortcut","hint":"sp_mX41","current":false,"created_at":"2026-11-01T09:12:00Z","last_used_at":"2026-12-03T09:12:00Z"}]}"#
        )
      case ("POST", "v1/tokens"):
        return say(
          201,
          #"{"id":"k3","name":"Shortcut","hint":"sp_FAKE","token":"sp_FAKEFAKEFAKEFAKE0000000000000000","current":false,"created_at":"2026-12-31T16:00:00Z","last_used_at":null}"#
        )
      case ("POST", "v1/auth/passkeys/read"):
        return say(
          200,
          #"{"passkeys":[{"id":"p1","name":"Laptop","host":"planner.example.com","created_at":"2026-10-02T09:12:00Z","last_used_at":"2026-12-30T09:12:00Z"}]}"#
        )
      case ("GET", "setup/connection"):
        return say(
          200,
          "{\"supabaseUrl\":\"https://database.example.com\",\"reachable\":true,\"schemaVersion\":\(way == .behind ? 17 : 19),\"latestSchemaVersion\":19,\"upToDate\":\(way != .behind),\"updates\":\"itself\",\"appSecretSource\":\"file\",\"hasDatabaseUrl\":true,\"resetPasscodeEnv\":false,\"publicAppUrl\":\"https://planner.example.com\",\"version\":\"1.6.0\"}"
        )
      case ("POST", "setup/connect"):
        let checks = [
          "Your server answers", "The publishable key works", "The secret key works",
          "The tables are there", "Live updates arrive",
        ].enumerated().map { #"{"id":"\#($0)","label":"\#($1)","ok":true,"message":""}"# }
        return say(200, "{\"ok\":true,\"checks\":[\(checks.joined(separator: ","))]}")
      default: return say(200, #"{"ok":true}"#)
      }
    }
    private func say(_ status: Int, _ body: String) -> Reply {
      Reply(status: status, headers: ["content-type": "application/json"], body: Data(body.utf8))
    }
  }

  /// What a step keeps, it keeps in memory.
  nonisolated final class InventedVault: Vault, @unchecked Sendable {
    private let lock = NSLock()
    private var all: [String: Data] = [:]
    func data(for key: String) -> Data? { lock.withLock { all[key] } }
    func set(_ data: Data?, for key: String) -> Bool {
      lock.withLock { all[key] = data }
      return true
    }
  }
  struct InventedFace: Biometry {
    enum Who: Sendable { case known, stranger, looks, none }
    var who = Who.known
    var isThere: Bool { who != .none }
    func looks(_ why: String) async -> Lock.Looking {
      if who == .looks { try? await Task.sleep(for: .seconds(3600)) }
      if !Moves.isStill { try? await Task.sleep(for: .milliseconds(1300)) }
      return who == .known ? .knew : .failed
    }
  }
#endif
