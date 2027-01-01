import Core
import Foundation
import Observation
import Standards
import SwiftUI
import Wire

/// What holds the app together: where one is, how one goes on, what is asked and what is said. Every page has it from
/// `@Environment(Desk.self)`.
@MainActor @Observable final class Desk {
  let planner: Planner
  let sky = Sky()
  /// Whatever asks the server goes through it: once, and it shows that it waits.
  let presses = Presses()
  /// What one did, above the tab bar.
  let toast = Messages()
  /// What arrives, out of the Dynamic Island.
  let island = Island()
  let bar = Bar()
  let lock: Lock
  let choices: Choices
  let ringer: Ringer
  let connect: ConnectModel

  private(set) var place: Place
  /// Where one came from, the last one last.
  private(set) var trail: [Place] = []
  /// To which side the last journey went.
  private(set) var toward = HorizontalEdge.trailing
  /// What lies over the page.
  var sheet: Sheet? { didSet { if (sheet == nil) != (oldValue == nil) { sheetChanged() } } }
  /// What is being written down, above the keyboard. Nil: the bar is away.
  var composing: Draft?
  /// On Goals the plus asks what is to be made.
  var asksWhat = false
  /// What stands before the whole app.
  var before: Before?
  enum Before: Equatable {
    /// The address and the token are asked for.
    case connect
    /// The whole planner comes in for the first time.
    case arriving
  }
  /// The opening runs.
  var opens = false
  /// A cold start: with the film, or at once.
  func begins(film: Bool) {
    opens = film
    if !film { sky.endFilm() }
  }
  /// The page has stepped aside: for the timer that is left alone, or for the day in the open.
  var isAlone = false
  private(set) var question: Question?
  private(set) var proof: Proof?
  /// How high the keyboard stands, 0 when it is away.
  private(set) var keyboard: CGFloat = 0
  /// A new token stands on the page: no picture for the app switcher is taken of it.
  var showsSecret = false
  /// The app is not in front, and has a lock: the sky alone shows.
  var isCovered = false
  /// The island's place on the screen while it speaks: the window over everything takes touches there alone.
  @ObservationIgnored var islandAt = CGRect.zero
  /// Where the finger was as it did something: the spark into the sky begins there. Used once.
  @ObservationIgnored var touched: CGPoint?
  /// What has just come under the finger takes no second press of the same thumb.
  @ObservationIgnored private var came = JustCame(at: .now - .seconds(1))
  /// A moment at which the clock stands, for a picture. Nil: it runs.
  @ObservationIgnored var clock: Date?

  init(
    planner: Planner, lock: Lock, choices: Choices? = nil, place: Place = .universe,
    clock: Date? = nil
  ) {
    self.planner = planner
    self.lock = lock
    let choices = choices ?? Choices()
    self.choices = choices
    self.clock = clock
    ringer = Ringer(choices)
    connect = ConnectModel(planner)
    self.place = place
    if planner.account == nil { before = .connect }
    sky.go(spot, now: true)
  }

  // MARK: Going on

  /// Goes there at once: the sky flies, the page follows it in the same direction.
  func go(_ to: Place) {
    guard to != place else { return bar.toTop() }
    guard came.takes() else { return }
    came = JustCame()
    Haptics.shared.play(.tick)
    Sounds.shared.play(.travel)
    toward = order(to) >= order(place) ? .trailing : .leading
    if case .settings = to { trail.append(place) } else { trail = [] }
    move(to)
  }
  /// Back to where one came from.
  func back() {
    guard came.takes() else { return }
    came = JustCame()
    Haptics.shared.play(.tick)
    Sounds.shared.play(.travel)
    toward = .leading
    var to = trail.popLast() ?? .universe
    if case .settings(.newPasscode) = to { to = .settings(.lock) }
    if case .settings(.faceOffer) = to { to = .settings(.lock) }
    move(to)
  }
  /// From outside: a widget, a link, Siri, a notification.
  func open(_ to: Place) {
    guard before != .connect else { return }
    begins(film: false)
    question = nil
    sheet = nil
    composing = nil
    trail = []
    if to != place { move(to) }
  }
  /// Where a link leads that came while the app was locked.
  @ObservationIgnored private var later: URL?
  func openLink(_ link: URL) {
    guard !lock.isLocked else {
      later = link
      return
    }
    let host = link.scheme == "stellar" ? link.host() : nil
    if host == "new-task" {
      open(place.tab == nil ? .universe : place)
      compose()
    } else if let to = Way.place(link) {
      open(to)
    } else {
      open(.gone)
    }
  }
  private func move(_ to: Place) {
    isAlone = false
    bar.open()
    withAnimation(Moves.by(.spring(response: 0.42, dampingFraction: 0.84))) { place = to }
    sky.go(spot)
  }
  private func order(_ place: Place) -> Int {
    place.tab.flatMap { Tab.allCases.firstIndex(of: $0) } ?? 9
  }
  /// The sky's place for where one is.
  var spot: Sky.Spot {
    if lock.isLocked { return .lock }
    if before == .connect { return .connect }
    return switch place {
    case .universe: .universe
    case .tasks: .tasks
    case .goals: .goals
    case .routines: .routines
    case .focus: .focus
    case .settings: .settings
    case .gone: .broken
    }
  }

