import Foundation
import Synchronization
import Wire

@testable import Core

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// A planner's server in memory: what the API does (apps/web/app/api/v1, and the rules of its database), and what goes
/// wrong on the way to it.
final class Served: Sendable {
  struct State {
    var tables: [String: [String: Row]] = [:]
    var gone: [(table: String, id: String, at: Int64)] = []
    var steps: Set<String> = []
    var tokens: [String: String?] = [World.token: nil]
    var last: Int64 = 0
    var changes = 0
    var lines: [Int: (token: String, tap: AsyncThrowingStream<Data, any Error>.Continuation)] = [:]
    var count = 0
    var asked: [String] = []
    var bodies: [JSON] = []
    /// Of a request by its method and path: what is answered in its place.
    var instead: (@Sendable (String) -> Reply?)?
    /// Does it, and the answer is lost on the way.
    var loses: (@Sendable (String) -> Bool)?
    var isAway = false
    var takes = Duration.zero
    var knowsLive = true
  }
  let state = Mutex(State())
  let desk = World.Desk()
  /// Its clock is not the phone's.
  private let began = Date()
  private let start: Moment

  init(_ contents: Contents = World.contents, now: Moment = World.now) {
    start = now
    state.withLock { it in
      for (table, rows) in Self.rows(contents) { it.tables[table] = rows }
      for (table, rows) in it.tables {
        for id in rows.keys {
          it.tables[table]?[id]?["updated_at"] = .text((now + -3_600_000).text)
          it.tables[table]?[id]?["changed_by"] = .null
          if table == Table.sites { it.tables[table]?[id]?["id"] = .text("row-" + id) }
        }
      }
    }
  }
  static func rows(_ it: Contents) -> [String: [String: Row]] {
    [
      Table.tasks: it.todos.mapValues(\.row), Table.taskLists: it.taskLists.mapValues(\.row),
      Table.goalLists: it.goalLists.mapValues(\.row), Table.goals: it.goals.mapValues(\.row),
      Table.routines: it.routines.mapValues(\.row),
      Table.logs: Dictionary(uniqueKeysWithValues: it.logs.values.map { ($0.key.text, $0.row) }),
      Table.events: it.events.mapValues(\.row), Table.sites: it.sites.mapValues(\.row),
      Table.quotes: it.quotes.mapValues(\.row), Table.sessions: it.sessions.mapValues(\.row),
      Table.devices: it.devices.mapValues(\.row),
      Table.one: [
        Table.settings: it.preferences.row, Table.timer: it.timer.row,
        Table.focusSettings: it.focus.row,
      ],
    ]
  }

  var now: Moment { start + Int64(Date().timeIntervalSince(began) * 1000) }
  func table(_ name: String) -> [String: Row] { state.withLock { $0.tables[name] ?? [:] } }
  var asked: [String] { state.withLock { $0.asked } }
  /// What the server has, as a planner shows it.
  var contents: Contents {
    var out = Contents()
    for (table, rows) in state.withLock({ $0.tables }) {
      for (id, row) in rows { out.put(table, id, row) }
    }
    return out
  }
  func set(_ change: (inout State) -> Void) { state.withLock { change(&$0) } }
  /// The lines break off.
  func hangUp() {
    for one in state.withLock({ it in
      defer { it.lines = [:] }
      return it.lines
    }).values { one.tap.finish() }
  }

  /// A way to it for one phone, whose signal can go.
  func way(_ token: String = World.token) -> Way { Way(self) }
  final class Way: Transport {
    let server: Served
    private let has = Mutex(true)
    init(_ server: Served) { self.server = server }
    var hasSignal: Bool {
      get { has.withLock { $0 } }
      set {
        has.withLock { $0 = newValue }
        if !newValue { server.hangUp() }
      }
    }
    func answer(_ request: URLRequest) async throws -> Reply {
      guard hasSignal else { throw URLError(.notConnectedToInternet) }
      return try await server.answer(request)
    }
    func pour(_ request: URLRequest) async throws -> Pouring {
      guard hasSignal else { throw URLError(.notConnectedToInternet) }
      return try await server.pour(request)
    }
  }

  // MARK: The wire

