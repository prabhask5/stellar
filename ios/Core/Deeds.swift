import Foundation
import Wire

/// What is done, as what is sent and what it does to the rows. Each has its own id, and sending it twice does it once.
enum Deeds {
  static let create = "create"
  static let update = "update"
  static let delete = "delete"
  static let step = "step"
  static let set = "set"
  static let overdue = "overdue"
  static let moves = "moves"
  static let timer = "timer"

  private static func change(
    _ kind: String, _ method: String, _ path: String, _ body: Row?, _ touches: [Change.Touch],
    at: Date, id: String = Ident.make(), query: Row = [:]
  ) -> Change {
    Change(
      id: id, kind: kind,
      body: [
        "m": .text(method), "p": .text("v1/" + path), "b": body.map(JSON.object) ?? .null,
        "q": .object(query),
      ], touches: touches, at: at)
  }

  /// A row this one needs: it has to be there first.
  static func needs(_ table: String, _ id: String?) -> [Change.Touch] {
    id.map { [.init(table, $0, [:])] } ?? []
  }

  static func create(
    _ table: String, _ id: String, _ row: Row, needs: [Change.Touch] = [], at: Date
  ) -> Change {
    let allowed = Table.sent(table)
    return change(
      create, "POST", Table.path(table), row.filter { allowed.contains($0.key) },
      [.init(table, id, row)] + needs, at: at)
  }

  /// `patch`: the fields that are others now. `seen`: what the row looks like by that, where it is more.
  static func update(
    _ table: String, _ id: String, _ patch: Row, seen: Row? = nil, also: [Change.Touch] = [],
    at: Date
  ) -> Change {
    let allowed = Table.sent(table).subtracting(["id"])
    return change(
      update, "PATCH", "\(Table.path(table))/\(Address.part(id))",
      patch.filter { allowed.contains($0.key) }, [.init(table, id, seen ?? patch)] + also, at: at)
  }

  static func delete(_ table: String, _ id: String, also: [Change.Touch] = [], at: Date) -> Change {
    let isQuote = table == Table.quotes
    return change(
      delete, "DELETE", Table.path(table) + (isQuote ? "" : "/" + Address.part(id)), nil,
      [.init(table, id, nil)] + also, at: at, query: isQuote ? ["id": .text(id)] : [:])
  }

  static func one(_ row: String, _ path: String, _ patch: Row, at: Date) -> Change {
    change(set, "PUT", path, patch, [.init(Table.one, row, patch)], at: at)
  }

  static func step(_ goal: Goal, by delta: Double, _ seen: Row, at: Date) -> Change {
    let id = Ident.make()
    return change(
      step, "POST", "goals/\(Address.part(goal.id))/increment",
      ["delta": .amount(delta), "op_id": .text(id)], [.init(Table.goals, goal.id, seen)], at: at,
      id: id)
  }

  static func log(_ it: RoutineLog, isCounted: Bool, at: Date) -> Change {
    change(
      set, "PUT", "routines/\(Address.part(it.key.routine))/logs/\(it.key.day.text)",
      isCounted ? ["amount": .amount(it.amount)] : ["completed": .bool(it.isDone)],
      [.init(Table.logs, it.key.text, it.row)] + needs(Table.routines, it.key.routine), at: at)
  }

  static func sites(_ list: BlockList, add: [String], at: Date) -> Change {
    let touches = add.map { site in
      let it = BlockedSite(list: list, site: site, createdAt: Moment(at))
      return Change.Touch(Table.sites, it.id, it.row)
    }
    return change(
      set, "POST", "blocked-sites",
      ["list": .text(list.rawValue), "patterns": .list(add.map(JSON.text))], touches, at: at)
  }
  static func sites(_ list: BlockList, remove site: BlockedSite, at: Date) -> Change {
    change(
      set, "DELETE", "blocked-sites",
      ["list": .text(list.rawValue), "patterns": [.text(site.site)]],
      [.init(Table.sites, site.id, nil)], at: at)
  }

  /// Tasks to other days. `day`: they were overdue, and it is the day they went to.
  static func moves(_ all: [(id: String, due: Day)], overdueOn day: Day?, at: Date) -> Change {
    let moves = all.map { it -> JSON in ["id": .text(it.id), "due_date": .text(it.due.text)] }
    return Change(
      id: Ident.make(), kind: day == nil ? Self.moves : overdue,
      body: ["day": .maybe(day?.text), "moves": .list(moves)],
      touches: all.map { .init(Table.tasks, $0.id, ["due_date": .text($0.due.text)]) }, at: at)
  }

  static func timer(
    _ action: FocusTimer.Action, seen: Int64, _ after: FocusTimer, _ over: FocusSession?,
    now: Moment, at: Date
  ) -> Change {
    Change(
      id: Ident.make(), kind: timer,
      body: ["action": .text(action.rawValue), "seen": .int(seen), "at": .text(now.text)],
      touches: [.init(Table.one, Table.timer, after.row)]
        + (over.map { [.init(Table.sessions, $0.id, $0.row)] } ?? []), at: at)
  }

  /// The fields that are others.
  static func differ(_ old: Row, _ new: Row) -> Row { new.filter { old[$0.key] != $0.value } }
}
