import Foundation
import Observation
import Wire

/// The planner on this iPhone, for the pages. What is done is seen at once, kept on the phone before anything else, and
/// sent in order when it can be. Nothing that is touched waits for a server.
@MainActor @Observable
public final class Planner {
  /// Everything there is, as it is shown.
  public private(set) var contents = Contents() {
    didSet { if contents != oldValue { looksAhead() } }
  }
  /// What is on the phone was read.
  public private(set) var isRead = false
  /// Everything there is is here: the first sync is over.
  public private(set) var isWhole = false
  /// How far the first sync is.
  public private(set) var arriving: Arriving?
  /// The day it is in the owner's zone, by the server's clock.
  public private(set) var today = Day(number: 0)
  /// How many changes are not sent yet.
  public private(set) var waiting = 0
  /// *Kept here*.
  public private(set) var kept: [KeptWords] = []
  public private(set) var account: Account?
  public private(set) var facts = ServerFacts()
  /// This iPhone, among the devices.
  public private(set) var device: String?
  public private(set) var hasSignal = true
  public private(set) var reached = Reach.State.unknown
  /// The server is there, as far as one knows.
  public var isReached: Bool { reached != .noSignal && reached != .notAnswering }
  /// So many changes were taken, since the app began: light goes up for each.
  public private(set) var sent = 0
  /// A newer version of the app wrote what is on the phone: so many changes in it are not sent. `startAnew()` goes on
  /// without it.
  public private(set) var isTooOld: Int?
  /// What is on the phone could not be opened: its disk is full, say. `start()` tries again.
  public private(set) var isBroken = false
  private var queued: Set<String> = []

  /// What the planner says by itself. One listener.
  @ObservationIgnored public let news: AsyncStream<News>
  @ObservationIgnored private let say: AsyncStream<News>.Continuation
  /// What happens in the sky, done here or elsewhere. One listener.
  @ObservationIgnored public let happenings: AsyncStream<[SkyEvent]>
  @ObservationIgnored private let happens: AsyncStream<[SkyEvent]>.Continuation

  // MARK: Its parts

  @ObservationIgnored private let folder: URL
  @ObservationIgnored private let vault: any Vault
  @ObservationIgnored private let counted: Counted
  @ObservationIgnored private let pace: Pace
  /// Contents that are only shown: a step, a picture. Nothing is written and nobody is asked.
  @ObservationIgnored private let isShown: Bool
  @ObservationIgnored private var keeper: Keeper?
  @ObservationIgnored private var opening: Task<Void, Never>?
  @ObservationIgnored private var doing: Task<Void, Never>?
  @ObservationIgnored private var ahead: Task<Void, Never>?
  @ObservationIgnored private var deeds = 0
  @ObservationIgnored private var name = "iPhone"
  @ObservationIgnored private var clock = 0.0
  /// A moment at which the clock stands, for a picture.
  @ObservationIgnored private var stands: Moment?

  /// `folder` is the app's own, and is emptied with `signOutHere`.
  public init(
    in folder: URL, vault: some Vault, transport: any Transport = Network(), pace: Pace = Pace()
  ) {
    (news, say) = AsyncStream.makeStream()
    (happenings, happens) = AsyncStream.makeStream(bufferingPolicy: .bufferingNewest(8))
    self.folder = folder
    self.vault = vault
    self.pace = pace
    counted = Counted(transport)
    isShown = false
    account = Account.kept(in: vault)
    facts =
      (try? Data(contentsOf: folder.appendingPathComponent("server.json")))
      .flatMap { try? JSONDecoder().decode(ServerFacts.self, from: $0) } ?? ServerFacts()
    today = contents.today(now)
  }

  /// Contents made for a step or a picture. What is done to them is seen, and goes nowhere. `transport` answers for the
  /// server: what Settings asks for goes there. `now`: the clock stands there.
  public init(
    showing contents: Contents, now: Moment? = nil, account: Account? = nil,
    facts: ServerFacts = ServerFacts(version: "1.5.0", pushKey: "FAKE"), device: String? = nil,
    hasSignal: Bool = true, reached: Reach.State = .fine, waiting: Int = 0,
    queued: Set<String> = [], kept: [KeptWords] = [], arriving: Arriving? = nil,
    traffic: Ledger = Ledger(), transport: any Transport
  ) {
    (news, say) = AsyncStream.makeStream()
    (happenings, happens) = AsyncStream.makeStream(bufferingPolicy: .bufferingNewest(8))
    folder = FileManager.default.temporaryDirectory.appendingPathComponent(
      "stellar-shown-\(Ident.make())")
    vault = NoVault()
    pace = Pace()
    counted = Counted(transport)
    counted.write { $0 = traffic }
    isShown = true
    stands = now
    self.contents = contents
    self.account = account
    self.facts = facts
    self.device = device
    self.hasSignal = hasSignal
    self.reached = hasSignal ? reached : .noSignal
    self.waiting = waiting
    self.queued = queued
    self.kept = kept
    self.arriving = arriving
    isRead = true
    isWhole = arriving == nil
    today = contents.today(self.now)
  }

