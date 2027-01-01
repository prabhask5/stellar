import Core
import Foundation
import Synchronization
import Wire

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

// An invented planner: for the steps of the app, and for the tests of Core. Nothing in it is anybody's. The app's copy of
// this file stands inside `#if STEPS`.

enum World {
  /// Thursday, 31 December 2026, two minutes past four in the afternoon.
  static let today = Day(year: 2026, month: 12, day: 31)
  static let zone = "Europe/Lisbon"
  static let now = at(0, 16, 2)
  static let passcode = "314159"
  static let token = "sp_FAKE8Kq000000000000000000000000"
  static let address = "planner.example.com"
  static let iPhone = id("device", 1)

  /// So many days from today, at a time.
  static func at(_ days: Int, _ hour: Int, _ minute: Int = 0) -> Moment {
    Moment(day: today + days, minutes: hour * 60 + minute, in: zone)
  }
  /// The same each time.
  static func id(_ kind: String, _ n: Int) -> String {
    let all = ["task", "list", "goal", "planet", "routine", "date", "quote", "session", "device"]
    let hex = String(n, radix: 16)
    return
      "0000000\((all.firstIndex(of: kind) ?? 9) + 1)-0000-4000-8000-"
      + String(repeating: "0", count: 12 - hex.count) + hex
  }