  // MARK: Writing and making

  /// The plus beside the bar: a task, or what belongs to the page.
  func plus() {
    switch place {
    case .goals: asksWhat = true
    case .routines: sheet = .routine(nil)
    default: compose()
    }
  }
  func compose(_ draft: Draft = .init()) {
    Sounds.shared.play(.open)
    composing = draft
  }
  /// The bar is away while one writes, and where there is nowhere to go.
  var barIsDown: Bool {
    keyboard > 0 || composing != nil || before != nil || place.tab == nil || isAlone
      || !sky.showsPage
  }

  // MARK: What is said and asked

  func say(_ text: String, _ about: String? = nil) {
    toast.say(.says(text, about: about, key: "did"))
  }
  /// What can be undone: 6 seconds, and none of them runs while a sheet lies over it.
  func undo(_ text: String, _ run: @escaping @MainActor @Sendable () async -> Void) {
    toast.say(.undo(text, key: "did", run: run))
  }
  /// What the planner did, and the way back.
  func say(_ done: Done?) {
    guard let done, !done.words.isEmpty else { return }
    guard let back = done.undo else { return say(done.words) }
    undo(done.words) { back() }
  }
  private func sheetChanged() {
    if sheet == nil {
      Sounds.shared.play(.close)
      toast.letGo()
    } else {
      Sounds.shared.play(.open)
      toast.hold()
    }
  }

  /// Before what cannot be undone. `no` is "Not now" where nothing is lost.
  func ask(
    _ title: String, _ line: String, verb: String, no: String = "Stay",
    run: @escaping @MainActor () async -> Void
  ) {
    guard question == nil else { return }
    Haptics.shared.play(.warning)
    Sounds.shared.play(.open)
    question = Question(title: title, line: line, verb: verb, no: no, run: run)
  }
  /// Takes this question away, and none that its own work has asked since.
  func stay(_ id: Question.ID? = nil) { if id == nil || question?.id == id { question = nil } }

  /// What the server keeps from a token alone: asks for the planner's passcode and runs `work` with it. Wrong tries and
  /// waits are the page's. True when it is done. `failed`: what to say when nobody knows whether it was done.
  @discardableResult
  func withPasscode(
    _ why: String, failed: String = "Your server isn’t answering.",
    _ work: @escaping @MainActor (_ passcode: String) async throws -> Void
  ) async -> Bool {
    guard proof == nil else { return false }
    guard planner.facts.takesProof else {
      say("Your planner has to be updated for this.")
      return false
    }
    return await withCheckedContinuation { goesOn in
      Sounds.shared.play(.open)
      proof = Proof(why: why, failed: failed, work: work) { [self] done in
        guard proof != nil else { return }
        proof = nil
        goesOn.resume(returning: done)
      }
    }
  }

  // MARK: Connected, and not any more

  /// Address and token are right: the lights come on, and the planner comes in.
  func connected() {
    sky.play(.lights)
    Task {
      if !Moves.isStill { try? await Task.sleep(for: .milliseconds(1900)) }
      connect.forget()
      place = .universe
      trail = []
      withAnimation(Moves.by(.settle)) { before = planner.isWhole ? nil : .arriving }
      sky.go(spot)
      try? await Task.sleep(for: .milliseconds(1100))
      await ringer.asksOnce()
    }
  }
  /// Everything is there, or whoever waits wants to see what is.
  func arrived() {
    guard before == .arriving else { return }
    withAnimation(Moves.by(.settle)) { before = nil }
    sky.go(spot)
  }
  /// *Sign out here*.
  func askToLeave() {
    let waiting = planner.waiting
    let lost =
      waiting == 0
      ? ""
      : waiting == 1
        ? " 1 change has not been sent yet, and would be lost."
        : " \(waiting) changes have not been sent yet, and would be lost."
    ask(
      "Sign out here?",
      "Your planner is taken off this iPhone. It stays in your Supabase." + lost, verb: "Sign out"
    ) { [self] in
      ringer.forgets()
      do { try await planner.signOutHere() } catch {
        return say("This iPhone could not be emptied.", "Try it once more.")
      }
      left()
    }
  }
  func left() {
    lock.switchOff()
    connect.forget()
    sheet = nil
    composing = nil
    trail = []
    withAnimation(Moves.by(.settle)) {
      place = .universe
      before = .connect
    }
    sky.go(spot)
  }

  // MARK: The lock