  // MARK: The server's clock

  /// Now, by the server's clock: the timer and the days go by it.
  public var now: Moment { stands ?? Moment(serverNow()) }
  public func serverNow() -> Date { stands?.date ?? Date(timeIntervalSinceNow: clock) }

  // MARK: Begin

  /// Reads what is there, and goes on with the server. It comes back at once. `name`: what this iPhone is called among
  /// the devices.
  public func start(name: String? = nil) {
    if let name { self.name = name }
    guard !isShown, account != nil, opening == nil else { return }
    isBroken = false
    opening = Task { await open() }
  }
  /// For whoever has to wait for it: an intent, a test.
  public func opened() async {
    start()
    await opening?.value
  }
  /// Once everything that was done is on the disk.
  public func settled() async { await doing?.value }

  private var store: URL { folder.appendingPathComponent("planner.shelf") }

  /// `goesOn`: with the server that is kept. Else what is on the phone is only read.
  private func open(goesOn: Bool = true) async {
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      Self.keepsOutOfBackups(folder)
      let shelf = try await Self.shelf(at: store)
      let keeper = Keeper(shelf, counted, pace, folder: folder) { [weak self] told in
        await self?.took(told)
      }
      self.keeper = keeper
      await keeper.open()
      await keeper.signal(hasSignal)
      isRead = true
      if goesOn, let account {
        let name = name
        Task { await keeper.goOn(account, name: name) }
        Task { await readFacts() }
      }
    } catch Shelf.Wrong.newer(let waiting, _) {
      isTooOld = waiting.count
    } catch {
      isBroken = true
      opening = nil
    }
  }
  /// What is in a planner is on its server; no copy of the phone has it.
  private static func keepsOutOfBackups(_ folder: URL) {
    #if canImport(Darwin)
      var (folder, about) = (folder, URLResourceValues())
      about.isExcludedFromBackup = true
      try? folder.setResourceValues(about)
    #endif
  }
  @concurrent private static func shelf(at file: URL) async throws -> Shelf {
    try Shelf.open(at: file)
  }
  /// Goes on without the file of a newer version, which stays beside and comes back with the newer app.
  public func startAnew() throws {
    try Shelf.putAside(at: store)
    isTooOld = nil
    opening = nil
    start()
  }

  private func took(_ told: Told) {
    switch told {
    case .kept(let it):
      if kept != it.words { kept = it.words }
      if isWhole != it.isWhole { isWhole = it.isWhole }
      if device != it.device { device = it.device }
      // (something was done since: what comes after it has that, too)
      guard it.deeds >= deeds else { return }
      if waiting != it.waiting { waiting = it.waiting }
      let rows = Self.named(it.rows)
      if queued != rows { queued = rows }
      if contents != it.contents { contents = it.contents }
    case .clock(let ahead):
      clock = ahead
      looksAhead()
    case .arriving(let it): if arriving != it { arriving = it }
    case .sky(let events): happens.yield(events)
    case .reach(let state): if reached != state { reached = state }
    case .news(let it): say.yield(it)
    case .sent(let many): sent += many
    }
  }

  // MARK: What the clock does

  /// What comes by itself: midnight, a date, the end of a phase.
  private func looksAhead() {
    let day = contents.today(now)
    if day != today { today = day }
    ahead?.cancel()
    guard stands == nil else { return }
    let now = now
    let ends = contents.timer.status == .running ? contents.timer.endsAt : nil
    // (the server moves it on by itself, and is only waited for where it is there)
    let patience =
      isShown || !hasSignal || !isReached ? 0 : Int64(pace.scheduler / .milliseconds(1))
    let due = ends.map { max($0, now) + patience }
    let zone = contents.preferences.zone
    let date = contents.events.values.lazy
      .map { (at: Moment(day: $0.day, minutes: $0.time?.minutes ?? 0, in: zone), id: $0.id) }
      .filter { $0.at > now }.min { $0.at < $1.at }
    let midnight = (day + 1).begins(in: zone)
    let next = min(due ?? midnight, date?.at ?? midnight, midnight)
    ahead = Task { [weak self] in
      try? await Task.sleep(for: .milliseconds(max(next - now, 1)))
      guard !Task.isCancelled, let self else { return }
      if let date, self.now >= date.at { self.happens.yield([.init(.merge, .date(date.id))]) }
      if next == due, self.contents.timer.endsAt == ends, self.contents.timer.isDue(at: self.now) {
        self.timer(.advance)
      }
      self.looksAhead()
    }
  }

  // MARK: Doing

  /// Seen at once, then kept, then sent.
  private func act(_ changes: [Change]) {
    guard !changes.isEmpty else { return }
    let before = contents
    var new = contents
    for change in changes { new.take(change) }
    deeds += 1
    contents = new
    let events = before.sky(to: new, now: now)
    if !events.isEmpty { happens.yield(events) }
    if let news = new.news(after: before.timer, now) { say.yield(news) }
    if !isShown || !isReached {
      waiting += changes.count
      queued.formUnion(Self.named(Set(changes.flatMap(\.touches).map(\.row))))
    }
    guard !isShown else { return }
    let (last, opening) = (doing, opening)
    doing = Task {
      await last?.value
      await opening?.value
      do {
        guard let keeper else { throw Trouble.notKept }
        try await keeper.act(changes)
      } catch { say.yield(.notKept) }
    }
  }
  private var at: Date { stands?.date ?? Date() }
  /// A day of a routine is the routine's, too.
  private static func named(_ rows: Set<String>) -> Set<String> {
    rows.union(rows.compactMap { RoutineLog.Key($0)?.routine })
  }

  /// A small ring stands at it: it is not sent yet, and cannot be just now. Of a routine, one of its days.
  public func isQueued(_ id: String) -> Bool {
    queued.contains(id) && !(reached == .fine || reached == .unknown)
  }

  // MARK: Tasks

  /// Writes a task down. One in a list has no date; it comes last in its list.
  @discardableResult
  public func add(_ todo: Todo) -> Done? {
    var it = clean(todo)
    guard !it.name.isEmpty else { return nil }
    it.order = Rank.atEnd(contents.todos.values.filter { $0.list == it.list }.map(\.order))
    it.createdAt = now
    act([
      Deeds.create(
        Table.tasks, it.id, it.row, needs: Deeds.needs(Table.taskLists, it.list), at: at)
    ])
    return nil
  }
  private func clean(_ todo: Todo) -> Todo {
    var it = todo
    it.name = String(it.name.trimmed.prefix(500))
    it.note = it.note?.kept
    if it.list != nil { it.due = nil }
    if it.due == nil { it.time = nil }
    return it
  }

  /// A task as it is now: only what is another is sent. An empty name is not taken.
  @discardableResult
  public func save(_ todo: Todo) -> Done? {
    guard let old = contents.todos[todo.id] else { return add(todo) }
    var it = clean(todo)
    guard !it.name.isEmpty else { return nil }
    if it.list != old.list {
      it.order = Rank.atEnd(contents.todos.values.filter { $0.list == it.list }.map(\.order))
    }
    (it.isDone, it.doneAt) = (old.isDone, old.doneAt)
    let patch = Deeds.differ(old.row, it.row)
    guard !patch.isEmpty else { return nil }
    act([
      Deeds.update(
        Table.tasks, it.id, patch, also: Deeds.needs(Table.taskLists, it.list), at: at)
    ])
    guard it.list != old.list, let list = it.list.flatMap({ contents.taskLists[$0] }) else {
      return nil
    }
    return Done("In \(list.name).")
  }

  /// The circle.
  @discardableResult
  public func setDone(todo id: String, _ isDone: Bool) -> Done? {
    guard let it = contents.todos[id], it.isDone != isDone else { return nil }
    let wasClear = contents.todayTodos(today).isClear
    act([
      Deeds.update(
        Table.tasks, id, ["completed": .bool(isDone), "completed_at": .moment(isDone ? now : nil)],
        at: at)
    ])
    guard isDone else { return nil }
    let isLast = !wasClear && contents.todayTodos(today).isClear
    return Done(isLast ? "That was all of today." : "Done.") { [weak self] in
      self?.setDone(todo: id, false)
    }
  }

  @discardableResult
  public func deleteTodo(_ id: String) -> Done? {
    guard let it = contents.todos[id] else { return nil }
    act([Deeds.delete(Table.tasks, id, at: at)])
    return Done("\(Words.named(it.name)) is deleted.") { [weak self] in self?.again(it) }
  }
  /// The server keeps a deleted task for 30 days and takes none with its id: it comes back as a new one.
  private func again(_ todo: Todo) {
    var it = Todo(
      name: todo.name, note: todo.note, due: todo.due, time: todo.time, list: todo.list,
      isDone: todo.isDone, doneAt: todo.doneAt, order: todo.order, createdAt: todo.createdAt)
    if let list = it.list, contents.taskLists[list] == nil { it.list = nil }
    act([
      Deeds.create(
        Table.tasks, it.id, it.row, needs: Deeds.needs(Table.taskLists, it.list), at: at)
    ])
  }

  /// *Move all to today*.
  @discardableResult
  public func moveOverdue() -> Done? {
    let late = contents.todayTodos(today).overdue
    guard !late.isEmpty else { return nil }
    let back = late.compactMap { it in it.due.map { (id: it.id, due: $0) } }
    act([Deeds.moves(late.map { ($0.id, today) }, overdueOn: today, at: at)])
    return Done("Moved to today.") { [weak self] in
      guard let self else { return }
      self.act([Deeds.moves(back, overdueOn: nil, at: self.at)])
    }
  }

  /// To its new place in its list, or among those of its day: before another one, or last.
  @discardableResult
  public func moveTodo(_ id: String, before other: String?) -> Done? {
    guard let it = contents.todos[id] else { return nil }
    let all =
      it.list.map { contents.todos(in: $0, done: true) }
      ?? contents.todos.values.filter { $0.list == nil && $0.due == it.due }.sorted(
        by: Todo.byOrder)
    move(Table.tasks, all.map { ($0.id, $0.order) }, id, before: other)
    return nil
  }
  private func move(
    _ table: String, _ all: [(id: String, order: Double)], _ id: String, before other: String?
  ) {
    guard let from = all.firstIndex(where: { $0.id == id }) else { return }
    let place = other.flatMap { other in all.firstIndex { $0.id == other } } ?? all.count
    let moves =
      Rank.move(all.map(\.order), from: from, to: place > from ? place - 1 : place) ?? [:]
    act(
      moves.sorted { $0.key < $1.key }.map {
        Deeds.update(table, all[$0.key].id, ["sort_order": .amount($0.value)], at: at)
      })
  }

  // MARK: Lists, of tasks and of goals

  @discardableResult
  public func save(_ list: ItemList) -> Done? {
    var it = list
    it.name = String(it.name.trimmed.prefix(120))
    guard !it.name.isEmpty else { return nil }
    let there = it.kind == .tasks ? contents.taskLists : contents.goalLists
    if let old = there[it.id] {
      let patch = Deeds.differ(old.row, it.row)
      if !patch.isEmpty { act([Deeds.update(it.table, it.id, patch, at: at)]) }
    } else {
      it.order = Rank.atEnd(there.values.map(\.order))
      it.createdAt = now
      act([Deeds.create(it.table, it.id, it.row, at: at)])
    }
    return nil
  }
  /// It and everything in it. Asked first, for there is no way back.
  @discardableResult
  public func deleteList(_ list: ItemList) -> Done? {
    let inside: [Change.Touch] =
      list.kind == .tasks
      ? contents.todos.values.filter { $0.list == list.id }.map { .init(Table.tasks, $0.id, nil) }
      : contents.goals.values.filter { $0.list == list.id }.map { .init(Table.goals, $0.id, nil) }
    act([Deeds.delete(list.table, list.id, also: inside, at: at)])
    return nil
  }
  @discardableResult
  public func moveList(_ id: String, before other: String?) -> Done? {
    let isGoals = contents.goalLists[id] != nil
    let all = isGoals ? contents.goalListsInOrder : contents.taskListsInOrder
    move(
      isGoals ? Table.goalLists : Table.taskLists, all.map { ($0.id, $0.order) }, id, before: other)
    return nil
  }

  // MARK: Goals

  @discardableResult
  public func save(_ goal: Goal) -> Done? {
    var it = goal
    it.name = String(it.name.trimmed.prefix(500))
    it.note = it.note?.kept
    guard it.wrong == nil else { return nil }
    let needs = Deeds.needs(Table.goalLists, it.list)
    guard let old = contents.goals[it.id] else {
      it.order = Rank.atEnd(contents.goals(in: it.list).map(\.order))
      it.createdAt = now
      act([Deeds.create(Table.goals, it.id, it.row, needs: needs, at: at)])
      return nil
    }
    (it.amount, it.isDone, it.doneAt) = (old.amount, old.isDone, old.doneAt)
    if it.measure.isCounted {
      it.isDone = it.isReached
      it.doneAt = it.isDone ? old.doneAt ?? now : nil
    } else if old.measure.isCounted {
      // ("Switching to a todo goal clears …")
      (it.amount, it.isDone, it.doneAt) = (0, false, nil)
    }
    let patch = Deeds.differ(old.row, it.row)
    guard !patch.isEmpty else { return nil }
    // (what follows from its total is the server's to say; that one counted up is not done as a tick, is said)
    var derived: Set<String> = ["current_amount", "completed", "completed_at"]
    if !it.measure.isCounted { derived.remove("completed") }
    act([
      Deeds.update(
        Table.goals, it.id, patch.filter { !derived.contains($0.key) }, seen: patch, also: needs,
        at: at)
    ])
    return nil
  }

  /// The circle of a goal that is done with a tick.
  @discardableResult
  public func setDone(goal id: String, _ isDone: Bool) -> Done? {
    guard let it = contents.goals[id], !it.measure.isCounted, it.isDone != isDone else {
      return nil
    }
    act([
      Deeds.update(
        Table.goals, id, ["completed": .bool(isDone), "completed_at": .moment(isDone ? now : nil)],
        at: at)
    ])
    return isDone ? Done("Done.") { [weak self] in self?.setDone(goal: id, false) } : nil
  }

  private func counted(_ goal: Goal, _ amount: Double) -> Row {
    let amount = max(0, amount)
    let isDone = goal.measure.total.map { amount >= $0 } ?? false
    return [
      "current_amount": .amount(amount), "completed": .bool(isDone),
      "completed_at": .moment(isDone ? goal.doneAt ?? now : nil),
    ]
  }
  /// − and +. Steps of several devices add up, and each counts once.
  @discardableResult
  public func step(goal id: String, by delta: Double) -> Done? {
    guard let it = contents.goals[id], it.measure.isCounted, delta != 0, delta.isFinite,
      it.amount > 0 || delta > 0
    else { return nil }
    act([Deeds.step(it, by: delta, counted(it, it.amount + delta), at: at)])
    return nil
  }
  /// A number that was typed.
  @discardableResult
  public func setAmount(goal id: String, _ amount: Double) -> Done? {
    guard let it = contents.goals[id], it.measure.isCounted, amount.isFinite, it.amount != amount
    else { return nil }
    act([
      Deeds.update(
        Table.goals, id, ["current_amount": .amount(max(0, amount))], seen: counted(it, amount),
        at: at)
    ])
    return nil
  }
  @discardableResult
  public func deleteGoal(_ id: String) -> Done? {
    guard let it = contents.goals[id] else { return nil }
    act([Deeds.delete(Table.goals, id, at: at)])
    return Done("\(Words.named(it.name)) is deleted.") { [weak self] in
      guard let self, self.contents.goalLists[it.list] != nil else { return }
      let new = Goal(
        list: it.list, name: it.name, note: it.note, measure: it.measure, amount: it.amount,
        isDone: it.isDone, doneAt: it.doneAt, order: it.order, createdAt: it.createdAt)
      self.act([
        Deeds.create(
          Table.goals, new.id, new.row, needs: Deeds.needs(Table.goalLists, new.list), at: self.at)
      ])
    }
  }
  @discardableResult
  public func moveGoal(_ id: String, before other: String?) -> Done? {
    guard let it = contents.goals[id] else { return nil }
    move(Table.goals, contents.goals(in: it.list).map { ($0.id, $0.order) }, id, before: other)
    return nil
  }

  // MARK: Routines

  /// "Changes apply to every day, past and future."
  @discardableResult
  public func save(_ routine: Routine) -> Done? {
    var it = routine
    it.name = String(it.name.trimmed.prefix(200))
    it.note = it.note?.kept
    it.emoji = it.emoji?.kept
    guard it.wrong == nil else { return nil }
    guard let old = contents.routines[it.id] else {
      it.order = Rank.atEnd(contents.routines.values.map(\.order))
      it.createdAt = now
      act([Deeds.create(Table.routines, it.id, it.row, at: at)])
      return nil
    }
    var patch = Deeds.differ(old.row, it.row)
    guard !patch.isEmpty else { return nil }
    // (the server looks at these together)
    if it.frequency != old.frequency {
      for field in ["frequency", "weekdays", "interval_days"] { patch[field] = it.row[field] }
    }
    if it.measure != old.measure {
      for field in ["type", "total_amount", "unit"] { patch[field] = it.row[field] }
    }
    // A day that is not planned any more goes, and another type or total begins anew.
    let isAnew =
      it.measure.isCounted != old.measure.isCounted || it.measure.total != old.measure.total
    let days = contents.logs.values.filter { $0.key.routine == it.id }.compactMap {
      log -> Change.Touch? in
      if !it.isPlanned(on: log.key.day) { return .init(Table.logs, log.key.text, nil) }
      return isAnew ? .init(Table.logs, log.key.text, ["completed": false, "amount": 0]) : nil
    }
    act([Deeds.update(Table.routines, it.id, patch, also: days, at: at)])
    return nil
  }
  /// It and all of its history. Asked first, for there is no way back.
  @discardableResult
  public func deleteRoutine(_ id: String) -> Done? {
    guard contents.routines[id] != nil else { return nil }
    let days = contents.logs.keys.filter { $0.routine == id }.map {
      Change.Touch(Table.logs, $0.text, nil)
    }
    act([Deeds.delete(Table.routines, id, also: days, at: at)])
    return nil
  }
  @discardableResult
  public func moveRoutine(_ id: String, before other: String?) -> Done? {
    move(Table.routines, contents.routinesInOrder.map { ($0.id, $0.order) }, id, before: other)
    return nil
  }

  @discardableResult
  public func log(routine id: String, _ day: Day, done: Bool) -> Done? {
    guard contents.routines[id]?.measure == .tick else { return nil }
    return log(RoutineLog(routine: id, day: day, isDone: done, amount: done ? 1 : 0))
  }
  @discardableResult
  public func log(routine id: String, _ day: Day, amount: Double) -> Done? {
    guard amount.isFinite, let total = contents.routines[id]?.measure.total else { return nil }
    let amount = max(0, amount)
    return log(RoutineLog(routine: id, day: day, isDone: amount >= total, amount: amount))
  }
  private func log(_ it: RoutineLog) -> Done? {
    guard let routine = contents.routines[it.key.routine], routine.isPlanned(on: it.key.day),
      it.key.day <= today, contents.logs[it.key] != it
    else { return nil }
    let was = contents.share(on: it.key.day) ?? 0
    act([Deeds.log(it, isCounted: routine.measure.isCounted, at: at)])
    let isWhole = was < 1 && (contents.share(on: it.key.day) ?? 0) >= 1
    return isWhole ? Done("The day is whole.") : nil
  }

  // MARK: Dates

  @discardableResult
  public func save(_ event: DateEvent) -> Done? {
    var it = event
    it.name = String(it.name.trimmed.prefix(120))
    guard !it.name.isEmpty else { return nil }
    guard let old = contents.events[it.id] else {
      act([Deeds.create(Table.events, it.id, it.row, at: at)])
      return nil
    }
    let patch = Deeds.differ(old.row, it.row)
    if !patch.isEmpty { act([Deeds.update(Table.events, it.id, patch, at: at)]) }
    return nil
  }
  @discardableResult
  public func deleteEvent(_ id: String) -> Done? {
    guard let it = contents.events[id] else { return nil }
    act([Deeds.delete(Table.events, id, at: at)])
    return Done("\(Words.named(it.name)) is deleted.") { [weak self] in
      guard let self else { return }
      self.act([Deeds.create(Table.events, it.id, it.row, at: self.at)])
    }
  }

  // MARK: The two block lists

  /// One or many, as they were typed or pasted. What is no website is given back, with the sentence for under the field.
  @discardableResult
  public func addSites(_ text: String, to list: BlockList) -> Sites.Added {
    let out = Sites.sort(
      text, into: Set(contents.sites(list).map(\.site)),
      planner: account?.address.origin.host()?.lowercased())
    for from in stride(from: 0, to: out.new.count, by: 500) {
      act([Deeds.sites(list, add: Array(out.new[from..<min(from + 500, out.new.count)]), at: at)])
    }
    return out
  }
  @discardableResult
  public func removeSite(_ id: String) -> Done? {
    guard let it = contents.sites[id] else { return nil }
    act([Deeds.sites(it.list, remove: it, at: at)])
    return nil
  }

  // MARK: Quotes and settings

  @discardableResult
  public func save(_ quote: Quote) -> Done? {
    guard contents.quotes[quote.id] == nil, let text = quote.text.kept else { return nil }
    var it = quote
    it.text = String(text.prefix(500))
    it.author = String(it.author.trimmed.prefix(120))
    it.isBuiltIn = false
    it.createdAt = now
    act([Deeds.create(Table.quotes, it.id, it.row, at: at)])
    return nil
  }
  @discardableResult
  public func deleteQuote(_ id: String) -> Done? {
    guard let it = contents.quotes[id], !it.isBuiltIn else { return nil }
    act([Deeds.delete(Table.quotes, id, at: at)])
    return Done("The quote is removed.") { [weak self] in
      guard let self else { return }
      self.act([Deeds.create(Table.quotes, it.id, it.row, at: self.at)])
    }
  }

  @discardableResult
  public func save(_ preferences: Preferences) -> Done? {
    var it = preferences
    it.lifespan = min(max(it.lifespan, 1), 150)
    let patch = Deeds.differ(contents.preferences.row, it.row)
    if !patch.isEmpty { act([Deeds.one(Table.settings, "settings", patch, at: at)]) }
    return nil
  }
  @discardableResult
  public func save(_ focus: FocusSettings) -> Done? {
    var it = focus
    it.focus = min(max(it.focus, 1), 600)
    it.shortBreak = min(max(it.shortBreak, 1), 600)
    it.longBreak = min(max(it.longBreak, 1), 600)
    it.rounds = min(max(it.rounds, 1), 12)
    let patch = Deeds.differ(contents.focus.row, it.row)
    if !patch.isEmpty { act([Deeds.one(Table.focusSettings, "focus/settings", patch, at: at)]) }
    return nil
  }

  // MARK: The timer

  /// A press on its keys. What it does not offer now does nothing.
  @discardableResult
  public func timer(_ action: FocusTimer.Action) -> Done? {
    let (timer, now) = (contents.timer, now)
    guard
      let (after, over) = try? timer.applying(
        action, seen: timer.version, at: now, contents.focus)
    else { return nil }
    act([Deeds.timer(action, seen: timer.version, after, over, now: now, at: at)])
    return nil
  }

  // MARK: Kept here

  /// *Send it again*, or *Take the kept one*.
  public func sendAgain(_ it: KeptWords) { settle(it) { try await $0.send(kept: $1) } }
  /// *Throw it away*, or *Good as it is*.
  public func throwAway(_ it: KeptWords) { settle(it) { try await $0.drop(kept: $1) } }
  private func settle(
    _ it: KeptWords, _ work: @escaping @Sendable (Keeper, String) async throws -> Void
  ) {
    guard let keeper else {
      kept.removeAll { $0.id == it.id }
      return
    }
    let last = doing
    doing = Task {
      await last?.value
      do { try await work(keeper, it.id) } catch { say.yield(.notKept) }
    }
  }

  // MARK: The server

  /// What the server alone can answer, for Settings. Nil while there is none.
  public var server: Server? { account.map { Server($0, counted) } }

  /// Whether a planner is there. The token never goes along.
  public func look(at address: Address) async throws(NotThisOne) -> ServerFacts {
    var limits = Connection.Limits()
    limits.read = .seconds(10)
    let connection = Connection(address: address, token: nil, transport: counted, limits: limits)
    _ = try await connection.instance(of: "Stellar")
    let found: JSON?
    do throws(Trouble) {
      found = try await connection.read("instance", etag: nil).flatMap { JSON(parsing: $0.body) }
    } catch { throw .trouble(error) }
    guard let found else { throw .nothing }
    return ServerFacts(found)
  }

  public enum NotConnected: Error, Equatable, Sendable {
    /// `signedOut`: the planner doesn't know this token.
    case trouble(Trouble)
    /// It is another planner than the one on the phone, where so many changes wait for the old one: `leaving: true` lets
    /// them go.
    case another(waiting: Int)
    /// The phone could not keep it: its keychain or its disk refused.
    case notKept
  }
  /// Takes this account, and makes the phone one of its devices. What is on the phone stays when it is the same planner,
  /// as after a token was stopped.
  public func connect(_ new: Account, name: String, leaving: Bool = false)
    async throws(NotConnected)
  {
    self.name = name
    if isShown {
      account = new
      return
    }
    let one = Server(new, counted)
    let facts: ServerFacts
    do throws(Trouble) {
      _ = try await one.register(name)
      facts = try await one.facts()
    } catch { throw .trouble(error) }
    // What is on the phone is read before anything of it can be sent: it may be another planner's, and there may be no
    // account with it (a phone that was set up from a backup has the one and not the other).
    if opening == nil { opening = Task { await open(goesOn: false) } }
    await opening?.value
    if keeper == nil, isTooOld == nil { throw .notKept }
    // (where neither says which it is, it goes by the address)
    let isSame =
      self.facts.planner == nil && facts.planner == nil
      ? account?.address == new.address : self.facts.planner == facts.planner
    if !isSame, waiting > 0 || !kept.isEmpty || isWhole || !contents.todos.isEmpty {
      if waiting > 0, !leaving { throw .another(waiting: waiting) }
      do { try await empty() } catch { throw .notKept }
    }
    guard new.keep(in: vault) else { throw .notKept }
    account = new
    reached = hasSignal ? .unknown : .noSignal
    if let keeper {
      keep(facts)
      Task { await keeper.goOn(new, name: name) }
    } else {
      opening = nil
      await opened()
      if keeper == nil { throw .notKept }
      keep(facts)
    }
  }

  private func keep(_ said: ServerFacts) {
    var new = said
    // (one that is known is never forgotten for an answer that leaves it out)
    new.planner = new.planner ?? facts.planner
    if facts != new { facts = new }
    guard !isShown, let data = try? JSONEncoder().encode(new) else { return }
    try? data.write(to: folder.appendingPathComponent("server.json"), options: .atomic)
  }
  /// What the server says of itself now: it may be newer than it was.
  public func readFacts() async {
    let asked = account
    if let new = try? await server?.facts(), account == asked, asked != nil { keep(new) }
  }

  /// *Sign out here*: takes this iPhone off the planner's devices, where there is signal, and everything off the iPhone.
  /// The token goes on working until it is stopped.
  public func signOutHere() async throws(Trouble) {
    if let device, let server, hasSignal {
      var quick = server
      quick.limit = .seconds(5)
      _ = try? await quick.tell("DELETE", "v1/devices/\(Address.part(device))")
    }
    if !isShown { do { try await empty() } catch { throw .notKept } }
    Account.forget(in: vault)
    account = nil
    facts = ServerFacts()
  }
  private func empty() async throws {
    await opening?.value
    await doing?.value
    try await keeper?.leave()
    keeper = nil
    opening = nil
    deeds = 0
    contents = Contents()
    (waiting, queued, kept, arriving, device) = (0, [], [], nil, nil)
    (isWhole, isRead) = (false, false)
    facts = ServerFacts()
    reached = hasSignal ? .unknown : .noSignal
    try? FileManager.default.removeItem(at: folder.appendingPathComponent("server.json"))
  }

  /// A file that was exported: how many things came in.
  public func bringIn(_ file: Data) async throws(Trouble) -> Int {
    if let keeper { return try await keeper.bringIn(file) }
    guard let server else { throw .signedOut }
    return try await server.bringIn(file)
  }

  /// Something else of the server's: `ask("POST", "push/app", …)`. The path is below `/api/v1`.
  @discardableResult
  public func ask(_ method: String, _ path: String, _ body: JSON? = nil) async throws(Trouble)
    -> JSON
  {
    guard let server else { throw .signedOut }
    let answer = try await server.ask(method, "v1/" + path, [:], body?.data)
    guard let it = JSON(parsing: answer) else { throw .notUnderstood }
    return it
  }

  // MARK: Signal and sight

  /// iOS says whether there is a network.
  public func signal(_ has: Bool) {
    hasSignal = has
    if isShown { reached = has ? .fine : .noSignal }
    Task { [keeper] in await keeper?.signal(has) }
  }
  /// The app is in front, or left.
  public func sight(_ inFront: Bool) {
    looksAhead()
    Task { [keeper] in await keeper?.sight(inFront) }
  }
  /// *Try now*: whether the server answers.
  @discardableResult
  public func tryNow() async -> Bool { isShown ? isReached : await keeper?.tryNow() ?? false }
  /// In the background: sends what waits, and brings what is new.
  public func refresh() async {
    await opened()
    await keeper?.refresh()
  }
  /// What went over the wire. Looked at once a second, only while it is seen.
  public var traffic: Ledger { counted.now }

  /// How much room it takes on this iPhone, in bytes.
  @concurrent public func room() async -> Int64 {
    let files = FileManager.default.enumerator(
      at: folder, includingPropertiesForKeys: [.fileSizeKey])
    var all: Int64 = 0
    while let file = files?.nextObject() as? URL {
      all += Int64((try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
    }
    return all
  }

  /// For what stands outside the app.
  public func outside(isLocked: Bool = false) -> Glance {
    contents.glance(now, isLocked: isLocked)
  }
  /// What is in the sky now.
  public func sky(month: Day? = nil) -> SkyPicture { contents.sky(now, month: month) }

  /// For a test: the app ends, and lets go of its store.
  func stop() async {
    await opening?.value
    await doing?.value
    ahead?.cancel()
    await keeper?.stop()
    weak let store = keeper?.shelf
    (keeper, opening) = (nil, nil)
    for _ in 0..<1000 where store != nil { try? await Task.sleep(for: .milliseconds(5)) }
  }
}

private struct NoVault: Vault {
  func data(for key: String) -> Data? { nil }
  func set(_ data: Data?, for key: String) -> Bool { true }
}