  static let contents: Contents = {
    var it = Contents()
    it.preferences.zone = zone
    it.preferences.birthdate = Day(year: 1991, month: 4, day: 12)
    it.preferences.lifespan = 85
    it.focus.startsBreaks = true

    for (n, list) in [("🛒", "Groceries"), ("📚", "Reading list"), ("✈️", "Trip to Lisbon")]
      .enumerated()
    {
      let one = ItemList(
        id: id("list", n), kind: .tasks, name: list.1, emoji: list.0, order: Double(n + 1) * 1024,
        createdAt: at(-60, 9, n))
      it.taskLists[one.id] = one
    }
    var n = 0
    func task(
      _ name: String, _ due: Int? = nil, _ time: TimeOfDay? = nil, note: String? = nil,
      list: Int? = nil, done: Bool = false, waited days: Int = 1
    ) {
      n += 1
      let one = Todo(
        id: id("task", n), name: name, note: note, due: due.map { today + $0 }, time: time,
        list: list.map { id("list", $0) }, isDone: done, doneAt: done ? at(0, 8, 20) : nil,
        order: Double(n) * 1024, createdAt: at(-days, 9, n))
      it.todos[one.id] = one
    }
    task("Reply to the landlord", -1, waited: 12)
    task("Call the dentist", 0, TimeOfDay(15, 30), waited: 3)
    task("Plan the week", 0, note: "Three outcomes, not thirty tasks.", waited: 5)
    task("Review pull requests", 0)
    task("Morning pages", 0, done: true)
    task("Pick up the prints", 2, TimeOfDay(17, 0))
    task("Water the plants", 4)
    task("Renew the passport", waited: 30)
    for name in ["Oat milk", "Lemons", "Olive oil"] { task(name, list: 0) }
    task("Bread", list: 0, done: true)
    for name in ["The Left Hand of Darkness", "Invisible Cities", "Piranesi"] {
      task(name, list: 1)
    }
    for name in ["Book the tram tour", "Adapter plugs", "Tell the neighbours"] {
      task(name, list: 2)
    }

    let planets: [(String, String, [(String, Double?, Double, String?)])] = [
      (
        "🏃", "Health",
        [
          ("Run 500 km", 500, 412, "km"), ("Swim across the lake", nil, 0, nil),
          ("Sleep before midnight for a month", nil, 1, nil),
        ]
      ),
      (
        "📖", "Learning",
        [
          ("Read 20 books", 20, 17, "books"), ("Finish the Portuguese course", nil, 1, nil),
          ("Learn one piano piece by heart", nil, 1, nil),
        ]
      ),
      ("🏡", "Home", [("Paint the hallway", nil, 0, nil), ("Build the bookshelf", nil, 0, nil)]),
      (
        "🌍", "See the world",
        [("Visit 5 new cities", 5, 6, "cities"), ("See the northern lights", nil, 1, nil)]
      ),
    ]
    var goal = 0
    for (n, (emoji, name, goals)) in planets.enumerated() {
      let list = ItemList(
        id: id("planet", n), kind: .goals, name: name, emoji: emoji, order: Double(n + 1) * 1024,
        createdAt: at(-90, 9, n))
      it.goalLists[list.id] = list
      for (name, total, amount, unit) in goals {
        goal += 1
        let isDone = total.map { amount >= $0 } ?? (amount > 0)
        it.goals[id("goal", goal)] = Goal(
          id: id("goal", goal), list: list.id, name: name,
          measure: total.map { .count(of: $0, unit: unit) } ?? .tick, amount: amount,
          isDone: isDone,
          doneAt: isDone ? at(-9, 12) : nil, order: Double(goal) * 1024,
          createdAt: at(-80, 9, goal))
      }
    }

    let first = Day(year: 2026, month: 10, day: 1)
    let routines = [
      Routine(
        id: id("routine", 1), name: "Meditate", emoji: "🧘", starts: first, order: 1024,
        createdAt: at(-91, 9)),
      Routine(
        id: id("routine", 2), name: "Drink water", emoji: "💧",
        measure: .count(of: 8, unit: "glasses"), starts: first, order: 2048,
        createdAt: at(-91, 9, 1)),
      Routine(
        id: id("routine", 3), name: "Read", emoji: "📖", measure: .count(of: 20, unit: "pages"),
        starts: first, frequency: .weekdays([0, 1, 3, 4]), order: 3072, createdAt: at(-91, 9, 2)),
    ]
    for one in routines { it.routines[one.id] = one }
    let shares = [
      0.62, 1, 0.4, 1, 1, 1, 0.8, 1, 1, 0.7, 1, 0.35, 1, 1, 1, 0.3, 1, 1, 1, 1, 0.75, 1, 1, 1, 1,
      0.8, 1, 0.9, 1, 0.93,
    ]
    func log(_ routine: Int, _ day: Day, _ share: Double) {
      let (one, total) = (routines[routine], routines[routine].measure.total)
      let amount = total.map { ($0 * min(share, 1)).rounded(.down) } ?? (share >= 1 ? 1 : 0)
      guard one.isPlanned(on: day), amount > 0 else { return }
      let log = RoutineLog(routine: one.id, day: day, isDone: amount >= total ?? 1, amount: amount)
      it.logs[log.key] = log
    }
    for n in 0..<(today.number - first.number) {
      let day = first + n
      var left =
        shares[(day.dayOfMonth - 1) % 30] * Double(routines.count { $0.isPlanned(on: day) })
      for routine in 0..<3 where routines[routine].isPlanned(on: day) {
        let part = routine == 0 ? (left >= 1 ? 1 : 0) : min(left, 1)
        log(routine, day, part)
        left -= part
      }
    }
    log(1, today, 5 / 8)

    for (n, (emoji, name, day, time)) in [
      ("🏃", "Half marathon", 12, TimeOfDay(9, 0)), ("✈️", "Lisbon trip", 50, nil),
      ("🎓", "Thesis deadline", 104, nil), ("🎂", "Ada’s birthday", -11, nil),
    ].enumerated() as EnumeratedSequence<[(String, String, Int, TimeOfDay?)]> {
      it.events[id("date", n)] = DateEvent(
        id: id("date", n), name: name, emoji: emoji, day: today + day, time: time)
    }

    for (list, sites) in [
      (BlockList.focus, ["news.example.com", "instagram.com", "x.com", "youtube.com"]),
      (.nuclear, ["twitch.tv", "netflix.com", "discord.com", "reddit.com", "tiktok.com"]),
    ] {
      for (n, site) in sites.enumerated() {
        let one = BlockedSite(list: list, site: site, createdAt: at(-20 + n, 12))
        it.sites[one.id] = one
      }
    }
    it.quotes[id("quote", 1)] = Quote(
      id: id("quote", 1),
      text: "What we do every day matters more than what we do once in a while.",
      isBuiltIn: true, createdAt: at(-90, 9))
    it.quotes[id("quote", 2)] = Quote(
      id: id("quote", 2), text: "Somewhere, something incredible is waiting to be known.",
      author: "Carl Sagan", createdAt: at(-30, 9))

    var session = 0
    func over(_ phase: Phase, _ day: Int, _ hour: Int, _ minute: Int, _ length: Int, _ actual: Int)
    {
      session += 1
      let from = at(day, hour, minute)
      it.sessions[id("session", session)] = FocusSession(
        id: id("session", session), startedAt: from,
        endedAt: Moment(ms: from.ms + Int64(actual) * 60_000), phase: phase, planned: length * 60,
        actual: actual * 60, isComplete: actual == length, round: 1)
    }
    over(.focus, 0, 14, 40, 25, 25)
    over(.shortBreak, 0, 15, 5, 5, 5)
    over(.focus, 0, 15, 10, 25, 13)
    over(.focus, -1, 9, 20, 25, 25)
    over(.focus, -1, 8, 50, 25, 25)
    over(.longBreak, -1, 8, 35, 15, 15)
    for (day, minutes) in [
      (-3, 63), (-4, 100), (-5, 25), (-6, 75), (-8, 50), (-9, 75), (-10, 50), (-12, 100), (-15, 50),
      (-16, 25), (-20, 75), (-24, 100), (-28, 50),
    ] {
      var (left, hour) = (minutes, 9)
      while left > 0 {
        over(.focus, day, hour, 0, 25, min(left, 25))
        left -= 25
        hour += 1
      }
    }

    it.devices = [
      iPhone: Device(
        id: iPhone, name: "Ada’s iPhone", kind: .ios, star: Star(0), lastSeen: now, isOnline: true),
      id("device", 2): Device(
        id: id("device", 2), name: "Laptop", kind: .web, star: Star(1), lastSeen: at(0, 15, 58),
        isOnline: true),
      id("device", 3): Device(
        id: id("device", 3), name: "Tablet", kind: .pwa, star: Star(2), lastSeen: at(-2, 21, 10),
        isOnline: false),
    ]
    return it
  }()

