import ActivityKit
import Core
import CryptoKit
import Foundation
import Observation
import Standards
import SwiftUI
import UIKit
import UserNotifications
import Wire

/// Notifications while Stellar is closed. The app gets an address for its push token from the dashboard it was installed
/// from, and gives that address with keys of its own to the server. What comes is sealed; the notification service
/// opens it. Nothing here knows a key of Apple's.
@MainActor @Observable
final class Ringer {
  enum Stand: Equatable {
    /// Nobody was asked yet, or it is switched off here.
    case off
    case on
    /// In iOS Settings.
    case denied
  }
  var stand = Stand.off
  /// At work with the switch.
  private(set) var isAtWork = false
  private(set) var isTesting = false

  @ObservationIgnored private let choices: Choices
  @ObservationIgnored private var planner: Planner?
  @ObservationIgnored private var waiting: CheckedContinuation<Data?, Never>?
  @ObservationIgnored private var token: Data?
  @ObservationIgnored private var following: [String: Task<Void, Never>] = [:]

  init(_ choices: Choices) { self.choices = choices }

  /// Why it does not ring, as a sentence.
  struct Silent: Error { let why: String }

  func begins(with planner: Planner) { self.planner = planner }

  /// What iOS says of it now.
  func looks() async {
    #if STEPS
      if Standards.demo != nil { return }
    #endif
    switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
    case .denied: stand = .denied
    case .authorized, .provisional, .ephemeral: stand = choices.rings ? .on : .off
    default: stand = .off
    }
  }
  /// At each launch everything once more: tokens and addresses change.
  func renews() async {
    await looks()
    guard choices.rings else { return await takesBack() }
    guard stand == .on else { return }
    try? await registers()
  }

  /// iOS asks, the address is made, and the planner gets it. Says why it does not ring.
  func letItRing() async throws(Silent) {
    guard !isAtWork else { return }
    isAtWork = true
    defer { isAtWork = false }
    let center = UNUserNotificationCenter.current()
    let may = (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
    guard may else {
      stand = .denied
      throw Silent(why: "Switched off for Stellar in iOS Settings.")
    }
    choices.rings = true
    stand = .on
    try await registers()
  }
  /// Once, as the planner has come in for the first time.
  func asksOnce() async {
    guard !choices.wasAsked, !Standards.still else { return }
    #if STEPS
      if Standards.demo != nil { return }
    #endif
    choices.wasAsked = true
    try? await letItRing()
  }
  func off() async {
    choices.rings = false
    // (from now on iOS lets none through, also where the planner can't be reached just now)
    UIApplication.shared.unregisterForRemoteNotifications()
    token = nil
    await looks()
    await takesBack()
  }
  /// The addresses are given back. What could not be told is told at the next launch.
  private func takesBack() async {
    guard var kept = Kept.all, let planner else { return }
    for (name, one) in kept.endpoints {
      let isTold = (try? await planner.ask("DELETE", "push/app", ["endpoint": .text(one)])) != nil
      await Relay.forgets(one)
      if isTold { kept.endpoints[name] = nil }
    }
    if kept.endpoints.isEmpty { Kept.forgets() } else { kept.keeps() }
  }
  /// The server is none of ours any more.
  func forgets() {
    let old = Kept.all.map { Array($0.endpoints.values) } ?? []
    Kept.forgets()
    stand = .off
    for task in following.values { task.cancel() }
    following = [:]
    Task { for one in old { await Relay.forgets(one) } }
  }

  /// *Send a test*: what came of it, as a sentence.
  func test() async -> String {
    guard let planner, !isTesting else { return "" }
    isTesting = true
    defer { isTesting = false }
    let said: JSON
    do throws(Trouble) {
      said = try await planner.ask("POST", "push/app/test", nil)
    } catch { return Self.words(error) }
    if let why = said["error"]?.text { return why }
    if (said["removed"]?.int ?? 0) > 0 {
      Kept.forgets()
      try? await registers()
      return "No device is registered. Turn notifications off and on again."
    }
    let sent = said["sent"]?.int ?? 0
    return sent == 0
      ? "No device is registered. Turn notifications off and on again."
      : "Test sent to \(sent) \(sent == 1 ? "device" : "devices")."
  }

  private func registers() async throws(Silent) {
    guard let planner else { return }
    // (an older planner sends none: the iPhone itself says when a phase it knows of is over)
    guard let sender = planner.facts.pushKey else { return ringsByItself(of: planner.contents) }
    guard Relay.isThere else {
      throw Silent(why: "This build of the app has no way for notifications.")
    }
    guard let token = await asksIOS() else {
      throw Silent(why: "iOS gave no address for this iPhone. Try again with a signal.")
    }
    var kept =
      Kept.all
      ?? Kept(
        key: P256.KeyAgreement.PrivateKey().rawRepresentation,
        auth: Data((0..<16).map { _ in UInt8.random(in: 0...255) }))
    if kept.sender != sender { (kept.sender, kept.endpoints) = (sender, [:]) }
    let at = try await Relay.address(
      for: token, kind: "device", sender: sender, old: kept.endpoints["device"])
    kept.endpoints["device"] = at
    guard kept.keeps(), let mine = try? P256.KeyAgreement.PrivateKey(rawRepresentation: kept.key)
    else { throw Silent(why: "The iPhone could not write it down.") }
    let keys: JSON = [
      "p256dh": .text(mine.publicKey.x963Representation.url64), "auth": .text(kept.auth.url64),
    ]
    do throws(Trouble) {
      _ = try await planner.ask(
        "POST", "push/app",
        ["kind": "device", "endpoint": .text(at), "keys": keys])
    } catch {
      throw Silent(why: Self.words(error))
    }
    follows(sender)
  }

  /// The token of this iPhone, as iOS gives it.
  private func asksIOS() async -> Data? {
    if let token { return token }
    waiting?.resume(returning: nil)
    return await withCheckedContinuation { then in
      waiting = then
      UIApplication.shared.registerForRemoteNotifications()
      Task {
        try? await Task.sleep(for: .seconds(15))
        gets(nil)
      }
    }
  }
  func gets(_ new: Data?) {
    if let new { token = new }
    waiting?.resume(returning: new ?? token)
    waiting = nil
  }

  /// Of a planner that sends no notifications, the end of the phase that runs is said by this iPhone. It knows of it
  /// as long as the app was open since it began.
  func ringsByItself(of contents: Contents) {
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: ["phase"])
    guard stand == .on, planner?.facts.pushKey == nil, contents.timer.status == .running,
      let ends = contents.timer.endsAt?.date.timeIntervalSinceNow, ends > 1
    else { return }
    let isFocus = contents.timer.phase == .focus
    let next = contents.focus.next(after: contents.timer.phase, round: contents.timer.round)
    let said = UNMutableNotificationContent()
    said.title = isFocus ? "Focus complete" : "Break over"
    said.body =
      isFocus
      ? "Time for a \(contents.focus.length(next.phase) / 60_000)-minute break."
      : "Ready for the next focus round."
    said.sound = .default
    said.categoryIdentifier = "focus-phase"
    said.threadIdentifier = "focus-phase"
    said.interruptionLevel = .timeSensitive
    Task {
      try? await center.add(
        UNNotificationRequest(
          identifier: "phase", content: said,
          trigger: UNTimeIntervalNotificationTrigger(timeInterval: ends, repeats: false)))
    }
  }

  // MARK: Live Activities

  /// The server starts them, and keeps those that run current.
  private func follows(_ sender: String) {
    guard following["start"] == nil, choices.showsTimer else { return }
    following["start"] = Task { [weak self] in
      for await token in Activity<FocusActivityAttributes>.pushToStartTokenUpdates {
        await self?.gives(token, kind: "activity_start", sender: sender, about: nil)
      }
    }
    following["activities"] = Task { [weak self] in
      for activity in Activity<FocusActivityAttributes>.activities {
        self?.follows(activity, sender)
      }
      for await activity in Activity<FocusActivityAttributes>.activityUpdates {
        self?.follows(activity, sender)
      }
    }
  }
  private func follows(_ one: Activity<FocusActivityAttributes>, _ sender: String) {
    guard following[one.id] == nil else { return }
    following[one.id] = Task { [weak self] in
      for await token in one.pushTokenUpdates {
        await self?.gives(token, kind: "activity", sender: sender, about: "focus")
      }
    }
  }
  private func gives(_ token: Data, kind: String, sender: String, about: String?) async {
    guard let planner, let kept = Kept.all else { return }
    guard
      let at = try? await Relay.address(
        for: token, kind: kind, sender: sender, old: about == nil ? kept.endpoints[kind] : nil)
    else { return }
    if about == nil, var now = Kept.all {
      now.endpoints[kind] = at
      now.keeps()
    }
    var body: [String: JSON] = ["kind": .text(kind), "endpoint": .text(at)]
    if let about { body["about"] = .text(about) }
    _ = try? await planner.ask("POST", "push/app", .object(body))
  }
  /// *The timer on the Lock Screen* was switched.
  func timerChanged() {
    guard !choices.showsTimer else {
      Task { if stand == .on { try? await registers() } }
      return
    }
    for task in following.values { task.cancel() }
    following = [:]
    Task {
      for one in Activity<FocusActivityAttributes>.activities {
        await one.end(nil, dismissalPolicy: .immediate)
      }
      guard let at = Kept.all?.endpoints["activity_start"] else { return }
      _ = try? await planner?.ask("DELETE", "push/app", ["endpoint": .text(at)])
    }
  }

  static func words(_ why: Trouble) -> String {
    switch why {
    case .noSignal: "No signal."
    case .refused(let no) where no.status == 404: "This planner can’t send notifications yet."
    case .refused(let no), .wait(_, let no):
      no.message.isEmpty ? "Your planner said no." : no.message
    default: "Your server isn’t answering."
    }
  }
}

