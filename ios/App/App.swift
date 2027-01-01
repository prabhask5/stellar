import Core
import Network
import Observation
import Standards
import SwiftUI
import UserNotifications

@main
struct Main: App {
  @UIApplicationDelegateAdaptor private var delegate: Delegate
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup { Start() }
      .backgroundTask(.appRefresh(Delegate.refresh)) { await Stellar.refreshes() }
      .onChange(of: phase) { if phase == .background { Delegate.askForRefresh() } }
  }
}

/// The app itself, or in a test and a preview the step it was opened with.
private struct Start: View {
  #if STEPS
    @State private var step = Standards.demo
  #endif
  var body: some View {
    #if STEPS
      if let step { Demo(step: step) { self.step = $0 } } else { Live(app: .shared) }
    #else
      Live(app: .shared)
    #endif
  }
}

/// What lives as long as the process, so that an intent that runs with no window has the same planner.
@MainActor final class Stellar {
  static let shared = Stellar()
  let desk: Desk
  let heavens: Heavens
  let outside: Outsider
  /// The app came by a link, a widget or a control: no film.
  private(set) var cameByLink = false
  private let signal = NWPathMonitor()

  private init() {
    let folder = URL.applicationSupportDirectory.appending(path: "Stellar")
    let planner = Planner(in: folder, vault: Standards.shared)
    let desk = Desk(planner: planner, lock: Lock(in: Standards.shared, memory: .standard))
    self.desk = desk
    heavens = Heavens(desk: desk)
    outside = Outsider(desk: desk)
    desk.ringer.begins(with: planner)
    planner.start(name: UIDevice.current.name)
    signal.pathUpdateHandler = { path in
      let has = path.status != .unsatisfied
      Task { @MainActor in planner.signal(has) }
    }
    signal.start(queue: DispatchQueue(label: "stellar.signal"))
    Task { for await news in planner.news { desk.tell(news) } }
    Task {
      for await _ in Observations({ (planner.contents, desk.lock.isOn, planner.isRead) }) {
        self.outside.changed()
      }
    }
  }

  /// iOS gives a moment now and then: what waits is sent, what is new is brought, and the widgets hear of it.
  static func refreshes() async {
    Delegate.askForRefresh()
    let app = Stellar.shared
    guard app.desk.planner.account != nil else { return }
    await app.desk.planner.refresh()
    app.outside.write()
  }

  func open(_ link: URL) {
    cameByLink = true
    desk.openLink(link)
  }
}

private struct Live: View {
  let app: Stellar
  @Environment(\.scenePhase) private var phase

  var body: some View {
    let desk = app.desk
    let planner = desk.planner
    Root(desk: desk)
      .onOpenURL { app.open($0) }
      .onAppear {
        desk.begins(
          film: !desk.lock.isLocked && desk.before == nil && !app.cameByLink && !Moves.isStill)
      }
      .onReceive(NotificationCenter.default.publisher(for: Doorway.opened)) { _ in takeLeft() }
      .onChange(of: phase, initial: true) { came(phase) }
      .onChange(of: planner.isReached, initial: true) { kept() }
      .onChange(of: planner.waiting) { kept() }
      .onChange(of: Updates.shared.newer, initial: true) { newer() }
      .onChange(of: Updates.shared.runsOut, initial: true) { runsOut() }
  }

  /// A small sign in the island for as long as there is no way to the server.
  private func kept() {
    let planner = app.desk.planner
    app.desk.island.kept =
      planner.isReached || planner.account == nil ? nil : planner.waiting
  }
  private func newer() {
    guard let newer = Updates.shared.newer else { return }
    app.desk.island.say(
      "version", "A new version is ready.", "Version \(newer.version)", "Install", Hue.lilac
    ) {
      Updates.shared.install()
      Updates.shared.shown()
      return true
    }
  }
  private func runsOut() {
    guard let end = Updates.shared.runsOut else { return }
    app.desk.island.say(
      "version", "This version runs out.",
      "On \(end.formatted(date: .long, time: .omitted)). Install a new one.", "Install", Hue.lilac
    ) {
      Updates.shared.install()
      return true
    }
  }

  private func came(_ phase: ScenePhase) {
    let desk = app.desk
    switch phase {
    case .active:
      desk.lock.comesBack()
      desk.sky.go(desk.spot)
      desk.planner.sight(true)
      takeLeft()
      Task {
        await Updates.shared.check()
        await desk.ringer.renews()
      }
    case .inactive: break
    case .background:
      desk.lock.goesAway()
      desk.planner.sight(false)
      // (what was done as the app closed has a moment to be sent)
      let held = Held()
      held.task = UIApplication.shared.beginBackgroundTask { held.end() }
      Task {
        await desk.planner.settled()
        app.outside.write()
        for _ in 0..<25 where desk.planner.waiting > 0 { try? await Task.sleep(for: .seconds(1)) }
        held.end()
      }
    @unknown default: break
    }
  }
  private func takeLeft() { if let to = Doorway.take() { app.open(to) } }
}

/// A moment that iOS gives after the app has gone. It is given back once.
@MainActor private final class Held {
  var task = UIBackgroundTaskIdentifier.invalid
  func end() {
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}