  /// Whoever it is has shown it: one flies through the glass.
  func unlocks() {
    sky.play(.recognised)
    Task {
      if !Moves.isStill { try? await Task.sleep(for: .milliseconds(520)) }
      withAnimation(Moves.by(.settle)) { lock.opened() }
      sky.nears = 0
      sky.go(spot)
      if let later {
        self.later = nil
        openLink(later)
      }
    }
  }
  /// The pages and what lies over them are not to be seen.
  var isHidden: Bool { lock.isLocked || isCovered }

  // MARK: The keyboard

  func keyboard(stands height: CGFloat) { if height != keyboard { keyboard = height } }

  // MARK: What arrives

  func tell(_ news: News) {
    switch news {
    case .noSignal:
      lost()
      island.say(
        "signal", "No signal.", "Keep going. It is sent later.", nil, Hue.peach, lost: true)
    case .notAnswering:
      lost()
      island.say(
        "signal", "Your server isn’t answering.", "Nothing is lost. It keeps trying.", "Try now",
        Hue.peach, lost: true
      ) { [self] in await planner.tryNow() }
    case .back(let sent):
      Haptics.shared.play(.success)
      Sounds.shared.play(.back)
      island.say("signal", "Back online.", sent > 0 ? "\(sent) sent." : nil, nil, Hue.mint)
    case .signedOut:
      lost()
      island.say(
        "stopped", "This token was stopped.", "What you do is kept here.", "New token", Hue.danger,
        lost: true
      ) { [self] in
        sheet = nil
        composing = nil
        withAnimation(Moves.by(.settle)) { before = .connect }
        sky.go(spot)
        return true
      }
    case .refused(let kept):
      lost()
      island.say(
        "refused", "\(kept.what) was not taken.", "It is kept here.", "Look", Hue.danger, lost: true
      ) { [self] in looksAtKept() }
    case .changedElsewhere:
      island.say("more", "Changed on another device.", nil, "Show", Hue.mint, goes: true) {
        [self] in
        bar.toTop()
        return true
      }
    case .twice:
      island.say("both", "Changed on two devices.", "Both are kept.", "Look", Hue.lilac) {
        [self] in looksAtKept()
      }
    case .stays(let name):
      island.say(
        "stays", "“\(name)” stays.",
        "It was changed on another device after you deleted it here.", nil, Hue.azure)
    case .timerUsedElsewhere:
      island.say(
        "timer", "Your timer was used elsewhere meanwhile.", "That one counts.", nil, Hue.gold)
    case .phaseOver(let phase, let next, let minutes):
      if phase == .focus {
        island.say(
          "phase", "Focus complete", "Time for a \(minutes)-minute break.", "Start", Hue.gold
        ) { [self] in begins() }
      } else {
        island.say(
          "phase", "Break over", "Ready for the next focus round.", "Start",
          next == .focus ? Hue.lilac : Hue.azure
        ) { [self] in begins() }
      }
    case .joined(let device):
      island.say("device", "\(device.name) is here", nil, nil, Hue.mint)
    case .notKept:
      lost()
      say("It could not be kept.", "This iPhone has no room left.")
    }
  }
  private func begins() -> Bool {
    planner.timer(.start)
    return true
  }
  private func looksAtKept() -> Bool {
    sheet = nil
    if place != .settings(.kept) { go(.settings(.kept)) }
    return true
  }
  private func lost() {
    Haptics.shared.play(.warning)
    Sounds.shared.play(.lost)
  }
}

/// What is asked before something that cannot be undone.
@MainActor struct Question: Identifiable {
  let id = UUID()
  let title: String
  let line: String
  let verb: String
  let no: String
  let run: @MainActor () async -> Void
}

/// The planner's passcode, asked for one deed.
@MainActor struct Proof: Identifiable {
  let id = UUID()
  let why: String
  let failed: String
  let work: @MainActor (String) async throws -> Void
  let done: @MainActor (Bool) -> Void
}

/// The bar at the foot: open, or drawn together when one scrolls down.
@MainActor @Observable final class Bar {
  private(set) var isSmall = false
  /// Goes up when the page one is on was pressed again: it scrolls to its top.
  private(set) var tops = 0
  @ObservationIgnored private var at: CGFloat = 0
  /// Where the finger last turned round.
  @ObservationIgnored private var turned: CGFloat = 0
  @ObservationIgnored private var goesDown = false

  func scrolled(to y: CGFloat) {
    guard y != at else { return }
    if (y > at) != goesDown {
      goesDown.toggle()
      turned = at
    }
    at = y
    if !isSmall, goesDown, y > 60, y - turned > 40 { isSmall = true }
    if isSmall, !goesDown && turned - y > 3 || y <= 4 { isSmall = false }
  }
  func open() {
    at = 0
    turned = 0
    if isSmall { isSmall = false }
  }
  func toTop() {
    tops += 1
    open()
  }
}
