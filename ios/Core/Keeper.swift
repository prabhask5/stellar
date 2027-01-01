import Foundation
import Wire

/// How long things take; shorter in a test.
public struct Pace: Sendable {
  public var live = Live.Rules(lookWithout: .seconds(2))
  /// No answer at all to a request after this long is none.
  public var answer = Duration.seconds(20)
  /// Between two tries of the outbox.
  public var first = Duration.seconds(1)
  public var longest = Duration.seconds(30)
  /// A change that waited this long is looked at before it is sent: it may have been done elsewhere since.
  public var late = Duration.seconds(15)
  /// How long the server is waited for at the end of a phase, before this app moves the timer on.
  public var scheduler = Duration.milliseconds(2500)
  /// No signal is only said once it has lasted so long.
  public var silence = Duration.seconds(2)
  public init() {}
}

/// What the store is given when something is another: a whole, never a half.
struct Kept: Sendable {
  var contents = Contents()
  /// How many of the store's own deeds are in it. One with fewer comes too late, and another follows.
  var deeds = 0
  /// Rows with a change that is not sent, and how many changes those are.
  var rows: Set<String> = []
  var waiting = 0
  var words: [KeptWords] = []
  var isWhole = false
  var device: String?
}

enum Told: Sendable {
  case kept(Kept)
  /// What the server's clock is ahead, in seconds.
  case clock(Double)
  case arriving(Arriving?)
  case sky([SkyEvent])
  case reach(Reach.State)
  case news(News)
  /// So many changes were taken.
  case sent(Int)
}