  /// What lies in *Kept here*.
  static let kept = [
    KeptWords(
      id: "kept-1", what: "A task", words: "Buy tickets for the 31st of February",
      why: .refused("There is no such day."), at: at(0, 11, 20)),
    KeptWords(
      id: "kept-2", what: "A task", words: "Ask about the key for the cellar too",
      why: .refused("It was deleted meanwhile. The words stay here."), canSend: false,
      at: at(-1, 18, 2)),
    KeptWords(
      id: "kept-3", what: "A task", words: "Call the dentist about Thursday",
      why: .twice(stands: "Call the dentist about Friday"), at: at(-1, 9, 12)),
  ]

  static var account: Account? {
    (try? Address(typed: address)).map { Account(address: $0, token: token) }
  }

  /// Answers for the server what Settings asks for. Its list of tokens, passkeys and devices is its own, and what is
  /// taken off it is gone.
  final class Desk: Transport {
    struct State {
      var passcode = World.passcode
      var tries = 0
      /// Counts the requests, for the ids of what is made.
      var made = 0
      var takesProof = true
      var tables = 20
      var answers = true
      /// How long each answer takes.
      var takes = Duration.zero
      var tokens: [(id: String, name: String, hint: String, used: Moment?)] = [
        ("k1", "iPhone app", "sp_7Qd2", at(0, 15, 50)), ("k2", "Shortcut", "sp_mX41", at(-28, 10)),
      ]
      var passkeys: [(id: String, name: String)] = [("p1", "Laptop")]
      var devices = World.contents.devices
    }
    let state: Mutex<State>
    init(_ change: (inout State) -> Void = { _ in }) {
      var state = State()
      change(&state)
      self.state = Mutex(state)
    }