  private func answer(_ request: URLRequest) async throws -> Reply {
    let (isAway, takes) = state.withLock { ($0.isAway, $0.takes) }
    if takes > .zero { try await Task.sleep(for: takes) }
    if isAway { throw URLError(.cannotConnectToHost) }
    let method = request.httpMethod ?? "GET"
    let path = (request.url?.path ?? "").replacingOccurrences(of: "/api/", with: "")
    let what = method + " " + path
    let query = Dictionary(
      uniqueKeysWithValues: URLComponents(string: request.url?.absoluteString ?? "")?.queryItems?
        .map { ($0.name, $0.value ?? "") } ?? [])
    let body = request.httpBody.flatMap { JSON(parsing: $0) } ?? [:]
    let token = request.value(forHTTPHeaderField: "Authorization")?.replacingOccurrences(
      of: "Bearer ", with: "")
    let (reply, loses, changed) = state.withLock { it -> (Reply, Bool, Bool) in
      it.asked.append(what)
      it.bodies.append(body)
      if let other = it.instead?(what) { return (other, false, false) }
      if path != "v1/instance" {
        guard let token, it.tokens[token] != nil else {
          return (World.Desk.no(401, "unauthorized", "This token is not known."), false, false)
        }
      }
      let was = it.changes
      let reply = one(
        &it, method, path, query, body, by: token.flatMap { it.tokens[$0] ?? nil }, token)
      return (reply, it.loses?(what) ?? false, it.changes != was)
    }
    if changed { tell() }
    if loses { throw URLError(.networkConnectionLost) }
    return reply
  }