/// The dashboard that hands notifications on to Apple.
private enum Relay {
  private static func said(_ key: String) -> String? {
    guard let text = Bundle.main.object(forInfoDictionaryKey: key) as? String, !text.isEmpty else {
      return nil
    }
    return text
  }
  static var isThere: Bool { said("StandardsUpdates") != nil && said("StandardsKey") != nil }

  static func address(for token: Data, kind: String, sender: String, old: String?)
    async throws(Ringer.Silent) -> String
  {
    let body: [String: JSON] = [
      "phone": .text(UIDevice.current.identifierForVendor?.uuidString ?? ""),
      "model": .text(model), "build": .int(Int64(Standards.build)),
      "version": .text(Standards.version), "kind": .text(kind),
      "token": .text(token.map { String(format: "%02x", $0) }.joined()),
      "topic": .text(Bundle.main.bundleIdentifier ?? ""), "sender": .text(sender),
      "endpoint": old.map(JSON.text) ?? .null,
    ]
    guard let (status, answer) = await ask("POST", .object(body)) else {
      throw .init(why: "Your dashboard didn’t answer. Try again.")
    }
    if status == 200, let at = answer["endpoint"]?.text { return at }
    switch (status, answer["why"]?.text) {
    case (409, "unknown"):
      throw .init(
        why:
          "Your dashboard doesn’t know this iPhone yet. Open the app's page there once in Safari.")
    case (409, _):
      throw .init(why: "Your dashboard has no key from Apple yet, so nothing can ring.")
    case (404, _): throw .init(why: "Your dashboard is older. Update it, and try again.")
    case (403, _): throw .init(why: "This app is not shared with this iPhone any more.")
    default: throw .init(why: "Your dashboard didn’t answer. Try again.")
    }
  }
  static func forgets(_ endpoint: String) async {
    _ = await ask("DELETE", ["endpoint": .text(endpoint)])
  }

  private static func ask(_ method: String, _ body: JSON) async -> (Int, JSON)? {
    guard let at = said("StandardsUpdates").flatMap(URL.init(string:)),
      let key = said("StandardsKey")
    else { return nil }
    var request = URLRequest(
      url: at.appending(path: "push"), cachePolicy: .reloadIgnoringLocalCacheData,
      timeoutInterval: 15)
    request.httpMethod = method
    request.setValue("Bearer \(key)", forHTTPHeaderField: "authorization")
    request.setValue("application/json", forHTTPHeaderField: "content-type")
    request.httpBody = try? JSONEncoder().encode(body)
    guard let (data, answer) = try? await URLSession.shared.data(for: request) else { return nil }
    return (
      (answer as? HTTPURLResponse)?.statusCode ?? 0,
      (try? JSONDecoder().decode(JSON.self, from: data)) ?? .null
    )
  }

  private static let model: String = {
    var it = utsname()
    uname(&it)
    return withUnsafeBytes(of: &it.machine) { raw in
      String(decoding: raw.prefix { $0 != 0 }, as: UTF8.self)
    }
  }()
}
