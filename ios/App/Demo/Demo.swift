#if STEPS
  import Core
  import Standards
  import SwiftUI
  import Wire

  /// Every screen and state on an invented planner, without a server. Demo/steps.json is the list.
  struct Demo: View {
    let step: String
    let show: (String?) -> Void
    @State private var desk: Desk?
    @State private var heavens: Heavens?

    var body: some View {
      Group {
        if let desk { Root(desk: desk) } else { Hue.void.ignoresSafeArea() }
      }
      .id(step)
      .overlay(alignment: .leading) { if !Standards.still { menu } }
      .transaction { if Standards.still { $0.animation = nil } }
      .task(id: step) {
        let made = await Self.make(step)
        made.begins(film: step == "opening")
        heavens = Heavens(desk: made)
        desk = made
      }
    }

    /// One dot in the margin: nothing of a page is under it.
    private var menu: some View {
      Menu {
        ForEach(Standards.steps) { one in Button(one.name) { show(one.id) } }
        Divider()
        Button("Leave the demo") {
          Standards.leaveDemo()
          show(nil)
        }
      } label: {
        Circle().fill(.gray.opacity(0.7)).frame(width: 9, height: 9).frame(width: 16, height: 44)
          .contentShape(.rect)
      }
      .accessibilityLabel("Show…")
    }

    // MARK: The steps

    private static func desk(
      _ place: Place, _ server: InventedServer = .init(), lock: Lock? = nil, hour: Int? = nil,
      account: Account? = Invented.account, hasSignal: Bool = true, waiting: Int = 0,
      kept: [KeptWords] = [], isWhole: Bool = true, arriving: Arriving? = nil,
      _ change: (inout Contents) -> Void = { _ in }
    ) -> Desk {
      let planner = Planner(
        showing: Invented.contents(change), now: Invented.now, account: account,
        facts: ServerFacts(version: "1.6.0", takesProof: true, pushKey: "FAKE"), device: "device-0",
        hasSignal: hasSignal, waiting: waiting, kept: kept,
        arriving: isWhole ? nil : arriving ?? Arriving(here: 0, of: 0, what: ""),
        transport: server)
      let desk = Desk(
        planner: planner, lock: lock ?? Lock(in: InventedVault(), rounds: 2),
        choices: Choices(in: nil), place: place,
        clock: (hour.map { Invented.at(Invented.today, $0) } ?? Invented.now).date)
      desk.island.kept = hasSignal ? nil : waiting
      return desk
    }
    private static func locked(_ face: InventedFace.Who = .none) async -> Lock {
      let lock = Lock(in: InventedVault(), rounds: 2, biometry: InventedFace(who: .known))
      _ = await lock.choose("123456")
      if face != .none { _ = await lock.useFace(true, why: "") }
      let again = Lock(in: lock.vaultForSteps, rounds: 2, biometry: InventedFace(who: face))
      again.close()
      return again
    }
    private static func over(_ place: Place, _ sheet: Sheet) -> Desk {
      let it = desk(place)
      it.sheet = sheet
      return it
    }
    private static func settings(_ page: Place.Setting, _ server: InventedServer = .init()) -> Desk
    {
      desk(.settings(page), server)
    }

    static func make(_ step: String) async -> Desk {
      let today = Invented.today
      switch step {
      case "opening":
        return desk(.universe)
      case "universe": return desk(.universe)
      case "universe-morning": return desk(.universe, hour: 9)
      case "universe-evening": return desk(.universe, hour: 20)
      case "universe-night": return desk(.universe, hour: 3)
      case "universe-neighbours", "universe-everything":
        let it = desk(.universe)
        it.sky.reach = step == "universe-everything" ? .everything : .neighbours
        return it
      case "universe-clear":
        return desk(.universe) { it in for id in it.todos.keys { it.todos[id]?.isDone = true } }
      case "universe-no-routines":
        return desk(.universe) {
          $0.routines = [:]
          $0.logs = [:]
        }
      case "universe-coming": return desk(.universe, isWhole: false) { $0 = Contents() }
      case "tasks": return desk(.tasks)
      case "tasks-clear":
        return desk(.tasks) { it in
          for id in it.todos.keys where it.todos[id]?.list == nil { it.todos[id]?.isDone = true }
        }
      case "tasks-long":
        return desk(.tasks) { it in
          it.todos["dentist"]?.name =
            "Call the insurance company about the water damage in the kitchen and ask what the plumber has to write"
          it.todos["landlord"]?.name =
            "Répondre à la propriétaire au sujet du chauffage et de la fenêtre"
        }
      case "tasks-writing":
        let it = desk(.tasks)
        var draft = Draft(due: today)
        draft.name = "Pick up the parcel"
        it.compose(draft)
        return it
      case "task": return over(.tasks, .task("week"))
      case "task-of-a-list": return over(.tasks, .task("groceries-Oat milk"))
      case "task-rescheduling": return over(.tasks, .reschedule("landlord"))
      case "task-list": return over(.tasks, .list("groceries"))
      case "task-list-new": return over(.tasks, .listForm(nil))
      case "task-list-edit": return over(.tasks, .listForm("groceries"))
      case "tasks-waiting": return desk(.tasks, hasSignal: false, waiting: 3)
      case "goals": return desk(.goals)
      case "goals-no-birthdate": return desk(.goals) { $0.preferences.birthdate = nil }
      case "goals-nothing":
        return desk(.goals) {
          $0.events = [:]
          $0.goalLists = [:]
          $0.goals = [:]
        }
      case "goals-today":
        return desk(.goals) {
          $0.events["run"]?.day = today
          $0.events["run"]?.time = nil
        }
      case "goal-list": return over(.goals, .goals("health"))
      case "goal-list-past": return over(.goals, .goals("world"))
      case "goal-list-new": return over(.goals, .goalListForm(nil))
      case "goal-new": return over(.goals, .goal(list: "health", id: nil))
      case "goal-edit": return over(.goals, .goal(list: "health", id: "health-Run 500 km"))
      case "goal-amount": return over(.goals, .goalAmount("health-Run 500 km"))
      case "event-new": return over(.goals, .event(nil))
      case "event-edit": return over(.goals, .event("run"))
      case "routines": return desk(.routines)
      case "routines-none":
        return desk(.routines) {
          $0.routines = [:]
          $0.logs = [:]
        }
      case "routines-whole":
        return desk(.routines) { it in
          for (id, amount) in [("meditate", 0.0), ("water", 8), ("read", 20)] {
            let log = RoutineLog(routine: id, day: today, isDone: true, amount: amount)
            it.logs[log.key] = log
          }
        }
      case "routines-day": return over(.routines, .day(today - 1))
      case "routines-to-come": return over(.routines, .day(today + 2))
      case "routine-new": return over(.routines, .routine(nil))
      case "routine-edit": return over(.routines, .routine("water"))
      case "routine-amount": return over(.routines, .amount(routine: "water", day: today))
      case "focus": return desk(.focus)
      case "focus-running":
        return desk(.focus) { $0.timer = Invented.timer(.running, left: 15.53, of: 25) }
      case "focus-alone":
        let it = desk(.focus) { $0.timer = Invented.timer(.running, left: 15.53, of: 25) }
        it.isAlone = true
        return it
      case "focus-paused":
        return desk(.focus) { $0.timer = Invented.timer(.paused, left: 11.2, of: 25) }
      case "focus-waiting":
        return desk(.focus) { $0.timer = Invented.timer(.awaiting, .shortBreak, left: 5, of: 5) }
      case "focus-break":
        return desk(.focus) {
          $0.timer = Invented.timer(.running, .shortBreak, left: 3.4, of: 5)
        }
      case "focus-long-break":
        return desk(.focus) {
          $0.timer = Invented.timer(.running, .longBreak, left: 12.1, of: 15, round: 4)
        }
      case "focus-long":
        return desk(.focus) { $0.timer = Invented.timer(.running, left: 65, of: 90) }
      case "focus-no-sites":
        return desk(.focus) {
          $0.sites = [:]
          $0.sessions = [:]
        }
      case "focus-sites": return over(.focus, .sites(.focus))
      case "focus-sites-nuclear": return over(.focus, .sites(.nuclear))
      case "focus-timer-settings": return over(.focus, .timerSettings)
      case "settings": return settings(.list)
      case "settings-sky": return settings(.sky)
      case "settings-general": return settings(.general)
      case "settings-notifications":
        let it = settings(.notifications)
        it.ringer.stand = .on
        return it
      case "settings-notifications-denied":
        let it = settings(.notifications)
        it.ringer.stand = .denied
        return it
      case "settings-sound": return settings(.feel)
      case "settings-lock-off": return settings(.lock)
      case "settings-lock":
        let lock = await locked(.known)
        lock.opened()
        return desk(.settings(.lock), lock: lock)
      case "settings-lock-new": return settings(.newPasscode)
      case "settings-lock-face":
        let lock = await locked()
        lock.opened()
        return desk(.settings(.faceOffer), lock: lock)
      case "settings-passcode": return settings(.passcode)
      case "settings-devices": return settings(.devices)
      case "settings-devices-away":
        return desk(.settings(.devices), .init(way: .noSignal), hasSignal: false)
      case "settings-tokens": return settings(.tokens)
      case "settings-extension": return settings(.extension)
      case "settings-connection": return settings(.connection)
      case "settings-connection-older": return settings(.connection, .init(way: .behind))
      case "settings-connection-away":
        return desk(.settings(.connection), .init(way: .noSignal), hasSignal: false, waiting: 2)
      case "settings-kept": return desk(.settings(.kept), kept: Invented.kept)
      case "settings-kept-nothing": return settings(.kept)
      case "settings-data": return settings(.data)
      case "settings-quotes": return settings(.quotes)
      case "settings-about": return settings(.about)
      case "question":
        let it = settings(.devices)
        it.askToLeave()
        return it
      case "passcode":
        let it = settings(.tokens)
        Task {
          await it.withPasscode("Your planner’s passcode, to stop a token.") { _ in
            throw Trouble.refused(.init(status: 403, code: "wrong_passcode", message: ""))
          }
        }
        return it
      case "connect", "connect-nothing", "connect-token", "connect-new", "connect-right":
        let it = desk(.universe, account: nil) { $0 = Contents() }
        connects(it.connect, step)
        return it
      case "arriving":
        let it = desk(
          .universe, isWhole: false,
          arriving: Arriving(here: 1284, of: 2310, what: "Focus sessions"))
        it.before = .arriving
        return it
      case "lock": return desk(.universe, lock: await locked())
      case "lock-looks": return desk(.universe, lock: await locked(.looks))
      case "lock-not-recognised": return desk(.universe, lock: await locked(.stranger))
      case "lock-opens": return desk(.universe, lock: await locked(.known))
      case "gone": return desk(.gone)
      case "done":
        let it = desk(.tasks)
        it.undo("Done.") {}
        return it
      default:
        if step.hasPrefix("says-") { return says(step) }
        return desk(.universe)
      }
    }
    private static func says(_ step: String) -> Desk {
      let lost = step == "says-no-signal"
      let it = desk(.tasks, hasSignal: !lost, waiting: lost ? 2 : 0)
      switch step {
      case "says-no-signal": it.tell(.noSignal)
      case "says-not-answering": it.tell(.notAnswering)
      case "says-back": it.tell(.back(sent: 3))
      case "says-stopped": it.tell(.signedOut)
      case "says-refused": it.tell(.refused(Invented.kept[0]))
      case "says-elsewhere": it.tell(.changedElsewhere(["week"]))
      case "says-twice": it.tell(.twice(Invented.kept[2]))
      case "says-stays": it.tell(.stays(name: "Water the plants"))
      case "says-timer": it.tell(.timerUsedElsewhere)
      case "says-phase": it.tell(.phaseOver(.focus, next: .shortBreak, minutes: 5))
      case "says-break": it.tell(.phaseOver(.shortBreak, next: .focus, minutes: 25))
      case "says-device":
        if let laptop = Invented.contents().devices["device-1"] { it.tell(.joined(laptop)) }
      default:
        it.island.say(
          "version", "A new version is ready.", "Version 1.1", "Install", Hue.lilac
        ) { true }
      }
      return it
    }
    private static func connects(_ it: ConnectModel, _ step: String) {
      if step != "connect" { it.addressText = "planner.example.com" }
      switch step {
      case "connect-nothing":
        it.pretend(.wrong, "Nothing answers there. Look at the address again.")
      case "connect-new":
        it.pretend(
          .wrong, "This planner is new. Set it up in your browser, then come back with its token.")
      case "connect-token":
        it.tokenText = "3f9cFAKE"
        it.pretend(.right, token: .wrong, "That is not a token. It begins with sp_.")
      case "connect-right": it.pretend(.right)
      default: break
      }
    }
  }
#endif