  private func pour(_ request: URLRequest) async throws -> Pouring {
    let token =
      request.value(forHTTPHeaderField: "Authorization")?.replacingOccurrences(
        of: "Bearer ", with: "") ?? ""
    if state.withLock({ $0.isAway }) { throw URLError(.cannotConnectToHost) }
    let (pieces, tap) = AsyncThrowingStream<Data, any Error>.makeStream()
    let (status, n) = state.withLock { it -> (Int, Int) in
      it.asked.append("GET v1/live")
      guard it.knowsLive else { return (404, 0) }
      guard it.tokens[token] != nil else { return (401, 0) }
      it.count += 1
      it.lines[it.count] = (token, tap)
      return (200, it.count)
    }
    guard status == 200 else {
      tap.yield(Data(#"{"error":{"code":"unauthorized","message":"No."}}"#.utf8))
      tap.finish()
      return Pouring(
        head: Reply(status: status, headers: ["Content-Type": "application/json"]), pieces: pieces)
    }
    tap.onTermination = { [weak self] _ in self?.set { $0.lines[n] = nil } }
    tap.yield(event("ready"))
    return Pouring(
      head: Reply(status: 200, headers: ["Content-Type": "text/event-stream"]), pieces: pieces)
  }
  private func event(_ name: String) -> Data {
    let time = state.withLock { stamp(&$0) }
    return Data("event: \(name)\ndata: {\"server_time\":\"\(time)\"}\n\n".utf8)
  }
  private func tell() {
    let data = event("change")
    for one in state.withLock({ $0.lines }).values { one.tap.yield(data) }
  }
  static func text(_ micros: Int64) -> String {
    let base = Moment(ms: micros / 1000).text.dropLast()
    return base + Day.padded(Int(micros % 1000), 3) + "+00:00"
  }

  // MARK: What another device does

  func other(_ device: Int = 2, _ change: (inout State) -> Void) {
    let by = World.id("device", device)
    state.withLock { it in
      let was = it.tables
      change(&it)
      let now = stamp(&it)
      for (table, rows) in it.tables {
        for (id, row) in rows where was[table]?[id] != row {
          it.tables[table]?[id]?["updated_at"] = .text(now)
          it.tables[table]?[id]?["changed_by"] = .text(by)
        }
        for id in (was[table] ?? [:]).keys where rows[id] == nil {
          it.gone.append((table, id, it.last))
        }
      }
    }
    tell()
  }

  private func stamp(_ it: inout State) -> String {
    it.last = max(it.last + 1, now.ms * 1000)
    return Self.text(it.last)
  }

  // MARK: The API

  private func put(_ it: inout State, _ table: String, _ id: String, _ fields: Row, by: String?)
    -> Row
  {
    var row = (it.tables[table]?[id] ?? [:]).merging(fields) { $1 }
    if table == Table.goals || table == Table.tasks {
      if table == Table.goals, let goal = Goal(id: id, row: row) {
        if goal.measure.isCounted {
          row["completed"] = .bool(goal.isReached)
        } else {
          row["current_amount"] = goal.isDone ? 1 : 0
        }
      }
      let isDone = row["completed"]?.bool ?? false
      row["completed"] = .bool(isDone)
      row["completed_at"] =
        isDone ? (row["completed_at"]?.text == nil ? .text(now.text) : row["completed_at"]) : .null
    }
    it.changes += 1
    row["updated_at"] = .text(stamp(&it))
    row["changed_by"] = .maybe(by)
    it.tables[table, default: [:]][id] = row
    return row
  }
  private func drop(_ it: inout State, _ table: String, _ id: String) {
    it.changes += 1
    _ = stamp(&it)
    guard let row = it.tables[table]?.removeValue(forKey: id) else { return }
    it.gone.append((table, table == Table.sites ? row["id"]?.text ?? id : id, it.last))
  }

  private func one(
    _ it: inout State, _ method: String, _ path: String, _ query: [String: String], _ body: JSON,
    by: String?, _ token: String?
  ) -> Reply {
    typealias Desk = World.Desk
    let parts = path.split(separator: "/").dropFirst().map(String.init)
    let missing = Desk.no(404, "not_found", "Not found.")
    func bad(_ words: String) -> Reply { Desk.no(400, "bad_request", words) }
    switch (method, parts.first ?? "", parts.count) {
    case ("POST", "devices", 1):
      let id = by ?? "phone-" + String((token ?? "").suffix(4))
      if let token { it.tokens[token] = .some(id) }
      let star =
        it.tables[Table.devices]?[id]?["star"] ?? .int(Int64(it.tables[Table.devices]!.count))
      let row = put(
        &it, Table.devices, id,
        ["id": .text(id), "name": body["name"] ?? "", "kind": "ios", "star": star], by: id)
      return Desk.yes(.object(row), 201)
    case ("DELETE", "devices", 2) where parts[1] == by:
      it.tables[Table.devices]?[parts[1]] = nil
      it.changes += 1
      return Desk.yes(["ok": true])
    case ("GET", "sync", 1):
      let since = Pull.micros(query["updated_since"]).map { $0 - 5_000_000 }
      var tables: Row = [:]
      for (table, _) in Table.all {
        let rows = (it.tables[table] ?? [:]).values.filter { row in
          since.map { Pull.micros(row["updated_at"]?.text) ?? 0 > $0 } ?? true
        }
        let gone = it.gone.filter { $0.table == table && $0.at > since ?? .max }.map {
          JSON.text($0.id)
        }
        tables[table] = ["data": .list(rows.map(JSON.object)), "deleted_ids": .list(gone)]
      }
      let one = it.tables[Table.one] ?? [:]
      let online = Set(it.lines.values.compactMap { it.tokens[$0.token] ?? nil })
      return Desk.yes([
        "server_time": .text(stamp(&it)), "reset": .bool(since == nil),
        "device_id": .maybe(by), "settings": .object(one[Table.settings] ?? [:]),
        "focus": [
          "state": .object(one[Table.timer] ?? [:]),
          "settings": .object(one[Table.focusSettings] ?? [:]),
        ],
        "devices": .list(
          (it.tables[Table.devices] ?? [:]).map { id, row in
            .object(row.merging(online.contains(id) ? ["online": true] : [:]) { $1 })
          }), "tables": .object(tables),
      ])
    case ("PUT", "settings", 1):
      return Desk.yes(.object(put(&it, Table.one, Table.settings, body.object ?? [:], by: by)))
    case ("PUT", "focus", 2):
      return Desk.yes(.object(put(&it, Table.one, Table.focusSettings, body.object ?? [:], by: by)))
    case ("GET", "focus", 2):
      return Desk.yes(["state": .object(it.tables[Table.one]?[Table.timer] ?? [:])])
    case ("POST", "focus", 2): return press(&it, body, by: by)
    case (_, "blocked-sites", 1):
      let list = body["list"]?.text ?? ""
      for site in body["patterns"]?.list?.compactMap(\.text) ?? [] {
        let id = list + ":" + site
        if method == "DELETE" {
          drop(&it, Table.sites, id)
        } else if it.tables[Table.sites]?[id] == nil {
          _ = put(
            &it, Table.sites, id,
            [
              "id": .text("row-" + id), "list": .text(list), "pattern": .text(site),
              "created_at": .text(now.text),
            ], by: by)
        }
      }
      return Desk.yes(["list": .text(list), "sites": []])
    case ("POST", "tasks", 2) where parts[1] == "postpone-overdue":
      let today = Day.of(now, in: World.zone)
      for (id, row) in it.tables[Table.tasks] ?? [:]
      where Todo(id: id, row: row)?.isOverdue(today) == true {
        _ = put(&it, Table.tasks, id, ["due_date": .text(today.text)], by: by)
      }
      return Desk.yes(["count": 1, "moved": []])
    case ("POST", "goals", 3):
      guard it.tables[Table.goals]?[parts[1]] != nil else { return missing }
      guard it.steps.insert(body["op_id"]?.text ?? Ident.make()).inserted else {
        return Desk.yes(.object(it.tables[Table.goals]![parts[1]]!))
      }
      let amount = it.tables[Table.goals]![parts[1]]!["current_amount"]?.number ?? 0
      return Desk.yes(
        .object(
          put(
            &it, Table.goals, parts[1],
            ["current_amount": .amount(max(0, amount + (body["delta"]?.number ?? 0)))], by: by)))
    case ("PUT", "routines", 4):
      guard
        let routine = it.tables[Table.routines]?[parts[1]].flatMap({
          Routine(id: parts[1], row: $0)
        })
      else { return missing }
      guard routine.isPlanned(on: Day(parts[3])!) else {
        return bad("The routine isn’t planned for that day.")
      }
      let amount = body["amount"]?.number ?? (body["completed"]?.bool == true ? 1 : 0)
      return Desk.yes(
        .object(
          put(
            &it, Table.logs, parts[1] + ":" + parts[3],
            [
              "routine_id": .text(parts[1]), "date": .text(parts[3]), "amount": .amount(amount),
              "completed": .bool(amount >= routine.measure.total ?? 1),
            ], by: by)))
    default: break
    }

    if let (table, _) = Table.all.first(where: { Table.path($0.table) == parts.first }) {
      let isSoft = [Table.tasks, Table.taskLists, Table.goals, Table.goalLists].contains(table)
      let fields = body.object ?? [:]
      if let name = fields["name"]?.text, name.isEmpty || name.contains("31st of February") {
        return bad("There is no such day.")
      }
      switch (method, parts.count) {
      case ("POST", 1):
        guard let id = fields["id"]?.text else { return bad("No id.") }
        if let list = fields["list_id"]?.text,
          it.tables[table == Table.tasks ? Table.taskLists : Table.goalLists]?[list] == nil
        {
          return bad("It belongs to something that isn’t there.")
        }
        // (a deleted one keeps its id for 30 days, and stays deleted)
        if isSoft, it.gone.contains(where: { $0.table == table && $0.id == id }) {
          return Desk.yes(["id": .text(id), "deleted_at": .text(now.text)], 201)
        }
        if let there = it.tables[table]?[id] { return Desk.yes(.object(there), 201) }
        var new = fields
        new["created_at"] = .text(now.text)
        return Desk.yes(.object(put(&it, table, id, new, by: by)), 201)
      case ("PATCH", 2):
        guard it.tables[table]?[parts[1]] != nil else { return missing }
        guard !fields.isEmpty else { return bad("Send at least one field to change.") }
        return Desk.yes(.object(put(&it, table, parts[1], fields, by: by)))
      case ("DELETE", _):
        let id = parts.count == 2 ? parts[1] : query["id"] ?? ""
        guard it.tables[table]?[id] != nil else { return missing }
        drop(&it, table, id)
        let inside =
          table == Table.taskLists ? Table.tasks : table == Table.goalLists ? Table.goals : ""
        for (one, row) in it.tables[inside] ?? [:] where row["list_id"]?.text == id {
          drop(&it, inside, one)
        }
        for key in it.tables[Table.logs]?.keys.filter({
          table == Table.routines && $0.hasPrefix(id)
        }) ?? [] {
          drop(&it, Table.logs, key)
        }
        return Desk.yes(["ok": true])
      default: break
      }
    }
    return desk.settle(method, path, body) ?? missing
  }

  private func press(_ it: inout State, _ body: JSON, by: String?) -> Reply {
    let timer = FocusTimer(row: it.tables[Table.one]?[Table.timer])
    let settings = FocusSettings(row: it.tables[Table.one]?[Table.focusSettings])
    let now = now
    // Only what is really late goes by its own time.
    var at = now
    if let said = body["at"]?.text.flatMap({ Moment($0) }), now - said > 5000 {
      at = min(max(said, timer.startedAt ?? said, timer.lastAt ?? said), now)
    }
    let action = body["action"]?.text.flatMap(FocusTimer.Action.init) ?? .end
    do throws(FocusTimer.No) {
      let (after, over) = try timer.applying(
        action, seen: body["expectedVersion"]?.int ?? -1, at: at, settings)
      let row = put(&it, Table.one, Table.timer, after.row, by: by)
      if let over { _ = put(&it, Table.sessions, over.id, over.row, by: nil) }
      return World.Desk.yes(["ok": true, "state": .object(row), "error": .null])
    } catch {
      let word =
        error == .another ? "version_conflict" : error == .notDue ? "not_due" : "invalid_transition"
      return World.Desk.yes(
        [
          "ok": false, "error": .text(word), "session": .null,
          "state": .object(it.tables[Table.one]?[Table.timer] ?? [:]),
        ], 409)
    }
  }
}
