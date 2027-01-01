import Foundation
import Synchronization
import Testing
import Wire

@testable import Core

final class Memory: Vault {
  private let all = Mutex<[String: Data]>([:])
  func data(for key: String) -> Data? { all.withLock { $0[key] } }
  func set(_ data: Data?, for key: String) -> Bool {
    all.withLock { $0[key] = data }
    return true
  }
}

/// One iPhone with a planner: what it says and what its sky played is written down.
@MainActor final class Phone {
  let way: Served.Way
  let vault = Memory()
  let folder = FileManager.default.temporaryDirectory.appendingPathComponent(
    "stellar-test-\(Ident.make())")
  private(set) var planner: Planner
  private(set) var news: [News] = []
  private(set) var sky: [SkyEvent] = []
  private var hearing: [Task<Void, Never>] = []
  private var pace: Pace

  static var quick: Pace {
    var it = Pace()
    it.live.first = .milliseconds(20)
    it.live.longest = .milliseconds(100)
    it.live.lookWithout = .milliseconds(100)
    it.live.lookAnyway = .seconds(20)
    it.live.outOfSight = .milliseconds(50)
    it.live.steady = .milliseconds(10)
    it.first = .milliseconds(20)
    it.longest = .milliseconds(150)
    it.late = .zero
    it.scheduler = .milliseconds(100)
    it.silence = .milliseconds(20)
    return it
  }

  init(_ server: Served, pace: Pace = Phone.quick) {
    way = server.way()
    self.pace = pace
    planner = Planner(in: folder, vault: vault, transport: way, pace: pace)
    hears()
  }
  deinit { try? FileManager.default.removeItem(at: folder) }

  private func hears() {
    let planner = planner
    hearing = [
      Task { [weak self] in for await it in planner.news { self?.news.append(it) } },
      Task { [weak self] in for await it in planner.happenings { self?.sky += it } },
    ]
  }
  func connect(_ token: String = World.token) async throws {
    try await planner.connect(
      Account(address: Address(typed: World.address), token: token), name: "Ada’s iPhone")
    await until { self.planner.isWhole && self.planner.reached == .fine }
  }
  func signal(_ has: Bool) {
    way.hasSignal = has
    planner.signal(has)
  }
  /// The app ends, and is opened again.
  func again() async {
    await planner.stop()
    for one in hearing { one.cancel() }
    planner = Planner(in: folder, vault: vault, transport: way, pace: pace)
    hears()
    planner.signal(way.hasSignal)
    planner.start(name: "Ada’s iPhone")
    await planner.opened()
  }
  func forget() { (news, sky) = ([], []) }
}

@MainActor func until(
  _ seconds: Double = 8, _ about: Comment? = nil, at place: SourceLocation = #_sourceLocation,
  _ isSo: () -> Bool
) async {
  let end = Date().addingTimeInterval(seconds)
  while !isSo(), Date() < end { try? await Task.sleep(for: .milliseconds(5)) }
  if !isSo() { Issue.record(about ?? "It never came to that.", sourceLocation: place) }
}

@MainActor private func connected(_ contents: Contents = World.contents) async throws -> (
  Served, Phone
) {
  let server = Served(contents)
  let phone = Phone(server)
  try await phone.connect()
  return (server, phone)
}

@MainActor @Suite(.serialized) struct Syncs {
  // MARK: The first time

