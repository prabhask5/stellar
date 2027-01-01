import Foundation
import Testing
import Wire

@testable import Core

/// What the web app makes of the same things (`golden.mjs`).
private let golden: JSON = {
  let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    .appendingPathComponent("golden.jsonl")
  return (try? Data(contentsOf: file)).flatMap { JSON(parsing: $0) } ?? .null
}()
private func all(_ key: String) -> [JSON] { golden[key]?.list ?? [] }

extension JSON {
  fileprivate var day: Day { Day(text ?? "") ?? Day(number: 0) }
  fileprivate var whole: Int { Int(number ?? -1) }
  fileprivate var texts: [String] { list?.compactMap(\.text) ?? [] }
  fileprivate var moment: Moment? { number.map { Moment(ms: Int64($0)) } }
  fileprivate var routine: Routine {
    Routine(id: "r", row: (object ?? [:]).merging(["name": "R"]) { $1 })!
  }
  fileprivate var focus: FocusSettings { FocusSettings(row: object) }
  /// A state of the web app's machine, whose moments are numbers.
  fileprivate var timer: FocusTimer {
    var row = object ?? [:]
    for key in ["phase_started_at", "phase_ends_at", "last_completed_at"] {
      row[key] = row[key]?.moment.map { .text($0.text) } ?? .null
    }
    return FocusTimer(row: row)
  }
}