/// Keeps the planner on the phone and in step with the server, off the main thread: the shelf, what is sent, the live
/// line, and the contents that are made of them. One for each account.
actor Keeper {
  typealias Tell = @Sendable (Told) async -> Void

  let shelf: Shelf
  private let counted: Counted
  private let pace: Pace
  private let twiceFile: URL
  private let tell: Tell
  private var account: Account?
  private var name = "iPhone"
  private var outbox: Outbox?
  private var live: Live?
  private var listening: [Task<Void, Never>] = []

  private(set) var contents = Contents()
  private var deeds = 0
  private var waiting: [Change] = []
  private var refused: [Holding.Refused] = []
  private var twice: [Twice] = []
  private var marks: Row = [:]
  /// Rows that something of ours lies over: read again whenever the shelf is another.
  private var overlay: Set<Spot> = []
  /// Counts the changes the server took.
  private var takes = 0

  /// What the last pulls said of rows, and who changed them: for a change that waited while another device did, too.
  private var theirs: [Spot: Row] = [:]
  /// Rows one of our changes has reached since.
  private var ours: Set<Spot> = []
  private var isCaughtUp = false
  /// The timer as the server has it, after it refused an action: over everything until the next pull.
  private var adopted: Row?
  /// Of the timer's actions: the version this app believed in after one, and the server's own.
  private var versions: (here: Int64, there: Int64)?
  /// Actions that were pressed on a timer that was another by then.
  private var dropped: Set<String> = []
  /// What was deleted elsewhere is not known by whom.
  private var isFirstPull = true

  private var reach = Reach()
  private var hasSignal = true
  private var sentSince = 0
  private var isStopped = false
  private var isOver = false
  private var saidRefused: Set<String> = []

  struct Spot: Hashable { let table: String, row: String }
  struct Twice: Codable, Sendable {
    let id: String
    let what: String
    let other: String
    let stands: String
    let at: Moment
    let target: KeptWords.Target
  }

  init(_ shelf: Shelf, _ counted: Counted, _ pace: Pace, folder: URL, tell: @escaping Tell) {
    self.shelf = shelf
    self.counted = counted
    self.pace = pace
    self.tell = tell
    twiceFile = folder.appendingPathComponent("twice.json")
    twice =
      (try? Data(contentsOf: twiceFile)).flatMap {
        try? JSONDecoder().decode([Twice].self, from: $0)
      }
      ?? []
  }

  // MARK: One after another

  private var isBusy = false
  private var line: [CheckedContinuation<Void, Never>] = []
  /// What changes the contents is done one after another, or an older state of the shelf could come after a newer one.
  private func inTurn<T: Sendable>(_ work: () async throws -> T) async rethrows -> T {
    if isBusy { await withCheckedContinuation { line.append($0) } }
    isBusy = true
    defer { if line.isEmpty { isBusy = false } else { line.removeFirst().resume() } }
    return try await work()
  }

  // MARK: Reading

  /// Everything that is on the phone.
  func open() async {
    await inTurn {
      let now = await shelf.now
      contents = Contents(now)
      take(now)
      overlay = spots(now.waiting)
      saidRefused = Set(refused.map(\.change.id))
      await say()
    }
  }
  private func take(_ now: Holding) {
    waiting = now.waiting
    refused = now.refused
    marks = now.marks
  }
  private func spots(_ changes: [Change]) -> Set<Spot> {
    var out: Set<Spot> = []
    for touch in changes.lazy.flatMap(\.touches) where touch.fields?.isEmpty != true {
      out.insert(Spot(table: touch.table, row: touch.row))
    }
    return out
  }
  private func read(_ spots: Set<Spot>, _ now: Holding) {
    for (table, some) in Dictionary(grouping: spots, by: \.table) {
      let rows = now.rows(table)
      for it in some { contents.put(table, it.row, rows[it.row]) }
    }
    if let adopted { contents.put(Table.one, Table.timer, adopted) }
  }

  private func say() async {
    await tell(
      .kept(
        Kept(
          contents: contents, deeds: deeds, rows: Set(spots(waiting).map(\.row)),
          waiting: waiting.count, words: words(), isWhole: marks["whole"]?.bool == true,
          device: marks["device"]?.text)))
  }

  // MARK: Doing

  /// It is on the phone for good when this comes back.
  func act(_ changes: [Change]) async throws {
    do {
      try await inTurn {
        let before = await shelf.now
        for change in changes {
          if change.kind == Deeds.timer { adopted = nil }
          try await shelf.did(known(change, before))
        }
        deeds += 1
        await absorb(spots(changes))
      }
    } catch {
      // What the store shows already is taken back.
      deeds += 1
      await say()
      throw error
    }
    await outbox?.now()
  }

  /// With what it was done on: which version of the row, and what its fields said before.
  private func known(_ change: Change, _ now: Holding) -> Change {
    guard change.kind == Deeds.update || change.kind == Deeds.delete,
      let touch = change.touches.first,
      var body = change.body.object, let row = now.rows(touch.table)[touch.row]
    else { return change }
    body["base"] = row["updated_at"] ?? .null
    body["called"] = row["name"] ?? row["text"] ?? .null
    if change.kind == Deeds.update, let patch = body["b"]?.object {
      body["was"] = .object(
        Dictionary(uniqueKeysWithValues: patch.keys.map { ($0, row[$0] ?? .null) }))
    }
    return Change(
      id: change.id, kind: change.kind, body: .object(body), touches: change.touches, at: change.at)
  }

  /// The shelf is another: these rows, and whatever something of ours lies or lay over, are read again and told.
  private func absorb(_ more: Set<Spot>) async {
    let now = await shelf.now
    let left = Set(now.waiting.map(\.id))
    let no = Set(now.refused.map(\.change.id))
    let taken = waiting.filter { !left.contains($0.id) && !no.contains($0.id) }
    take(now)
    read(more.union(overlay), now)
    overlay.formUnion(spots(now.waiting))
    takes += taken.count
    await say()
    if !taken.isEmpty {
      sentSince += taken.count
      counted.write {
        $0.taken += taken.count
        $0.takenAt = Date()
      }
      await tell(.sent(taken.count))
    }
    for one in refused where saidRefused.insert(one.change.id).inserted {
      let words = words(one)
      if words.words.isEmpty {
        // None of the owner's words are in it: what is here goes back to what the server has.
        try? await shelf.seen(refused: one.change.id)
        refused.removeAll { $0.change.id == one.change.id }
        if one.code == "not_found" { continue }
      }
      await tell(.news(.refused(words)))
    }
  }

  // MARK: Kept here

  private func words() -> [KeptWords] {
    let both = twice.map {
      KeptWords(
        twice: $0.id, what: $0.what, words: $0.other, stands: $0.stands, at: $0.at,
        target: $0.target)
    }
    return (refused.map(words) + both).sorted { $0.at > $1.at }
  }
  private func words(_ it: Holding.Refused) -> KeptWords {
    let body = it.change.body["b"]
    let isGone = it.code == "not_found" && it.change.kind != Deeds.create
    let table = it.change.touches.first?.table ?? ""
    var words = ["name", "text", "description", "author"].compactMap { body?[$0]?.text?.kept }
    if table == Table.sites { words = body?["patterns"]?.list?.compactMap(\.text) ?? [] }
    let why =
      isGone
      ? "It was deleted meanwhile. The words stay here."
      : it.message.kept ?? "Your server did not take it."
    return KeptWords(
      id: it.change.id, what: Table.said(table), words: words.joined(separator: "\n"),
      why: .refused(why), canSend: !isGone, at: Moment(it.change.at))
  }

  /// *Send it again*, or *Take the kept one*.
  func send(kept id: String) async throws {
    try await inTurn {
      if let one = refused.first(where: { $0.change.id == id })?.change {
        let new = Change(
          id: Ident.make(), kind: one.kind, body: one.body, touches: one.touches, at: Date())
        try await shelf.did(new)
        try await shelf.seen(refused: id)
        await absorb(spots([one]))
      } else if let one = twice.first(where: { $0.id == id }) {
        let patch: Row = [one.target.field: .text(one.other)]
        let now = await shelf.now
        try await shelf.did(
          known(Deeds.update(one.target.table, one.target.row, patch, at: Date()), now))
        twice.removeAll { $0.id == id }
        write()
        await absorb([Spot(table: one.target.table, row: one.target.row)])
      }
    }
    await outbox?.now()
  }
  /// *Throw it away*, or *Good as it is*.
  func drop(kept id: String) async throws {
    try await inTurn {
      if refused.contains(where: { $0.change.id == id }) { try await shelf.seen(refused: id) }
      twice.removeAll { $0.id == id }
      write()
      await absorb([])
    }
  }
  private func write() {
    guard let data = try? JSONEncoder().encode(twice) else { return }
    try? data.write(to: twiceFile, options: .atomic)
  }

  // MARK: Going on with a server

  private var server: Server? {
    account.map { account in
      var it = Server(account, counted)
      it.limit = pace.answer
      return it
    }
  }

  func goOn(_ account: Account, name: String) async {
    guard !isOver else { return }
    self.account = account
    self.name = name
    isStopped = false
    isCaughtUp = false
    reach = Reach()
    if !hasSignal { _ = reach.signal(false, now: Date()) }
    for task in listening { task.cancel() }
    await live?.stop()
    let outbox = await shelf.outbox(
      most: 1, first: pace.first, longest: pace.longest,
      send: { [weak self] in try await self?.send($0) ?? [:] },
      drained: { [weak self] _ in await self?.pull() })
    self.outbox = outbox
    let live = Live(
      Connection(address: account.address, token: account.token, transport: counted),
      rules: pace.live)
    self.live = live
    let words = await live.words()
    let states = await outbox.states()
    let changes = await shelf.changes()
    listening = [
      Task { [weak self] in for await word in words { await self?.heard(word) } },
      Task { [weak self] in
        for await state in states where state.doing == .signedOut { await self?.stopped() }
      },
      Task { [weak self] in for await _ in changes { await self?.settled() } },
      Task { [weak self] in await self?.register() },
    ]
    if !isWhole { await pull() }
    await outbox.signedIn()
  }
  private var isWhole: Bool { marks["whole"]?.bool == true }

  /// This iPhone is a device with a star: said at each start.
  private func register() async {
    for wait in [0, 5, 30, 120] {
      try? await Task.sleep(for: .seconds(wait))
      guard !Task.isCancelled, let server else { return }
      if (try? await server.register(name)) != nil { return }
    }
  }

  /// The outbox wrote down what became of some.
  private func settled() async {
    await inTurn {
      let now = await shelf.now
      guard now.waiting.map(\.id) != waiting.map(\.id) || now.refused.count != refused.count else {
        return
      }
      await absorb([])
    }
  }

  // MARK: Sending

  private func send(_ changes: [Change]) async throws -> [String: Outbox.Answer] {
    guard let change = changes.first, let server, hasSignal else { throw Trouble.noSignal }
    let isLate = Date().timeIntervalSince(change.at) > pace.late / .seconds(1)
    if isLate, !isCaughtUp, !(await pull()) { throw Trouble.notAnswering }
    do throws(Trouble) {
      try await send(change, server)
    } catch {
      guard case .refused(let no) = error, !error.isPassing else { throw error }
      switch no.status {
      // It is gone already, or there already.
      case 404 where change.kind == Deeds.delete, 409: break
      default: return [change.id: .refused(no)]
      }
    }
    ours.formUnion(spots([change]))
    return [change.id: .taken]
  }

  private func send(_ change: Change, _ server: Server) async throws(Trouble) {
    let body = change.body
    switch change.kind {
    case Deeds.timer: try await press(change, server)
    case Deeds.overdue:
      // After midnight today is another day: then these alone, to the day it was.
      let today = contents.today(now)
      if body["day"]?.text == today.text {
        _ = try await server.ask("POST", "v1/tasks/postpone-overdue", [:], JSON.object([:]).data)
      } else {
        try await move(body, server)
      }
    case Deeds.moves: try await move(body, server)
    default:
      guard let method = body["m"]?.text, let path = body["p"]?.text else { return }
      var sent = body["b"]
      if let touch = change.touches.first,
        change.kind == Deeds.update || change.kind == Deeds.delete
      {
        let spot = Spot(table: touch.table, row: touch.row)
        if let their = theirs[spot], isForeign(their), !ours.contains(spot),
          let since = Pull.micros(their["updated_at"]?.text),
          since > Pull.micros(body["base"]?.text) ?? .max
        {
          let mine = Moment(change.at).ms + Int64(clock * 1000)
          let isLater = mine * 1000 >= since
          if change.kind == Deeds.delete {
            if !isLater {
              await tell(.news(.stays(name: body["called"]?.text ?? "")))
              return
            }
          } else if let patch = sent?.object {
            let left = await together(change, patch, their, touch, isLater: isLater)
            if left.isEmpty { return }
            sent = .object(left)
          }
        }
      }
      let query = (body["q"]?.object ?? [:]).compactMapValues(\.text)
      _ = try await server.ask(method, path, query, sent.flatMap { $0.isNull ? nil : $0.data })
    }
  }

  /// "Move all to today", and its undo: each of them by itself.
  private func move(_ body: JSON, _ server: Server) async throws(Trouble) {
    for one in body["moves"]?.list ?? [] {
      guard let id = one["id"]?.text, let day = one["due_date"] else { continue }
      do throws(Trouble) {
        _ = try await server.tell("PATCH", "v1/tasks/\(Address.part(id))", ["due_date": day])
      } catch {
        if case .refused(let no) = error, no.status == 404 || no.status == 400 { continue }
        throw error
      }
    }
  }

  /// Two devices changed a row that neither knew of: what only one side changed is that side's; what both did, the later
  /// one's; of words both are kept.
  private func together(
    _ change: Change, _ patch: Row, _ their: Row, _ touch: Change.Touch, isLater: Bool
  ) async -> Row {
    var left: Row = [:]
    for (field, mine) in patch {
      let now = their[field] ?? .null
      if same(mine, now) { continue }
      if let was = change.body["was"]?[field], same(was, now) {
        left[field] = mine
        continue
      }
      if isLater { left[field] = mine }
      guard ["name", "description", "text", "author"].contains(field) else { continue }
      let (stands, other) = isLater ? (mine, now) : (now, mine)
      let one = Twice(
        id: change.id + ":" + field, what: Table.said(touch.table), other: other.text ?? "",
        stands: stands.text ?? "", at: Moment(change.at),
        target: .init(table: touch.table, row: touch.row, field: field))
      guard !twice.contains(where: { $0.id == one.id }) else { continue }
      twice.append(one)
      write()
      await say()
      if let words = words().first(where: { $0.id == one.id }) { await tell(.news(.twice(words))) }
    }
    return left
  }
  private func same(_ a: JSON, _ b: JSON) -> Bool {
    if a == b { return true }
    if let a = a.number, let b = b.number { return a == b }
    guard let a = a.text, let b = b.text else { return false }
    // (a time of day comes back with its seconds)
    return TimeOfDay(a).map { $0 == TimeOfDay(b) } ?? false
  }
  private func isForeign(_ row: Row) -> Bool {
    row["changed_by"]?.text.map { $0 != marks["device"]?.text } ?? false
  }

  /// An action of the timer, with the version of the answer before it.
  private func press(_ change: Change, _ server: Server) async throws(Trouble) {
    guard let action = change.body["action"]?.text, let seen = change.body["seen"]?.int,
      dropped.remove(change.id) == nil
    else { return }
    var version = seen
    if let versions, versions.here == seen { version = versions.there }
    let body: JSON = [
      "action": .text(action), "expectedVersion": .int(version),
      "at": change.body["at"] ?? .null,
    ]
    let reply = try await server.reply("POST", "v1/focus/actions", [:], body.data)
    if reply.status == 409, let state = JSON(parsing: reply.body)?["state"]?.object {
      // The timer is another by now, and that one counts. What was pressed after this one meant something else, too.
      versions = nil
      let later = waiting.filter { $0.kind == Deeds.timer && $0.id != change.id }
      dropped.formUnion(later.map(\.id))
      await inTurn {
        adopted = state
        let before = contents
        contents.put(Table.one, Table.timer, state)
        await say()
        await play(before, star: star(state))
      }
      if action != FocusTimer.Action.advance.rawValue { await tell(.news(.timerUsedElsewhere)) }
      return
    }
    if let trouble = Server.trouble(reply) { throw trouble }
    if let there = JSON(parsing: reply.body)?["state"]?["version"]?.int {
      versions = (seen + 1, there)
    }
  }

  // MARK: Hearing

  private func heard(_ word: Live.Word) async {
    guard !isOver else { return }
    let news = reach.heard(word, now: Date())
    switch word {
    case .ready(let data):
      counted.write { $0.isLive = true }
      await outbox?.now()
      await pull(ifNewer: data)
    case .change(let data):
      counted.write {
        $0.heard += 1
        $0.heardAt = Date()
      }
      await pull(ifNewer: data)
    case .look: if hasSignal { await pull() }
    case .lost, .resting, .signedOut:
      counted.write { $0.isLive = false }
      isCaughtUp = false
    case .connecting, .other: break
    }
    await tell(.reach(reach.state))
    if case .signedOut = word { await stopped() } else if let news { await say(news) }
  }

  private func say(_ news: Reach.News) async {
    switch news {
    case .noSignal:
      sentSince = 0
      await tell(.news(.noSignal))
    case .notAnswering:
      sentSince = 0
      await tell(.news(.notAnswering))
    case .signedOut: await stopped()
    case .back:
      // What waited goes first, so that it can be said.
      for _ in 0..<30 where !waiting.isEmpty { try? await Task.sleep(for: .milliseconds(100)) }
      guard reach.state == .fine else { return }
      await tell(.news(.back(sent: sentSince)))
      sentSince = 0
    }
  }

  private func stopped() async {
    guard !isStopped, !isOver else { return }
    isStopped = true
    await live?.stop()
    counted.write { $0.isLive = false }
    await tell(.reach(.signedOut))
    await tell(.news(.signedOut))
  }

  // MARK: Pulling

  private var pulling: Task<Void, any Error>?
  private var pulls = (begun: 0, ended: 0)
  /// What the server's clock is ahead, in seconds.
  private var clock = 0.0
  private var now: Moment { Moment(Date(timeIntervalSinceNow: clock)) }

  private func pull(ifNewer data: Data) async {
    if isWhole, isCaughtUp, overlay.isEmpty,
      let new = Pull.micros(JSON(parsing: data)?["server_time"]?.text),
      let mine = Pull.micros(marks["cursor"]?.text), new <= mine
    {
      return
    }
    await pull()
  }

  /// Everything that is new, up to now. Asked while it runs, it runs once more.
  @discardableResult
  func pull(anew: Bool = false) async -> Bool {
    guard account != nil, !isOver, !isStopped else { return false }
    let wanted = pulls.begun + 1
    while let pulling {
      _ = try? await pulling.value
      await Task.yield()
      if !anew, pulls.ended >= wanted { return isCaughtUp }
    }
    pulls.begun += 1
    let task = Task { try await self.pullOnce(anew: anew) }
    pulling = task
    var went = false
    do {
      try await task.value
      went = true
    } catch {
      if error as? Trouble == .signedOut { await stopped() }
    }
    pulling = nil
    pulls.ended += 1
    isCaughtUp = went
    if went, reach.state == .unknown || reach.state == .notAnswering { await tell(.reach(.fine)) }
    return went
  }

  private func pullOnce(anew: Bool) async throws {
    guard let server, hasSignal else { throw Trouble.noSignal }
    let takes = takes
    let asked = await shelf.asks()
    var query: [String: String] = [:]
    if !anew, isWhole, let cursor = marks["cursor"]?.text { query["updated_since"] = cursor }
    let from = Date()
    let body = try await server.ask("GET", "v1/sync", query)
    guard let pull = Pull(body) else { throw Trouble.notUnderstood }
    try Task.checkCancellation()
    if let there = Moment(pull.time) {
      // (half of the way there and back)
      let here = from.addingTimeInterval(Date().timeIntervalSince(from) / 2)
      clock = there.date.timeIntervalSince(here)
      await tell(.clock(clock))
    }
    try await arrived(pull, asked, takes: takes, isReset: pull.isReset || query.isEmpty)
  }

  private func arrived(
    _ pull: Pull, _ asked: Arrival.Asked, takes then: Int, isReset: Bool
  ) async throws {
    guard !isOver else { throw CancellationError() }
    try await inTurn {
      let before = contents
      let had = isWhole
      let old = await shelf.now
      var pull = pull
      // The server calls a site by its row, the shelf by its name: one that is taken off here is hidden by then, and its
      // name would not be found among the rows.
      var names = isReset ? [:] : marks["sites"]?.object ?? [:]
      for (id, row) in pull.rows[Table.sites] ?? [:] {
        if let its = row["id"]?.text { names[its] = .text(id) }
      }
      for (table, ids) in pull.gone {
        // What was deleted and made again may be in both.
        var gone = ids.filter { pull.rows[table]?[$0] == nil }
        if table == Table.sites {
          gone = gone.compactMap { names.removeValue(forKey: $0)?.text }
            .filter { pull.rows[table]?[$0] == nil }
        }
        pull.gone[table] = gone
      }
      pull.gone[Table.devices] = old.rows(Table.devices).keys.filter {
        pull.rows[Table.devices]?[$0] == nil
      }
      var new: Row = ["cursor": .text(pull.time), "whole": true, "sites": .object(names)]
      if let device = pull.device ?? marks["device"]?.text { new["device"] = .text(device) }

      var touched: Set<Spot> = []
      if isReset, !had {
        // The first time: table by table, and the count goes along.
        let all = pull.rows.values.reduce(0) { $0 + $1.count }
        var here = 0
        var isFirst = true
        let tables = [(Table.one, "Settings"), (Table.devices, "Devices")] + Table.all
        for (at, (table, said)) in tables.enumerated() {
          let rows = pull.rows[table] ?? [:]
          here += rows.count
          try await shelf.arrived(
            Arrival(
              asked: asked, anew: true, isFirst: isFirst, isLast: at == tables.count - 1,
              rows: [table: rows], marks: new))
          isFirst = false
          await tell(.arriving(Arriving(here: here, of: all, what: said)))
        }
      } else {
        try await shelf.arrived(
          Arrival(
            asked: asked, anew: isReset, isFirst: true, isLast: true, rows: pull.rows,
            gone: pull.gone, marks: new))
      }
      for (table, rows) in pull.rows {
        for (id, row) in rows {
          let spot = Spot(table: table, row: id)
          touched.insert(spot)
          theirs[spot] = row
          ours.remove(spot)
        }
      }
      for (table, ids) in pull.gone {
        for id in ids { touched.insert(Spot(table: table, row: id)) }
      }
      adopted = nil
      if isReset {
        contents = Contents(await shelf.now)
      }
      await absorb(touched)
      // (what was taken since this pull began still lies over its row)
      if takes == then { overlay = spots(waiting) }
      if !had { await tell(.arriving(nil)) }
      let isFirst = isFirstPull
      isFirstPull = false
      if had { await elsewhere(before, pull, isMissed: isFirst) }
    }
  }

  /// What other devices did: in the sky, and in a word.
  private func elsewhere(_ before: Contents, _ pull: Pull, isMissed: Bool) async {
    let mine = marks["device"]?.text
    var changed: Set<String> = []
    let events = before.sky(to: contents, now: now) {
      table, row in
      guard let by = pull.rows[table]?[row]?["changed_by"]?.text, by != mine else { return nil }
      return contents.devices[by]?.star ?? Star(0)
    }
    // (an echo of one's own says what is known; of what is gone nobody says who did it)
    var played = events.filter { $0.star != nil || $0.kind == .eat || $0.about == .timer }
    for it in played {
      switch it.about {
      case .todo(let id), .goal(let id, _), .routine(let id), .date(let id), .list(let id):
        changed.insert(id)
      default: break
      }
    }
    if !contents.preferences.skyRemote { played = played.filter { $0.about == .timer } }
    for (id, device) in contents.devices where id != mine {
      let was = before.devices[id]
      let isNew = was == nil
      if isNew || (was?.isOnline == false && device.isOnline == true) {
        if contents.preferences.skyRemote {
          played.append(SkyEvent(.join, .device(id), star: device.star))
        }
        if isNew, !isMissed { await tell(.news(.joined(device))) }
      }
    }
    if isMissed { for at in played.indices { played[at].isMissed = true } }
    if !played.isEmpty { await tell(.sky(played)) }
    if !changed.isEmpty, !isMissed { await tell(.news(.changedElsewhere(changed))) }
    await over(before.timer)
  }
  private func star(_ row: Row) -> Star? {
    guard isForeign(row), let by = row["changed_by"]?.text else { return nil }
    return contents.devices[by]?.star
  }
  private func play(_ before: Contents, star: Star?) async {
    let events = before.timer.sky(to: contents.timer, star: star, now: now)
    if !events.isEmpty { await tell(.sky(events)) }
    await over(before.timer)
  }
  /// A phase ended by itself, a moment ago.
  private func over(_ before: FocusTimer) async {
    if let news = contents.news(after: before, now) { await tell(.news(news)) }
  }

  // MARK: Signal and sight

  func signal(_ has: Bool) async {
    guard has != hasSignal else { return }
    hasSignal = has
    isCaughtUp = false
    let news = reach.signal(has, now: Date())
    await tell(.reach(reach.state))
    if let news {
      sentSince = 0
      if news == .noSignal {
        Task { [pace] in
          try? await Task.sleep(for: pace.silence)
          await self.stillNoSignal()
        }
      } else {
        await say(news)
      }
    }
    if has {
      await outbox?.now()
      await live?.now()
    }
  }
  private func stillNoSignal() async {
    if !hasSignal, !isOver { await tell(.news(.noSignal)) }
  }

  func sight(_ inFront: Bool) async {
    if inFront { isFirstPull = true }
    await live?.sight(inFront)
    guard inFront, !isStopped else { return }
    await outbox?.now()
    await pull()
  }

  /// Asked for by a finger: whether the server answers now.
  func tryNow() async -> Bool {
    await live?.now()
    await outbox?.now()
    return await pull()
  }

  /// In the background: sends what waits and brings what is new.
  func refresh() async {
    await outbox?.now()
    guard await pull() else { return }
    for _ in 0..<100 where !waiting.isEmpty && !Task.isCancelled {
      try? await Task.sleep(for: .milliseconds(100))
    }
  }

  func bringIn(_ file: Data) async throws(Trouble) -> Int {
    guard let server else { throw .signedOut }
    let count = try await server.bringIn(file)
    await pull(anew: true)
    return count
  }

  // MARK: Leaving

  /// Everything goes off the phone.
  func leave() async throws {
    isOver = true
    await hangUp()
    try await shelf.clear()
    try? FileManager.default.removeItem(at: twiceFile)
  }
  /// Hangs up, and keeps everything.
  func stop() async {
    isOver = true
    await hangUp()
  }
  private func hangUp() async {
    await outbox?.stop()
    await live?.stop()
    for task in listening { task.cancel() }
    pulling?.cancel()
  }
}

extension Contents {
  /// "Focus complete", where the phase before ended by itself just now.
  func news(after before: FocusTimer, _ now: Moment) -> News? {
    guard timer.lastAt != before.lastAt, timer.version > before.version, let at = timer.lastAt,
      let phase = timer.lastPhase, now - at < 20_000
    else { return nil }
    return .phaseOver(
      phase, next: timer.phase, minutes: Int(focus.length(timer.phase) / 60_000))
  }
}