  @Test func everythingComes() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    #expect(it.contents.todos == World.contents.todos)
    #expect(it.contents.goals == World.contents.goals && it.contents.logs == World.contents.logs)
    #expect(it.contents.sites == World.contents.sites)
    #expect(it.contents.sessions == World.contents.sessions)
    #expect(it.contents.preferences == World.contents.preferences)
    // By the server's clock it is New Year's Eve, whatever the phone says.
    #expect(it.today == World.today && abs(it.now - server.now) < 2000)
    #expect(it.arriving == nil && it.device != nil && it.facts.takesProof)
    #expect(it.waiting == 0 && phone.news.isEmpty)
    await until { it.contents.devices[it.device ?? ""]?.isOnline == true }
  }

  @Test func wrongTokenAndWrongAddress() async throws {
    let server = Served()
    let phone = Phone(server)
    let address = try Address(typed: World.address)
    await #expect(throws: Planner.NotConnected.trouble(.signedOut)) {
      try await phone.planner.connect(Account(address: address, token: "sp_wrong"), name: "P")
    }
    #expect(phone.planner.account == nil && phone.vault.data(for: Account.key) == nil)
    #expect(try await phone.planner.look(at: address).passcodeLength == 6)
    server.set {
      $0.instead = { _ in
        World.Desk.yes(["name": "Feed", "version": "1", "api_version": 1, "configured": true])
      }
    }
    await #expect(throws: NotThisOne.another(name: "Feed")) {
      try await phone.planner.look(at: address)
    }
    server.set {
      $0.instead = { _ in
        World.Desk.yes(["name": "Stellar", "version": "1", "api_version": 1, "configured": false])
      }
    }
    await #expect(throws: NotThisOne.notSetUp) { try await phone.planner.look(at: address) }
  }

  // MARK: No signal

  @Test func noSignalAndTheAppEnds() async throws {
    let (server, phone) = try await connected()
    phone.signal(false)
    await until { phone.news.contains(.noSignal) }
    var it = phone.planner
    let list = ItemList(kind: .tasks, name: "Cellar", emoji: "🔦")
    it.save(list)
    let task = Todo(name: "  Find the key ", due: it.today, list: list.id)
    it.add(task)
    let plain = Todo(name: "Buy stamps", due: it.today, time: TimeOfDay(18, 0))
    it.add(plain)
    let dentist = it.contents.todayTodos(it.today).due[0]
    #expect(it.setDone(todo: dentist.id, true)?.words == "Done.")
    let run = it.contents.goals.values.first { $0.name == "Run 500 km" }!
    for _ in 0..<3 { it.step(goal: run.id, by: 1) }
    it.log(routine: World.id("routine", 2), it.today, amount: 8)
    #expect(it.contents.goals[run.id]?.amount == 415)
    #expect(it.contents.todos[task.id]?.name == "Find the key")
    #expect(it.contents.todos[task.id]?.due == nil)
    await it.settled()
    #expect(it.waiting == 8 && it.isQueued(task.id) && it.isQueued(World.id("routine", 2)))
    let before = it.contents

    await phone.again()
    it = phone.planner
    await until { it.isRead }
    #expect(it.contents == before && it.waiting == 8)
    #expect(server.table(Table.tasks)[task.id] == nil)

    phone.signal(true)
    await until { it.waiting == 0 && it.reached == .fine }
    await until { server.contents.todos[task.id]?.list == list.id }
    #expect(server.contents.goals[run.id]?.amount == 415)
    #expect(server.contents.todos[dentist.id]?.isDone == true)
    #expect(server.contents.todos[plain.id]?.time == TimeOfDay(18, 0))
    #expect(
      server.contents.log(World.id("routine", 2), World.today)?.isDone == true)
    await until { it.contents.todos == server.contents.todos }
    #expect(!it.isQueued(task.id))
  }

  @Test func backOnlineSaysHowMany() async throws {
    let (_, phone) = try await connected()
    phone.signal(false)
    await until { phone.news.contains(.noSignal) }
    phone.planner.add(Todo(name: "One"))
    phone.planner.add(Todo(name: "Two"))
    await phone.planner.settled()
    phone.signal(true)
    await until { phone.news.contains(.back(sent: 2)) }
  }

  // MARK: Two devices

  @Test func anotherDeviceIsSeenAtOnce() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    phone.forget()
    server.other { $0.tables[Table.tasks]?[World.id("task", 2)]?["completed"] = true }
    await until { it.contents.todos[World.id("task", 2)]?.isDone == true }
    await until { phone.sky.contains { $0.kind == .nova } }
    let nova = phone.sky.first { $0.kind == .nova }
    #expect(nova?.star == Star(1) && nova?.about == .todo(World.id("task", 2)))
    #expect(phone.news == [.changedElsewhere([World.id("task", 2)])])

    phone.forget()
    server.other { $0.tables[Table.tasks]?[World.id("task", 4)] = nil }
    await until { it.contents.todos[World.id("task", 4)] == nil }
    await until { phone.sky.map(\.kind) == [.eat] }

    // One's own comes back without a word and without a star.
    phone.forget()
    it.save(Todo(id: World.id("task", 3), name: "Plan the whole week", due: it.today))
    await until {
      it.waiting == 0 && server.contents.todos[World.id("task", 3)]?.name == "Plan the whole week"
    }
    try await Task.sleep(for: .milliseconds(150))
    #expect(phone.sky.map(\.kind) == [.glint] && phone.sky[0].star == nil && phone.news.isEmpty)
  }

  @Test func skyOfOthersCanBeOff() async throws {
    let (server, phone) = try await connected()
    var mine = phone.planner.contents.preferences
    mine.skyRemote = false
    phone.planner.save(mine)
    await until { phone.planner.waiting == 0 }
    phone.forget()
    server.other { $0.tables[Table.tasks]?[World.id("task", 2)]?["completed"] = true }
    await until { phone.planner.contents.todos[World.id("task", 2)]?.isDone == true }
    try await Task.sleep(for: .milliseconds(50))
    #expect(!phone.sky.contains { $0.star != nil || $0.kind == .nova })
  }

  @Test func wordsChangedOnTwoDevices() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    let id = World.id("task", 2)
    phone.signal(false)
    var mine = it.contents.todos[id]!
    mine.name = "Call the dentist about Friday"
    mine.time = TimeOfDay(10, 0)
    it.save(mine)
    await it.settled()
    try await Task.sleep(for: .milliseconds(30))
    server.other {
      $0.tables[Table.tasks]?[id]?["name"] = "Call the dentist about Thursday"
      $0.tables[Table.tasks]?[id]?["description"] = "Ask for the bill."
    }
    phone.signal(true)
    await until { it.waiting == 0 && it.kept.count == 1 }
    await until { it.contents.todos[id]?.name == "Call the dentist about Thursday" }
    // Theirs is the newer one; what only one side changed stays from that side.
    let now = server.contents.todos[id]!
    #expect(now.name == "Call the dentist about Thursday" && now.time == TimeOfDay(10, 0))
    #expect(now.note == "Ask for the bill.")
    #expect(it.kept[0].words == "Call the dentist about Friday")
    #expect(it.kept[0].why == .twice(stands: "Call the dentist about Thursday"))
    #expect(phone.news.contains { if case .twice = $0 { true } else { false } })

    it.sendAgain(it.kept[0])
    await until { server.contents.todos[id]?.name == "Call the dentist about Friday" }
    await until { it.kept.isEmpty && it.waiting == 0 }
  }

  @Test func deletedHereAndChangedThere() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    let id = World.id("task", 2)
    phone.signal(false)
    it.deleteTodo(id)
    await it.settled()
    try await Task.sleep(for: .milliseconds(30))
    server.other { $0.tables[Table.tasks]?[id]?["name"] = "Call the other dentist" }
    phone.signal(true)
    await until { it.contents.todos[id]?.name == "Call the other dentist" }
    #expect(phone.news.contains(.stays(name: "Call the dentist")))
    #expect(server.contents.todos[id] != nil && it.waiting == 0)
  }

  @Test func whatWasMissedLandsTogether() async throws {
    let (server, phone) = try await connected()
    phone.planner.sight(false)
    try await Task.sleep(for: .milliseconds(150))
    phone.forget()
    server.other {
      $0.tables[Table.tasks]?[World.id("task", 2)]?["completed"] = true
      $0.tables[Table.tasks]?[World.id("task", 3)]?["completed"] = true
    }
    try await Task.sleep(for: .milliseconds(100))
    #expect(phone.sky.isEmpty)
    phone.planner.sight(true)
    await until { phone.sky.filter { $0.kind == .nova }.count == 2 }
    #expect(phone.sky.allSatisfy { $0.isMissed })
  }

  // MARK: What goes wrong on the way

  @Test func lostAnswersDoNothingTwice() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    let lost = Mutex<Set<String>>([])
    // Of each address the first answer is lost: it was done all the same.
    server.set {
      $0.loses = { what in
        !what.hasPrefix("GET") && lost.withLock { $0.insert(what).inserted }
      }
    }
    let run = it.contents.goals.values.first { $0.name == "Run 500 km" }!
    let count = server.contents.todos.count
    it.add(Todo(name: "Once"))
    it.step(goal: run.id, by: 2)
    it.step(goal: run.id, by: 3)
    let event = it.contents.events.values.first { $0.name == "Lisbon trip" }!
    it.deleteEvent(event.id)
    await until { it.waiting == 0 }
    #expect(server.contents.todos.count == count + 1)
    #expect(server.contents.goals[run.id]?.amount == 417)
    #expect(server.contents.events[event.id] == nil && it.kept.isEmpty)
  }

  @Test func slowServerHoldsNothingUp() async throws {
    let (server, phone) = try await connected()
    server.set { $0.takes = .milliseconds(400) }
    let began = ContinuousClock.now
    let task = Todo(name: "At once", due: phone.planner.today)
    phone.planner.add(task)
    phone.planner.setDone(todo: task.id, true)
    #expect(phone.planner.contents.todos[task.id]?.isDone == true)
    #expect(ContinuousClock.now - began < .milliseconds(100))
    await until { phone.planner.waiting == 0 && server.contents.todos[task.id]?.isDone == true }
  }

  @Test func proxyInBetweenLosesNothing() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    server.set {
      $0.instead = { _ in
        Reply(status: 502, headers: ["Content-Type": "text/html"], body: Data("<h1>Bad</h1>".utf8))
      }
    }
    let task = Todo(name: "Through it")
    it.add(task)
    try await Task.sleep(for: .milliseconds(300))
    #expect(it.waiting == 1 && it.kept.isEmpty && it.contents.todos[task.id] != nil)
    server.set {
      $0.instead = { _ in
        World.Desk.no(429, "rate_limited", "Slow down a little.", after: 1)
      }
    }
    try await Task.sleep(for: .milliseconds(300))
    server.set { $0.instead = nil }
    await until { it.waiting == 0 && server.contents.todos[task.id] != nil }
  }

  @Test func withoutALine() async throws {
    let server = Served()
    server.set { $0.knowsLive = false }
    let phone = Phone(server)
    try await phone.planner.connect(
      Account(address: Address(typed: World.address), token: World.token), name: "P")
    await until { phone.planner.isWhole }
    server.other { $0.tables[Table.tasks]?[World.id("task", 2)]?["name"] = "By looking" }
    await until { phone.planner.contents.todos[World.id("task", 2)]?.name == "By looking" }
  }

  // MARK: Refused

  @Test func refusedIsKept() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    let bad = Todo(name: "Buy tickets for the 31st of February")
    it.add(bad)
    it.add(Todo(name: "The next one goes on"))
    await until { it.kept.count == 1 && it.waiting == 0 }
    #expect(it.kept[0].words == bad.name && it.kept[0].why == .refused("There is no such day."))
    #expect(it.kept[0].what == "A task" && it.kept[0].canSend)
    #expect(it.contents.todos[bad.id] == nil)
    await until { phone.news.contains(.refused(it.kept[0])) }
    await phone.again()
    #expect(phone.planner.kept.count == 1)
    phone.planner.sendAgain(phone.planner.kept[0])
    await until { server.asked.filter { $0 == "POST v1/tasks" }.count >= 3 }
    await until { phone.planner.kept.count == 1 && phone.planner.waiting == 0 }
    phone.planner.throwAway(phone.planner.kept[0])
    await until { phone.planner.kept.isEmpty }
  }

  @Test func wordsForWhatIsGoneStay() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    let id = World.id("task", 2)
    phone.signal(false)
    var task = it.contents.todos[id]!
    task.note = "Ask about the key for the cellar too"
    it.save(task)
    it.setDone(todo: World.id("task", 3), true)
    await it.settled()
    server.other {
      $0.tables[Table.tasks]?[id] = nil
      $0.tables[Table.tasks]?[World.id("task", 3)] = nil
    }
    phone.signal(true)
    await until { it.kept.count == 1 && it.waiting == 0 }
    #expect(it.kept[0].words == "Ask about the key for the cellar too" && !it.kept[0].canSend)
    await until { it.contents.todos[id] == nil && it.contents.todos[World.id("task", 3)] == nil }
  }

  // MARK: The token

  @Test func stoppedTokenKeepsEverything() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    server.set { $0.tokens = [:] }
    it.add(Todo(name: "While signed out"))
    await until { phone.news.contains(.signedOut) }
    it.add(Todo(name: "And another"))
    await it.settled()
    #expect(it.reached == .signedOut && it.waiting == 2 && it.contents.todos.count > 15)
    server.set { $0.tokens = ["sp_FAKEnew": nil] }
    try await phone.connect("sp_FAKEnew")
    await until { it.waiting == 0 }
    #expect(server.contents.todos.values.contains { $0.name == "While signed out" })
    #expect(server.contents.todos.values.contains { $0.name == "And another" })
  }

  @Test func anotherPlanner() async throws {
    let (_, phone) = try await connected()
    let it = phone.planner
    phone.signal(false)
    it.add(Todo(name: "Not sent"))
    await it.settled()
    phone.signal(true)
    phone.way.server.set {
      $0.instead = { what in
        what == "GET v1/instance"
          ? World.Desk.yes([
            "name": "Stellar", "version": "1", "api_version": 1, "configured": true,
            "supabaseUrl": "https://other.example.com",
          ]) : what.hasPrefix("POST v1/tasks") ? World.Desk.no(500, "internal_error", "No.") : nil
      }
    }
    let new = Account(address: try Address(typed: "other.example.com"), token: World.token)
    await #expect(throws: Planner.NotConnected.another(waiting: 1)) {
      try await it.connect(new, name: "P")
    }
    try await it.connect(new, name: "P", leaving: true)
    await until { it.isWhole }
    #expect(it.waiting == 0 && !it.contents.todos.values.contains { $0.name == "Not sent" })
  }

  /// A phone that was set up from a backup: what waits is there, and no account is.
  @Test func nothingOfOnePlannerGoesToAnother() async throws {
    let (_, phone) = try await connected()
    phone.signal(false)
    phone.planner.add(Todo(name: "A secret of the old one"))
    await phone.planner.settled()
    Account.forget(in: phone.vault)
    await phone.again()
    phone.signal(true)
    #expect(phone.planner.account == nil)
    phone.way.server.set { it in
      it.instead = { what in
        what == "GET v1/instance"
          ? World.Desk.yes([
            "name": "Stellar", "version": "1", "api_version": 1, "configured": true,
            "supabaseUrl": "https://other.example.com",
          ]) : nil
      }
      it.asked = []
    }
    let new = Account(address: try Address(typed: "other.example.com"), token: World.token)
    await #expect(throws: Planner.NotConnected.another(waiting: 1)) {
      try await phone.planner.connect(new, name: "P")
    }
    try await Task.sleep(for: .milliseconds(200))
    #expect(!phone.way.server.asked.contains("POST v1/tasks"))
    #expect(phone.planner.account == nil && phone.planner.waiting == 1)
    try await phone.planner.connect(new, name: "P", leaving: true)
    await until { phone.planner.isWhole }
    #expect(!phone.way.server.contents.todos.values.contains { $0.name.contains("secret") })
  }
  /// The same planner again: what waited goes, also where the account was lost.
  @Test func samePlannerAfterABackup() async throws {
    let (server, phone) = try await connected()
    phone.signal(false)
    phone.planner.add(Todo(name: "Waited for it"))
    await phone.planner.settled()
    Account.forget(in: phone.vault)
    await phone.again()
    phone.signal(true)
    try await phone.connect()
    await until { server.contents.todos.values.contains { $0.name == "Waited for it" } }
  }
  @Test func calledOffIsNeverSent() async throws {
    let (server, phone) = try await connected()
    let desk = phone.planner.server!
    server.set { $0.asked = [] }
    let task = Task {
      withUnsafeCurrentTask { $0?.cancel() }
      try await desk.makeToken(name: "Never", passcode: World.passcode)
    }
    await #expect(throws: Trouble.self) { try await task.value }
    #expect(!server.asked.contains("POST v1/tokens"))
  }

  @Test func signingOutHere() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    let device = it.device!
    try await it.signOutHere()
    #expect(it.account == nil && it.contents.todos.isEmpty && !it.isWhole)
    #expect(server.table(Table.devices)[device] == nil)
    #expect(phone.vault.data(for: Account.key) == nil)
    try await phone.connect()
    #expect(phone.planner.contents.todos.count == World.contents.todos.count)
  }

  // MARK: The timer

  @Test func timerGoesOnEveryDevice() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    it.timer(.start)
    #expect(it.contents.timer.status == .running && it.contents.timer.version == 1)
    await until { server.contents.timer.status == .running }
    #expect(phone.sky.contains { $0.kind == .gather })
    await until { it.waiting == 0 && it.contents.timer == server.contents.timer }
    it.timer(.resume)  // it offers none
    #expect(it.contents.timer.status == .running)
    it.timer(.pause)
    it.timer(.resume)
    it.timer(.skip)
    await until { it.waiting == 0 && server.contents.timer.version == 4 }
    await until {
      it.contents.timer == server.contents.timer && it.contents.timer.phase == .shortBreak
    }
    await until { it.contents.sessions == server.contents.sessions }
    #expect(it.contents.sessions.count == World.contents.sessions.count + 1)
    #expect(!phone.news.contains(.timerUsedElsewhere))
  }

  @Test func timerWithoutSignal() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    phone.signal(false)
    it.timer(.start)
    it.timer(.pause)
    it.timer(.resume)
    await it.settled()
    phone.signal(true)
    await until { server.contents.timer.version == 3 && it.waiting == 0 }
    await until { it.contents.timer == server.contents.timer }
    #expect(it.contents.timer.status == .running)
  }

  @Test func timerUsedElsewhere() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    phone.signal(false)
    it.timer(.start)
    it.timer(.pause)
    await it.settled()
    var theirs = FocusTimer()
    for action in [FocusTimer.Action.start, .skip] {
      theirs = try theirs.applying(action, seen: theirs.version, at: server.now, FocusSettings())
        .timer
    }
    let row = theirs.row
    server.other { $0.tables[Table.one]?[Table.timer] = row }
    phone.signal(true)
    await until { phone.news.contains(.timerUsedElsewhere) && it.waiting == 0 }
    await until { it.contents.timer.version == 2 && it.contents.timer.status == .awaiting }
    #expect(server.contents.timer.phase == .shortBreak && it.kept.isEmpty)
    it.timer(.start)
    await until { server.contents.timer.status == .running && it.waiting == 0 }
    #expect(phone.news.filter { $0 == .timerUsedElsewhere }.count == 1)
  }

  @Test func phaseIsOver() async throws {
    let (server, phone) = try await connected()
    var short = FocusTimer()
    short.status = .running
    short.version = 1
    short.startedAt = server.now + -1_499_700
    short.endsAt = server.now + 300
    short.total = 1_500_000
    let row = short.row
    server.other { $0.tables[Table.one]?[Table.timer] = row }
    await until { phone.planner.contents.timer.status == .running }
    // The server does nothing: after a moment the phone moves it on.
    await until { server.contents.timer.phase == .shortBreak && phone.planner.waiting == 0 }
    #expect(phone.news.contains(.phaseOver(.focus, next: .shortBreak, minutes: 5)))
    #expect(phone.sky.contains { $0.kind == .shell })
    await until { phone.planner.contents.timer == server.contents.timer }
    try await Task.sleep(for: .milliseconds(100))
    #expect(phone.news.filter { if case .phaseOver = $0 { true } else { false } }.count == 1)
  }

  @Test func siteThatIsTakenOffStaysOff() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    it.removeSite("nuclear:reddit.com")
    await until { it.waiting == 0 && server.contents.sites["nuclear:reddit.com"] == nil }
    // (nothing else brings another pull)
    try await Task.sleep(for: .milliseconds(200))
    #expect(it.contents.sites["nuclear:reddit.com"] == nil)
    await phone.again()
    #expect(phone.planner.contents.sites["nuclear:reddit.com"] == nil)
  }

  // MARK: Every kind of deed

  @Test func everyDeedArrives() async throws {
    let (server, phone) = try await connected()
    let it = phone.planner
    func same(_ about: Comment) async {
      await until(8, about) {
        it.waiting == 0 && it.contents.todos.count == server.contents.todos.count
      }
      try? await Task.sleep(for: .milliseconds(30))
      await until(8, about) {
        let (a, b) = (it.contents, server.contents)
        return a.todos.mapValues(\.name) == b.todos.mapValues(\.name)
          && a.goals.mapValues(\.amount)
            == b.goals.mapValues(\.amount)
          && a.routines == b.routines && a.logs == b.logs
          && a.events == b.events && Set(a.sites.keys) == Set(b.sites.keys)
          && a.quotes.keys == b.quotes.keys && a.focus == b.focus
          && a.preferences == b.preferences && a.taskLists.keys == b.taskLists.keys
          && a.goalLists.keys == b.goalLists.keys
      }
    }
    // Tasks
    let moved = it.moveOverdue()
    #expect(moved?.words == "Moved to today.")
    #expect(it.contents.todayTodos(it.today).overdue.isEmpty)
    await same("moved")
    #expect(server.asked.contains("POST v1/tasks/postpone-overdue"))
    moved?.undo?()
    await same("moved back")
    #expect(server.contents.todos[World.id("task", 1)]?.due == it.today - 1)
    let deleted = it.deleteTodo(World.id("task", 3))
    #expect(deleted?.words == "“Plan the week” is deleted.")
    await same("deleted")
    deleted?.undo?()
    await same("back again")
    #expect(
      server.contents.todos.values.contains { $0.note == "Three outcomes, not thirty tasks." })
    var task = it.contents.todos[World.id("task", 6)]!
    task.list = World.id("list", 0)
    #expect(it.save(task)?.words == "In Groceries.")
    it.moveTodo(task.id, before: it.contents.todos(in: World.id("list", 0), done: true)[0].id)
    await same("into a list")
    #expect(server.contents.todos[task.id]?.due == nil)
    #expect(server.contents.todos(in: World.id("list", 0), done: true)[0].id == task.id)
    it.deleteList(it.contents.taskLists[World.id("list", 1)]!)
    await same("list deleted")
    // Goals
    var run = it.contents.goals.values.first { $0.name == "Run 500 km" }!
    it.setAmount(goal: run.id, 500)
    #expect(it.contents.goals[run.id]?.isReached == true)
    #expect(phone.sky.contains { $0.kind == .collide } || it.contents.goals[run.id]!.isDone)
    await same("amount")
    run = it.contents.goals[run.id]!
    run.measure = .tick
    it.save(run)
    await same("kind")
    #expect(it.contents.goals[run.id]?.isDone == false)
    it.deleteGoal(run.id)?.undo?()
    await same("goal back")
    it.setDone(goal: it.contents.goals.values.first { $0.name == "Paint the hallway" }!.id, true)
    it.moveList(World.id("planet", 3), before: World.id("planet", 0))
    await same("goals")
    #expect(server.contents.goalListsInOrder[0].id == World.id("planet", 3))
    // Routines
    var water = it.contents.routines[World.id("routine", 2)]!
    it.log(routine: water.id, it.today - 1, amount: 3)
    it.log(routine: World.id("routine", 1), it.today, done: true)
    #expect(it.log(routine: World.id("routine", 1), it.today + 1, done: true) == nil)
    #expect(it.contents.log(World.id("routine", 1), it.today + 1) == nil)
    await same("logs")
    water.name = "Drink more water"
    it.save(water)
    let new = Routine(name: "Stretch", starts: it.today, frequency: .weekdays([1, 2]))
    it.save(new)
    await same("routines")
    it.deleteRoutine(World.id("routine", 3))
    await same("routine deleted")
    // Dates, sites, quotes, settings
    it.deleteEvent(World.id("date", 0))?.undo?()
    it.save(DateEvent(name: "New", day: it.today + 3))
    #expect(
      it.addSites("https://www.example.net/x, youtube.com", to: .focus).new == ["example.net"])
    it.removeSite("focus:youtube.com")
    await same("sites")
    it.removeSite("focus:example.net")
    it.deleteQuote(World.id("quote", 2))?.undo?()
    #expect(it.deleteQuote(World.id("quote", 1)) == nil)
    var focus = it.contents.focus
    focus.nuclearListOn = false
    focus.focus = 50
    it.save(focus)
    var mine = it.contents.preferences
    mine.birthdate = nil
    mine.weekStart = 0
    it.save(mine)
    await same("settings")
    #expect(server.contents.focus.focus == 50 && server.contents.preferences.birthdate == nil)
    #expect(
      it.kept.isEmpty && !phone.news.contains { if case .refused = $0 { true } else { false } })
  }

  @Test func lastOfTheDay() async throws {
    let (_, phone) = try await connected()
    let it = phone.planner
    let open = it.contents.todayTodos(it.today)
    let all = open.overdue + open.due
    for one in all.dropLast() { #expect(it.setDone(todo: one.id, true)?.words == "Done.") }
    let done = it.setDone(todo: all.last!.id, true)
    #expect(done?.words == "That was all of today." && it.contents.numbers(it.today).done == 5)
    done?.undo?()
    #expect(it.contents.todos[all.last!.id]?.isDone == false)
    await until { phone.sky.contains { $0.kind == .arms } && phone.sky.last?.kind == .back }
  }

  // MARK: What the server alone can answer

  @Test func withThePasscode() async throws {
    let (server, phone) = try await connected()
    let desk = phone.planner.server!
    await #expect { try await desk.tokens(passcode: "000000") } throws: {
      ($0 as? Trouble)?.isWrongPasscode == true
    }
    #expect(try await desk.tokens(passcode: World.passcode).count == 2)
    let made = try await desk.makeToken(name: "Watch", passcode: World.passcode)
    #expect(made.whole?.hasPrefix("sp_") == true)
    try await desk.stopToken(made.id, passcode: World.passcode)
    #expect(try await desk.tokens(passcode: World.passcode).map(\.id) == ["k1", "k2"])
    try await desk.removePasskey("p1", passcode: World.passcode)
    #expect(try await desk.passkeys(passcode: World.passcode).isEmpty)
    try await desk.changePasscode(to: "271828", passcode: World.passcode)
    for _ in 0..<4 { _ = try? await desk.sql(passcode: World.passcode) }
    await #expect {
      try await desk.verifyTables(passcode: World.passcode)
    } throws: { if case .wait(30, _)? = $0 as? Trouble { true } else { false } }
    #expect(try await desk.testConnection().allSatisfy { $0.isFine })
    #expect(try await desk.updateTables() == nil)
    #expect(try await desk.connection().isCurrent)
    #expect(try await phone.planner.bringIn(try await desk.export()) == 312)
    await #expect(throws: Trouble.self) { try await phone.planner.bringIn(Data("{}".utf8)) }
    // Never in an address, and never kept.
    #expect(!server.asked.contains { $0.contains(World.passcode) })
    #expect(!phone.planner.traffic.crossings.contains { $0.path.contains(World.passcode) })
  }

  @Test func fromAWidget() async throws {
    let (server, phone) = try await connected()
    let errand = Errand(vault: phone.vault, transport: phone.way)!
    try await errand.complete(World.id("task", 2))
    #expect(server.contents.todos[World.id("task", 2)]?.isDone == true)
    #expect(try await errand.timer(.start).status == .running)
    #expect(try await errand.timer(.start).version == 1)
    #expect(try await errand.timer(.pause).status == .paused)
    #expect(try await errand.timer(.start).status == .running)
    await until { phone.planner.contents.timer.version == 3 }
    phone.way.hasSignal = false
    await #expect(throws: Trouble.noSignal) { try await errand.complete(World.id("task", 3)) }
    #expect(Errand(vault: Memory()) == nil)
  }

  // MARK: Only shown

  @Test func shownContents() async throws {
    let it = Planner(
      showing: World.contents, now: World.now, account: World.account, device: World.iPhone,
      hasSignal: false, kept: World.kept, transport: World.Desk())
    #expect(it.today == World.today && it.contents.numbers(it.today).focusMinutes == 38)
    it.add(Todo(name: "Shown", due: it.today))
    #expect(it.waiting == 1 && it.contents.todayTodos(it.today).due.count == 4)
    #expect(it.addSites("example.com", to: .nuclear).words?.hasPrefix("That would close") == true)
    it.timer(.start)
    #expect(it.contents.timer.left(at: it.now, it.contents.focus) == 1_500_000)
    it.throwAway(it.kept[0])
    #expect(it.kept.count == 2)
    #expect(try await it.server!.devices().count == 3)
  }
}