@Suite struct Rules {
  @Test func golds() { #expect(golden["tasks"]?.list?.count == 160) }

  @Test func routinesArePlanned() {
    #expect(all("recurrence").count > 20)
    for it in all("recurrence") {
      #expect(
        it["routine"]!.routine.isPlanned(on: it["date"]!.day) == it["expected"]?.bool,
        "\(it["name"]!)")
    }
    for it in all("next") {
      #expect(
        it["routine"]!.routine.next(14, from: it["from"]!.day).map(\.text) == it["dates"]?.texts)
    }
    for it in all("frequencies") {
      let row = (it.object ?? [:]).merging(["start_date": "2026-01-01"]) { $1 }
      #expect(Words.frequency(JSON.object(row).routine.frequency) == it["said"]?.text)
    }
  }

  @Test func streaks() {
    #expect(all("streaks").count > 8)
    for it in all("streaks") {
      let done = Set(it["completed"]?.texts ?? [])
      #expect(
        it["routine"]!.routine.streak(today: it["today"]!.day) { done.contains($0.text) }
          == it["expected"]?.whole, "\(it["name"]!)")
    }
  }

  @Test func timerGoesTheSameWay() {
    #expect(all("timers").count == 7)
    for one in all("timers") {
      var timer = FocusTimer()
      for (n, step) in (one["steps"]?.list ?? []).enumerated() {
        let about: Comment = "\(one["name"]!), step \(n)"
        let action = FocusTimer.Action(rawValue: step["action"]!.text!)!
        do throws(FocusTimer.No) {
          let (after, over) = try timer.applying(
            action, seen: step["seen"]!.int!, at: step["now"]!.moment!, one["settings"]!.focus
          ) { "sitting" }
          #expect(step["ok"]?.bool == true, about)
          timer = after
          #expect((over == nil) == step["session"]?.isNull, about)
          if let over, let was = step["session"] {
            #expect(over.startedAt == was["started_at"]?.moment, about)
            #expect(over.endedAt == was["ended_at"]?.moment, about)
            #expect(over.phase.rawValue == was["phase"]?.text, about)
            #expect(over.planned == was["planned_seconds"]?.whole, about)
            #expect(over.actual == was["actual_seconds"]?.whole, about)
            #expect(over.isComplete == was["completed"]?.bool, about)
            #expect(over.round == was["round"]?.whole, about)
          }
        } catch {
          let said: [FocusTimer.No: String] = [
            .another: "version_conflict", .impossible: "invalid_transition", .notDue: "not_due",
          ]
          #expect(step["error"]?.text == said[error], about)
        }
        #expect(timer == step["state"]!.timer, about)
      }
    }
  }

  @Test func websites() {
    for it in all("sites") {
      let expected: Sites.Read =
        it["value"]?.text.map(Sites.Read.site) ?? .wrong(it["message"]?.text ?? "")
      #expect(Sites.read(it["input"]!.text!) == expected)
    }
  }
  @Test func severalSitesAtOnce() {
    let out = Sites.sort(
      "reddit.com, https://www.YouTube.com/x; bad\nnope planner.example.com youtube.com",
      into: ["reddit.com"], planner: "planner.example.com")
    #expect(out.new == ["youtube.com"] && out.there == ["reddit.com"])
    #expect(out.wrong == ["bad", "nope", "planner.example.com"])
    #expect(out.words == "That would close your planner too. Its own address stays open.")
    #expect(
      Sites.sort("example.com", into: [], planner: "planner.example.com").wrong == ["example.com"])
    #expect(
      Sites.sort("bad one", into: [], planner: nil).words
        == "2 entries are not valid websites: bad, one.")
    #expect(
      Sites.sort("reddit.com", into: ["reddit.com"], planner: nil).words
        == "reddit.com is already in this list.")
    #expect(Sites.sort("a.com b.com", into: [], planner: nil).words == nil)
  }

  @Test func calendar() {
    for it in all("months") {
      let day = it["date"]!.day
      #expect(day.adding(months: it["n"]!.whole).text == it["added"]?.text)
      #expect(day.startOfWeek(it["weekStart"]!.whole).text == it["week"]?.text)
      #expect(
        day.monthGrid(it["weekStart"]!.whole).map { $0.map(\.text) }
          == it["grid"]?.list?.map(\.texts)
      )
    }
  }
  @Test func howMuchOfTheYear() {
    for it in all("spans") {
      var mine = Preferences()
      mine.zone = it["zone"]!.text!
      mine.weekStart = it["weekStart"]!.whole
      mine.birthdate = it["birthdate"]?.text.flatMap { Day($0) }
      let span = TimeProgress(it["now"]!.moment!, mine)
      for (key, n) in [
        ("day", span.day), ("week", span.week), ("month", span.month), ("year", span.year),
      ] { #expect(abs(n - (it[key]?.number ?? 9)) < 1e-9, "\(key) \(it)") }
      #expect((span.life == nil) == it["life"]?.isNull)
      if let life = span.life { #expect(abs(life - (it["life"]?.number ?? 9)) < 1e-9) }
    }
  }
  @Test func countingDown() {
    for it in all("countdowns") {
      let event = DateEvent(
        name: "", day: it["event"]!["date"]!.day,
        time: it["event"]?["time"]?.text.flatMap { TimeOfDay($0) })
      let down = Countdown(it["now"]!.moment!, to: event, in: it["zone"]!.text!)
      let was = it["it"]!
      #expect(down.isPast == was["past"]?.bool && down.isToday == was["today"]?.bool, "\(it)")
      #expect(down.left == was["ms"]?.int, "\(it)")
      for unit in Countdown.Unit.allCases {
        #expect(down(unit) == was[unit.rawValue]?.whole, "\(unit) \(it)")
      }
      #expect(down.units.map(\.rawValue) == it["units"]?.texts)
    }
  }
  @Test func goals() {
    for it in all("goals") {
      let goals = (it["goals"]?.list ?? []).enumerated().map { n, one in
        Goal(
          id: "\(n)",
          row: (one.object ?? [:]).merging(["name": "G", "list_id": "l"]) { $1 })!
      }
      for (goal, was) in zip(goals, it["goals"]?.list ?? []) {
        #expect(goal.share == was["share"]?.number && goal.over == was["over"]?.number)
        #expect(goal.isReached == was["reached"]?.bool)
      }
      let (list, was) = (ListProgress(goals), it["list"]!)
      #expect(abs(list.share - was["fraction"]!.number!) < 1e-12)
      #expect(abs(list.over - was["over"]!.number!) < 1e-12)
      #expect(list.percent == was["percent"]?.whole && list.reached == was["complete"]?.whole)
      #expect(list.isWhole == was["allComplete"]?.bool)
    }
  }
  @Test func howItIsSaid() {
    for it in all("percents") {
      #expect(Progress.percent(it.list![0].number!) == it.list![1].whole)
    }
    for it in all("amounts") { #expect(Words.amount(it.list![0].number!) == it.list![1].text) }
    for it in all("durations") {
      #expect(Words.duration(minutes: it.list![0].number!) == it.list![1].text)
    }
    for it in all("clocks") { #expect(Words.clock(Int64(it.list![0].whole)) == it.list![1].text) }
    for it in all("times") {
      #expect(Words.time(TimeOfDay(it.list![0].text!)!) == it.list![1].text)
    }
    for it in all("hashes") {
      #expect(Hash.of(it.list![0].text!) == UInt32(it.list![1].whole))
      #expect(Hash.of(it.list![0].text!, 2) == UInt32(it.list![2].whole))
    }
    let today = Day("2026-12-31")!
    for it in all("days") {
      #expect(Words.relative(it["date"]!.day, today: today) == it["relative"]?.text)
      #expect(Words.long(it["date"]!.day) == it["long"]?.text)
    }
    #expect(Words.compact(2.5e12) == "2.5T" && Words.compact(12_345) == "12.3K")
    #expect(Words.wait(24) == "Too many tries. Again in 24 seconds.")
  }

  @Test func sameTasksOnEachPage() {
    var it = Contents()
    it.preferences.zone = "UTC"
    for one in all("tasks") {
      it.put(Table.tasks, one["id"]!.text!, one.object)
    }
    #expect(it.todos.count == 160)
    let today = Day("2026-12-31")!
    let now = it.todayTodos(today)
    #expect(now.overdue.map(\.id) == golden["today"]?["overdue"]?.texts)
    #expect(now.due.map(\.id) == golden["today"]?["today"]?.texts)
    for (done, was) in zip([false, true], all("all")) {
      let groups = it.allTodos(today, done: done)
      #expect(groups.map { $0.todos.map(\.id) } == was.list?.map { $0["ids"]!.texts })
    }
    for (done, was) in zip([false, true], all("lists")) {
      #expect(it.todos(in: "a", done: done).map(\.id) == was.texts)
    }
    for was in all("due") {
      let words = it.todos[was.list![0].text!]!.dueWords(today)
      #expect(words?.text == was.list![1]["text"]?.text)
      #expect(words.map(\.isLate) == was.list![1]["tone"]?.text.map { $0 == "warning" })
    }
  }

  @Test func order() {
    #expect(Rank.move([1024, 2048, 3072], from: 2, to: 0) == [2: 0])
    #expect(Rank.move([1024, 2048, 3072], from: 0, to: 1) == [0: 2560])
    #expect(Rank.move([1024, 2048, 3072], from: 0, to: 2) == [0: 4096])
    #expect(Rank.move([1024, 2048], from: 1, to: 1) == nil)
    // No room between them: all of them anew.
    #expect(Rank.move([1, 1, 5], from: 2, to: 1) == [0: 1024, 2: 2048, 1: 3072])
  }

  @Test func rowsComeBackAsTheyWere() {
    let world = World.contents
    for (table, _) in Table.all {
      let ids: [String] =
        switch table {
        case Table.tasks: Array(world.todos.keys)
        case Table.goals: Array(world.goals.keys)
        case Table.routines: Array(world.routines.keys)
        case Table.logs: world.logs.keys.map(\.text)
        case Table.events: Array(world.events.keys)
        case Table.sites: Array(world.sites.keys)
        case Table.sessions: Array(world.sessions.keys)
        case Table.quotes: Array(world.quotes.keys)
        default: []
        }
      var copy = world
      for id in ids {
        let row = world.row(table, id)
        #expect(row != nil)
        copy.put(table, id, nil)
        copy.put(table, id, row)
      }
      #expect(copy == world, "\(table)")
    }
    #expect(FocusTimer(row: world.timer.row) == world.timer)
    #expect(Preferences(row: world.preferences.row) == world.preferences)
  }

  @Test func cursors() {
    #expect(
      Pull.micros("2026-12-31T10:00:07.120001+00:00")! - Pull.micros("2026-12-31T10:00:07.12Z")!
        == 1)
    #expect(Pull.micros("2026-12-31T10:00:07+00:00")! % 1_000_000 == 0)
    #expect(Pull.micros("nothing") == nil)
  }
}

@Suite struct SkyTests {
  private let now = World.now
  private func events(_ change: (inout Contents) -> Void) -> [SkyEvent.Kind] {
    var new = World.contents
    change(&new)
    return World.contents.sky(to: new, now: now).map(\.kind)
  }

  @Test func whatPlaysForEach() {
    let it = World.contents
    let today = World.today
    let (late, due) = (it.todayTodos(today).overdue[0], it.todayTodos(today).due[0])
    #expect(events { $0.todos["new"] = Todo(id: "new", name: "New") } == [.born])
    #expect(events { $0.todos[due.id]?.isDone = true } == [.nova])
    #expect(events { $0.todos[due.id] = nil } == [.eat])
    #expect(events { $0.todos[due.id]?.name = "Other" } == [.glint])
    #expect(events { $0.todos[late.id]?.due = today } == [.comet])
    #expect(
      events { new in
        for it in it.todayTodos(today).overdue + it.todayTodos(today).due {
          new.todos[it.id]?.isDone = true
          new.todos[it.id]?.doneAt = World.now
        }
      }.last == .arms)
    let done = it.todayTodos(today).done[0]
    #expect(events { $0.todos[done.id]?.isDone = false } == [.back])
    let goal = it.goals.values.first { $0.measure.isCounted && !$0.isReached }!
    #expect(events { $0.goals[goal.id]?.amount += 0.5 } == [.arm])
    #expect(
      events {
        $0.goals[goal.id]?.amount = goal.measure.total!
        $0.goals[goal.id]?.isDone = true
      } == [.collide])
    var off = World.contents
    off.focus.nuclearListOn = false
    #expect(off.sky(to: World.contents, now: now).map(\.kind) == [.embers])
    #expect(
      events {
        $0.sites["nuclear:x.com"] = BlockedSite(list: .nuclear, site: "x.com")
      } == [.eat])
    // A list takes its tasks along, as one thing.
    let list = it.taskListsInOrder[0]
    #expect(
      events { new in
        new.taskLists[list.id] = nil
        new.todos = new.todos.filter { $0.value.list != list.id }
      } == [.eat])
  }
  @Test func theDayIsWhole() {
    let it = World.contents.routines(on: World.today).filter { !$0.isDone }
    #expect(it.count > 1)
    var some = World.contents
    for one in it.dropLast() {
      let was = some
      some.logs[.init(routine: one.id, day: World.today)] = RoutineLog(
        routine: one.id, day: World.today, isDone: true, amount: one.routine.measure.total ?? 1)
      #expect(was.sky(to: some, now: now).map(\.kind) == [.shoot])
    }
    let was = some
    let last = it.last!
    some.logs[.init(routine: last.id, day: World.today)] = RoutineLog(
      routine: last.id, day: World.today, isDone: true, amount: last.routine.measure.total ?? 1)
    #expect(was.sky(to: some, now: now).map(\.kind) == [.meteor])
  }
  @Test func timer() throws {
    var timer = FocusTimer()
    let settings = FocusSettings()
    func step(_ action: FocusTimer.Action, _ at: Moment) throws -> [SkyEvent.Kind] {
      let was = timer
      timer = try timer.applying(action, seen: timer.version, at: at, settings).timer
      return was.sky(to: timer, star: nil, now: at).map(\.kind)
    }
    #expect(try step(.start, now) == [.gather])
    #expect(try step(.pause, now + 1000) == [.gather])
    #expect(try step(.resume, now + 2000) == [.out])
    #expect(try step(.advance, now + 1_501_000) == [.shell])
    #expect(try step(.start, now + 1_502_000) == [.snow])
    #expect(try step(.end, now + 1_503_000) == [.embers])
    // One that ended long ago was not seen ending.
    #expect(try step(.start, now) == [.gather])
    #expect(try step(.advance, now + 9_000_000) == [])
  }
  @Test func picture() {
    let it = World.contents.sky(now)
    #expect(it.planets.count == 4 && it.planets[0].isHot && it.planets[0].orbit == 0.95 * 0.105)
    #expect(it.planets.allSatisfy { (0...1).contains($0.mass) })
    #expect(it == World.contents.sky(now + 1000))
    #expect(it.month.count == 31 && it.month.last?.isToday == true)
    #expect(it.devices.map(\.light) == [1.1, 1.1, 0.3])
    #expect(Star(0).angle == 0.45 && Star(9).colour == 1 && Star(9).angle == 2.75 + 0.3)
    #expect(Star(8).rgb == 0xFFD98F)
  }
  @Test func outside() throws {
    let it = World.contents.glance(now)
    #expect(it.done == 1 && it.total == 5 && it.tasks.count >= 4)
    #expect(it.without(it.tasks[0].id).done == 2)
    #expect(it.month.count == 31 && it.dates.first?.name == "Half marathon")
    #expect(try JSONDecoder().decode(Glance.self, from: JSONEncoder().encode(it)) == it)
    #expect(World.contents.glance(now, isLocked: true).tasks.allSatisfy { $0.name.isEmpty })
  }
}