    func pour(_ request: URLRequest) async throws -> Pouring {
      throw URLError(.cannotConnectToHost)
    }
    func answer(_ request: URLRequest) async throws -> Reply {
      let (answers, takes) = state.withLock { ($0.answers, $0.takes) }
      if takes > .zero { try await Task.sleep(for: takes) }
      guard answers else { throw URLError(.cannotConnectToHost) }
      let path = (request.url?.path ?? "").replacingOccurrences(of: "/api/", with: "")
      let body = request.httpBody.flatMap { JSON(parsing: $0) } ?? [:]
      return settle(request.httpMethod ?? "GET", path, body)
        ?? Self.no(404, "not_found", "Not found.")
    }

    static func yes(_ it: JSON, _ status: Int = 200) -> Reply {
      Reply(status: status, headers: ["Content-Type": "application/json"], body: it.data)
    }
    static func no(_ status: Int, _ code: String, _ words: String, after: Int? = nil) -> Reply {
      var headers = ["Content-Type": "application/json"]
      if let after { headers["Retry-After"] = String(after) }
      let said: JSON = ["error": ["code": .text(code), "message": .text(words)]]
      return Reply(status: status, headers: headers, body: said.data)
    }

    /// Nil: it is none of Settings'.
    func settle(_ method: String, _ path: String, _ body: JSON) -> Reply? {
      let parts = path.split(separator: "/").map(String.init)
      let last = parts.last ?? ""
      return state.withLock { it in
        let needsProof =
          path.hasSuffix("/read") || parts.contains("tokens") || path == "v1/auth/logout-everywhere"
          || path == "v1/auth/passcode/change" || path == "setup/verify"
          || (method == "DELETE"
            && (parts.contains("passkeys") || parts.contains("devices") && last != World.iPhone))
        if needsProof, let no = Self.proof(&it, body) { return no }
        switch (method, parts.dropLast().last ?? "", last) {
        case ("GET", _, "instance"):
          var all: [String: JSON] = [
            "name": "Stellar", "version": "1.5.0", "api_version": 1, "configured": true,
            "passcode_length": .int(Int64(it.passcode.count)),
            "supabaseUrl": "https://data.example.com", "push_key": "FAKE",
          ]
          if it.takesProof { all["proof"] = ["passcode"] }
          return Self.yes(.object(all))
        case ("GET", "v1", "devices"):
          return Self.yes([
            "data": .list(it.devices.values.sorted { $0.id < $1.id }.map(Self.device))
          ])
        case ("POST", "v1", "devices"):
          return it.devices[World.iPhone].map { Self.yes(Self.device($0), 201) }
        case ("DELETE", "devices", let id):
          return it.devices.removeValue(forKey: id) == nil
            ? Self.no(404, "not_found", "Not found.") : Self.yes(["ok": true])
        case ("POST", "tokens", "read"):
          return Self.yes([
            "data": .list(
              it.tokens.map {
                [
                  "id": .text($0.id), "name": .text($0.name), "hint": .text($0.hint),
                  "created_at": .text(at(-40, 9).text),
                  "last_used_at": $0.used.map { .text($0.text) } ?? .null,
                  "current": .bool($0.id == "k1"),
                ]
              })
          ])
        case ("POST", "v1", "tokens"):
          it.made += 1
          let id = "k-new-\(it.made)"
          it.tokens.insert((id, body["name"]?.text ?? "", "sp_9aTz", nil), at: 0)
          return Self.yes(
            [
              "id": .text(id), "name": body["name"] ?? "", "hint": "sp_9aTz",
              "created_at": .text(World.now.text), "last_used_at": .null,
              "token": "sp_FAKE9aTz00000000000000000000000000000",
            ], 201)
        case ("DELETE", "tokens", let id):
          let was = it.tokens.count
          it.tokens.removeAll { $0.id == id }
          return was == it.tokens.count
            ? Self.no(404, "not_found", "Not found.") : Self.yes(["ok": true])
        case ("POST", "passkeys", "read"):
          return Self.yes([
            "data": .list(
              it.passkeys.map {
                [
                  "id": .text($0.id), "name": .text($0.name), "host": .text(World.address),
                  "created_at": .text(at(-90, 9).text), "last_used_at": .text(at(-1, 9).text),
                ]
              })
          ])
        case ("DELETE", "passkeys", let id):
          it.passkeys.removeAll { $0.id == id }
          return Self.yes(["ok": true])
        case ("POST", _, "logout-everywhere"):
          it.devices = it.devices.filter { $0.key == World.iPhone }
          return Self.yes(["ok": true])
        case ("POST", "passcode", "change"):
          it.passcode = body["new_passcode"]?.text ?? it.passcode
          return Self.yes(["ok": true, "passcode_version": 2])
        case ("GET", "setup", "connection"):
          return Self.yes([
            "supabaseUrl": "https://data.example.com", "reachable": true,
            "schemaVersion": .int(Int64(it.tables)), "latestSchemaVersion": 20,
            "upToDate": .bool(it.tables == 20), "updates": "itself", "hasDatabaseUrl": true,
            "resetPasscodeEnv": false, "publicAppUrl": .text("https://" + World.address),
            "version": "1.5.0",
          ])
        case ("POST", "setup", "connect"):
          let checks = [
            ("url", "The address answers"), ("keys", "The keys are right"),
            ("tables", "The tables are there"), ("live", "Changes are heard"),
          ]
          return Self.yes([
            "ok": true, "saved": false,
            "checks": .list(
              checks.map {
                ["id": .text($0.0), "label": .text($0.1), "ok": true, "message": "Works."]
              }),
          ])
        case ("POST", "setup", "migrate"):
          it.tables = 20
          let lines = #"{"type":"plan","migrations":[]}"# + "\n" + #"{"type":"result","ok":true}"#
          return Reply(
            status: 200, headers: ["Content-Type": "application/x-ndjson"], body: Data(lines.utf8))
        case ("POST", "sql", "read"):
          return Reply(
            status: 200, headers: ["Content-Type": "text/plain"],
            body: Data("-- Stellar\ncreate table if not exists sp_tasks ();\n".utf8))
        case ("POST", "setup", "verify"): return Self.yes(["ok": true])
        case ("GET", "v1", "export"):
          return Self.yes([
            "format": "stellar-planner-export", "format_version": 1,
            "exported_at": .text(World.now.text),
          ])
        case ("POST", "v1", "import"): return Self.yes(["tasks": 300, "goals": 12])
        default: return nil
        }
      }
    }

    private static func proof(_ it: inout State, _ body: JSON) -> Reply? {
      guard it.takesProof else { return no(403, "forbidden", "Not for a token.") }
      guard let typed = body["proof"]?["passcode"]?.text else {
        return no(403, "needs_proof", "This needs your passcode.")
      }
      guard it.tries < 5 else { return no(429, "wait", "Too many tries.", after: 30) }
      guard typed == it.passcode else {
        it.tries += 1
        return it.tries < 5
          ? no(403, "wrong_passcode", "Not that one.")
          : no(429, "wait", "Too many tries.", after: 30)
      }
      it.tries = 0
      return nil
    }
    static func device(_ it: Device) -> JSON {
      [
        "id": .text(it.id), "name": .text(it.name), "kind": .text(it.kind.rawValue),
        "star": it.star.map { .int(Int64($0.number)) } ?? .null,
        "last_seen_at": .text((it.lastSeen ?? World.now).text),
        "created_at": .text(at(-90, 9).text),
        "revoked_at": .null, "online": it.isOnline.map(JSON.bool) ?? .null,
      ]
    }
  }
}
