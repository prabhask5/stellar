import Core
import Standards
import SwiftUI
import UniformTypeIdentifiers
import Wire

// The pages of Settings that the server has to answer. What a token may not ask alone is asked with the planner's
// passcode, each time.

/// Why the server did not do it, as a sentence.
func said(_ error: any Error) -> String {
  switch error as? Trouble {
  case .noSignal: "No signal. Try it again when there is."
  case .refused(let no) where !no.message.isEmpty: no.message
  case .wait(let seconds, _): "Too many tries. Again in \(Int(seconds.rounded(.up))) seconds."
  case .signedOut: "This token was stopped."
  default: "Your server isn’t answering."
  }
}
/// "today", "yesterday", "on December 3".
@MainActor private func day(_ at: Moment?, _ desk: Desk) -> String? {
  guard let at else { return nil }
  let day = Day.of(at, in: desk.contents.preferences.zone)
  let today = desk.today
  return day == today
    ? "today"
    : day == today - 1
      ? "yesterday"
      : "on \(Words.month(day.month)) \(day.dayOfMonth)"
        + (day.year == today.year ? "" : ", \(String(day.year))")
}
extension Desk {
  fileprivate func server() throws -> Server {
    guard let it = planner.server else { throw Trouble.signedOut }
    return it
  }
}

// MARK: The passcode of the web

struct PasscodeSettings: View {
  @Environment(Desk.self) private var desk
  @Environment(\.openURL) private var openURL
  @State private var keys: [Passkey]?
  @State private var chooses = false

  var body: some View {
    Page("Passcode", back: true) {
      Says(
        "It opens Stellar on the web, on every device. This iPhone’s lock has a passcode of its own."
      )
      RowsCard {
        RowKey("Change it", "6 to 12 digits. It asks for the one you have, too.") {
          chooses = true
        }
      }
      GroupLabel("Passkeys")
      if let keys {
        if keys.isEmpty {
          Card { EmptyCard("No passkeys", "The passcode alone opens your planner.") }
            .padding(.bottom, 14)
        } else {
          RowsCard {
            ForEach(keys) { key in
              Row(key.name, about(key)) {
                Key("Remove", .small, waits: desk.presses.shows(key.id)) { remove(key) }
              }
            }
          }
        }
      } else {
        RowsCard {
          RowKey("Show them", "Your planner asks for its passcode first.") { read() }
        }
      }
      Key("Add a passkey", sign: .plus) {
        guard let at = desk.planner.account?.address.url("settings") else { return }
        openURL(at)
        desk.say("Opens in Safari.")
      }
      .padding(.bottom, 12)
      Says(
        "A passkey belongs to your planner’s address, so it is made there, in your browser. The passcode always works too."
      )
      Says("Forgotten your passcode? Start the container once with RESET_PASSCODE=1.")
    }
    .sheet(isPresented: $chooses) { NewWebPasscode().environment(desk) }
    #if STEPS
      .task {
        guard Standards.demo != nil, Standards.still else { return }
        keys = try? await desk.server().passkeys(passcode: "123456")
      }
    #endif
  }
  private func about(_ key: Passkey) -> String {
    [
      day(key.createdAt, desk).map { "Added \($0)" }, day(key.usedAt, desk).map { "used \($0)" },
    ]
    .compactMap { $0 }.joined(separator: ", ")
  }
  private func read() {
    Task {
      await desk.withPasscode("To see your passkeys, your planner’s passcode") { passcode in
        let found = try await desk.server().passkeys(passcode: passcode)
        withAnimation(Moves.by(.settle)) { keys = found }
      }
    }
  }
  private func remove(_ key: Passkey) {
    desk.ask(
      "Remove this passkey?", "It no longer opens Stellar. Your passcode does.",
      verb: "Remove it"
    ) {
      Task {
        let done = await desk.withPasscode("To remove a passkey, your planner’s passcode") {
          try await desk.server().removePasskey(key.id, passcode: $0)
        }
        guard done else { return }
        Haptics.shared.play(.thud)
        withAnimation(Moves.by(.settle)) { keys?.removeAll { $0.id == key.id } }
      }
    }
  }
}

/// A new passcode for the web, twice; then the one there is, which the server wants to see.
private struct NewWebPasscode: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var code: [Int] = []
  @State private var first: String?
  @State private var digits = 6
  @State private var said = ""
  @State private var shaken = 0

  var body: some View {
    SheetBody("A new passcode") {
      CodePad(
        code: $code, digits: digits,
        said: said.isEmpty
          ? first == nil ? "Choose \(digits) digits" : "Once more, to be sure" : said,
        shaken: shaken, special: first == nil && digits < 12 ? .word("Longer") : .none
      ) {
        digits += 1
      } full: {
        full($0)
      }
      .frame(maxWidth: .infinity)
    }
  }
  private func full(_ typed: String) {
    code = []
    said = ""
    guard let first else {
      first = typed
      return
    }
    guard first == typed else {
      self.first = nil
      shaken += 1
      said = "Not the same twice."
      Haptics.shared.play(.error)
      Sounds.shared.play(.wrong)
      return
    }
    dismiss()
    Task {
      let done = await desk.withPasscode("To change it, the passcode you have now") {
        try await desk.server().changePasscode(to: typed, passcode: $0)
      }
      guard done else { return }
      Haptics.shared.play(.success)
      desk.say("The passcode is changed.")
      await desk.planner.readFacts()
    }
  }
}

// MARK: Devices

struct DeviceSettings: View {
  @Environment(Desk.self) private var desk
  /// Nil: not known yet whether one alone can be signed out.
  @State private var canOne: Bool?

  var body: some View {
    let all = desk.contents.devicesInOrder
    let mine = desk.planner.device
    Page("Devices", back: true) {
      if !desk.planner.isReached {
        Says("Your server knows your devices, and it can’t be reached just now.")
      }
      if all.isEmpty {
        Card { DustRows(3) }.padding(.bottom, 14)
      } else {
        RowsCard {
          ForEach(all.filter { $0.id == mine } + all.filter { $0.id != mine }) { device in
            row(device, isThis: device.id == mine)
          }
        }
      }
      Key("Sign out here") { desk.askToLeave() }
      Key("Sign out everywhere", .red) { everywhere() }
        .padding(.top, 10).padding(.bottom, 14)
      Says(
        canOne == false
          ? "To sign out one device alone, your server needs a way to the database itself: its Postgres connection string, under Connection."
          : "Tokens go on working. Stop them under API tokens.")
    }
    .task {
      await desk.planner.refresh()
      if let it = try? await desk.planner.server?.connection() { canOne = it.hasAddress }
    }
  }
  private func row(_ device: Device, isThis: Bool) -> some View {
    let online = isThis || device.isOnline == true
    let colour = device.star.map { Color(hex: $0.rgb) } ?? Hue.hint
    return HStack(spacing: 12) {
      ZStack {
        Circle().strokeBorder(
          colour.opacity(0.5), style: .init(lineWidth: 1, dash: online ? [] : [1, 5]))
        Circle().fill(colour).frame(width: 14, height: 14).opacity(online ? 1 : 0.4)
      }
      .frame(width: 32, height: 32)
      .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 2) {
        Text(isThis ? "This iPhone" : device.name)
        Text(
          online
            ? "Here now"
            : day(device.lastSeen, desk).map { "Last seen \($0)" } ?? "Not seen for a while"
        )
        .font(.small).foregroundStyle(Hue.faint)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      if !isThis, canOne != false {
        Key("Sign out", .small) { one(device) }
      }
    }
    .padding(.horizontal, 18).padding(.vertical, 10).frame(minHeight: 60)
  }
  private func one(_ device: Device) {
    desk.ask(
      "Sign out \(device.name)?", "It has to sign in again to come back.", verb: "Sign out"
    ) {
      Task {
        let done = await desk.withPasscode(
          "To sign out \(device.name), your planner’s passcode"
        ) { try await desk.server().signOut(device: device.id, passcode: $0) }
        guard done else { return }
        Haptics.shared.play(.thud)
        await desk.planner.refresh()
      }
    }
  }
  private func everywhere() {
    let waiting = desk.planner.waiting
    let lost =
      waiting == 0
      ? ""
      : " \(waiting) \(waiting == 1 ? "change has" : "changes have") not been sent yet, and would be lost."
    desk.ask(
      "Sign out everywhere?",
      "Every device is signed out, this one too. Tokens go on working." + lost, verb: "Sign out"
    ) {
      Task {
        let done = await desk.withPasscode(
          "To sign out everywhere, your planner’s passcode"
        ) { try await desk.server().signOutEverywhere(passcode: $0) }
        guard done else { return }
        desk.ringer.forgets()
        do { try await desk.planner.signOutHere() } catch {
          return desk.say("This iPhone could not be emptied.", "Try it once more.")
        }
        desk.left()
      }
    }
  }
}

// MARK: Tokens

struct TokenSettings: View {
  @Environment(Desk.self) private var desk
  @State private var tokens: [APIToken]?
  @State private var made: APIToken?
  @State private var names = false
  @Environment(\.scenePhase) private var phase

  var body: some View {
    Page("API tokens", back: true) {
      Says(
        "For your iPhone app, a Shortcut or a script. Whoever has one can read and change everything in your planner."
      )
      if let made, let whole = made.whole { new(made, whole) }
      if let tokens {
        if tokens.isEmpty {
          Card { EmptyCard("No tokens", "Make one below.") }.padding(.bottom, 14)
        } else {
          RowsCard {
            ForEach(tokens) { token in
              Row(token.isThis ? "\(token.name), this iPhone" : token.name, about(token)) {
                Key("Stop it", .small) { stop(token) }
              }
            }
          }
        }
      } else {
        RowsCard {
          RowKey("Show them", "Your planner asks for its passcode first.") { read() }
        }
      }
      Key("Make a token", .main) { names = true }.accessibilityIdentifier("make-token")
    }
    .sheet(isPresented: $names) { TokenName { make($0) } }
    #if STEPS
      .task {
        guard Standards.demo != nil, Standards.still else { return }
        tokens = try? await desk.server().tokens(passcode: "123456")
      }
    #endif
  }
  private func new(_ token: APIToken, _ whole: String) -> some View {
    Card(Hue.warm, inset: 18) {
      Text("For \(token.name)").font(.system(.body, weight: .semibold))
      Text("The token is shown only now.").font(.small).foregroundStyle(Hue.faint)
        .padding(.top, 4).padding(.bottom, 8)
      if let at = desk.planner.account?.address { copies("Address", at.origin.absoluteString) }
      copies("Token", whole, secret: true)
    }
    .padding(.bottom, 14)
    .onAppear { desk.showsSecret = true }
    .onDisappear { desk.showsSecret = false }
    .transition(.scale(scale: 0.9).combined(with: .opacity))
  }
  private func copies(_ name: String, _ value: String, secret: Bool = false) -> some View {
    HStack {
      VStack(alignment: .leading, spacing: 1) {
        Text(name).font(.small).foregroundStyle(Hue.faint)
        // (the app switcher keeps a picture of the page)
        Text(secret && phase != .active ? "••••••••" : value).font(.subheadline).lineLimit(1)
          .truncationMode(.middle)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      Button {
        // (a token goes to no other device over iCloud, and is gone from the clipboard after two minutes)
        UIPasteboard.general.setItems(
          [[UTType.plainText.identifier: value]],
          options: secret
            ? [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)] : [:])
        Haptics.shared.play(.success)
        desk.say("Copied.")
      } label: {
        Glyph(.copy, 20).frame(width: 44, height: 44)
      }
      .buttonStyle(Gives())
      .accessibilityLabel("Copy: \(name)")
    }
    .frame(minHeight: 52)
  }
  private func about(_ token: APIToken) -> String {
    [token.hint + "…", day(token.usedAt, desk).map { "used \($0)" } ?? "never used"]
      .joined(separator: ", ")
  }
  private func read() {
    Task {
      await desk.withPasscode("To see your tokens, your planner’s passcode") { passcode in
        let found = try await desk.server().tokens(passcode: passcode)
        withAnimation(Moves.by(.settle)) { tokens = found }
      }
    }
  }
  private func make(_ name: String) {
    Task {
      await desk.withPasscode(
        "To make a token, your planner’s passcode",
        failed: "No answer came. Look at the list before you make another one."
      ) { passcode in
        let token = try await desk.server().makeToken(name: name, passcode: passcode)
        withAnimation(Moves.by(.settle)) {
          made = token
          tokens?.append(token)
        }
        Haptics.shared.play(.success)
      }
    }
  }
  private func stop(_ token: APIToken) {
    desk.ask(
      "Stop “\(token.name)”?",
      token.isThis
        ? "It is the one this iPhone uses: you will need a new one here."
        : "Whatever uses it is shut out at once.", verb: "Stop it"
    ) {
      Task {
        let done = await desk.withPasscode("To stop a token, your planner’s passcode") {
          try await desk.server().stopToken(token.id, passcode: $0)
        }
        guard done else { return }
        Haptics.shared.play(.thud)
        withAnimation(Moves.by(.settle)) {
          tokens?.removeAll { $0.id == token.id }
          if made?.id == token.id { made = nil }
        }
      }
    }
  }
}

/// What a new token is for.
private struct TokenName: View {
  let make: @MainActor (String) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var name = ""
  @State private var wrong: String?
  var body: some View {
    SheetBody("A new token") {
      Field("What is the new one for?", "iPhone app", text: $name, wrong: wrong)
      Key("Make a token", .main) {
        guard let name = Typed.kept(name) else {
          wrong = "Say what it is for."
          return Haptics.shared.play(.error)
        }
        dismiss()
        make(name)
      }
    }
  }
}

// MARK: Connection

struct ConnectionSettings: View {
  @Environment(Desk.self) private var desk
  @State private var room: Int64?
  @State private var database: Database?
  @State private var wasAsked = false
  @State private var checks: [Check] = []
  @State private var words: String?

  var body: some View {
    TimelineView(.periodic(from: .now, by: Standards.still ? 3600 : 2)) { _ in
      let planner = desk.planner
      let it = planner.traffic
      Page("Connection", back: true) {
        Says(state)
        Card(inset: 12) {
          LazyVGrid(
            columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 2), spacing: 8
          ) {
            gauge(
              "Database", answers ? "Answers" : wasAsked ? "No answer" : "Asking",
              it.usual.map { "in \($0) ms, usually" } ?? "", answers)
            gauge(
              "Live updates", it.isLive ? "Listening" : "Not heard",
              "\(it.heard) heard" + (ago(it.heardAt).map { ", \($0)" } ?? ""), it.isLive)
            gauge(
              "To send", planner.waiting == 0 ? "Nothing" : "\(planner.waiting) waiting",
              "\(it.taken) sent" + (ago(it.takenAt).map { ", \($0)" } ?? ""), planner.waiting == 0)
            let devices = desk.contents.devices.values
            gauge(
              "Devices", "\(devices.count)",
              "\(devices.count { $0.isOnline == true || $0.id == planner.device }) here now", true)
          }
          let times = Array(it.times.suffix(24)).map(Double.init)
          if let least = times.min(), let most = times.max() {
            Columns(values: times, names: [], gap: 3, high: 56).padding(.top, 14)
              .accessibilityElement()
              .accessibilityLabel("How long the last \(times.count) requests took")
              .accessibilityValue("From \(Int(least)) to \(Int(most)) milliseconds")
            Text("From \(Int(least)) to \(Int(most)) ms, the last \(times.count).").font(.small)
              .foregroundStyle(Hue.faint).padding(.top, 6)
          }
          HStack(alignment: .top) {
            count("Requests", it.requests.formatted())
            count("Failed", it.failed.formatted())
            count("Sent", Int64(it.sent).formatted(.byteCount(style: .file)))
            count("Received", Int64(it.received).formatted(.byteCount(style: .file)))
          }
          .padding(.top, 12)
        }
        .padding(.bottom, 14)
        if !it.crossings.isEmpty {
          GroupLabel("The last requests")
          RowsCard { ForEach(it.crossings.suffix(5).reversed()) { crossing($0) } }
        }
        facts(it)
        if !checks.isEmpty {
          RowsCard {
            ForEach(checks) { check in
              HStack(alignment: .firstTextBaseline, spacing: 10) {
                Glyph(check.isFine ? .check : .close, 15, weight: 2.4)
                  .foregroundStyle(check.isFine ? Hue.mint : Hue.danger)
                VStack(alignment: .leading, spacing: 2) {
                  Text(check.label)
                  if !check.isFine {
                    Text([check.message, check.hint].compactMap { $0 }.joined(separator: " "))
                      .foregroundStyle(Hue.faint)
                  }
                }
                Spacer(minLength: 0)
              }
              .font(.subheadline)
              .padding(.horizontal, 16).padding(.vertical, 10)
              .accessibilityElement(children: .combine)
            }
          }
        }
        keys
      }
    }
    .task { await read() }
  }

  private var answers: Bool { desk.planner.isReached && database?.isReachable == true }
  private var state: String {
    if !desk.planner.hasSignal {
      return "No signal. What you do is kept here, and sent when there is."
    }
    if !desk.planner.isReached || (wasAsked && database == nil) {
      return "Your server isn’t answering."
    }
    guard let database else { return "Asking your server." }
    if !database.isReachable { return "Your server answers, but its database does not." }
    if !database.isCurrent { return "The tables are older than this Stellar. Update them below." }
    if database.resetsPasscode { return "RESET_PASSCODE is still set on your server." }
    return "All is well."
  }
  private func ago(_ at: Date?) -> String? {
    guard let at else { return nil }
    let seconds = Int(Date().timeIntervalSince(at))
    return seconds < 60
      ? "\(max(0, seconds)) s ago"
      : seconds < 3600 ? "\(seconds / 60) min ago" : "\(seconds / 3600) h ago"
  }
  private func gauge(_ name: String, _ value: String, _ about: String, _ isFine: Bool) -> some View
  {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 7) {
        Circle().fill(isFine ? Hue.mint : Hue.danger).frame(width: 8, height: 8)
        Text(name).font(.small).foregroundStyle(Hue.faint)
      }
      Text(value).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
      Text(about).font(.small).monospacedDigit().foregroundStyle(Hue.faint)
    }
    .padding(.horizontal, 14).padding(.vertical, 12)
    .frame(maxWidth: .infinity, minHeight: 86, alignment: .topLeading)
    .background(Hue.well, in: .rect(cornerRadius: Round.well))
    .accessibilityElement(children: .combine)
  }
  private func count(_ name: String, _ value: String) -> some View {
    VStack(spacing: 1) {
      Text(value).font(.system(.callout, weight: .semibold)).monospacedDigit()
      Text(name).font(.small).foregroundStyle(Hue.faint)
    }
    .lineLimit(1).minimumScaleFactor(0.6)
    .frame(maxWidth: .infinity)
    .accessibilityElement(children: .combine)
  }
  private func crossing(_ it: Crossing) -> some View {
    HStack {
      Text(Self.name(it)).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
      Group {
        if case .answered(let status) = it.end { Text(String(status)) } else { Text("no answer") }
      }
      .foregroundStyle(it.isFine ? Hue.mint : Hue.danger)
      Text("\(it.milliseconds) ms").foregroundStyle(Hue.faint)
        .frame(minWidth: 58, alignment: .trailing)
    }
    .font(.subheadline).monospacedDigit()
    .padding(.horizontal, 16).frame(minHeight: 42)
    .accessibilityElement(children: .combine)
  }
  private static func name(_ it: Crossing) -> String {
    let parts = it.path.split(separator: "/").map(String.init).filter { $0 != "api" && $0 != "v1" }
    let first = parts.first ?? ""
    return switch first {
    case "sync": "What changed"
    case "live": "The live line"
    case "tasks": "A task"
    case "task-lists", "goal-lists": "A list"
    case "goals": "A goal"
    case "events": "An event"
    case "routines": "A routine"
    case "focus": "The timer"
    case "blocked-sites": "A blocked site"
    case "quotes": "A quote"
    case "settings": "Your settings"
    case "devices": "Devices"
    case "instance": "What your server is"
    case "push": "Notifications"
    case "setup": "Where your data is"
    default: it.path
    }
  }

  private func facts(_ it: Ledger) -> some View {
    RowsCard {
      Fact("Address", desk.planner.account?.address.name ?? "")
      Fact("Refused by your server", "\(desk.planner.kept.count)")
      if let room {
        Fact("Room it takes", room.formatted(.byteCount(style: .file)))
      }
      if let database {
        Fact("Where it is", URL(string: database.address)?.host() ?? database.address)
        Fact("From your server", database.isReachable ? "Answers" : "No answer")
        Fact(
          "Its tables",
          database.tables.map {
            database.isCurrent
              ? "Version \($0), the newest" : "Version \($0) of \(database.latest)"
          } ?? "Not known")
        Fact("Kept up to date", database.updatesItself ? "By itself" : "By you, by hand")
        if let source = database.keySource {
          Fact("The key to its keys", source == "env" ? "APP_SECRET" : "A file beside them")
        }
        Fact("Your server’s version", database.version)
      }
      Fact(
        "This device’s clock",
        it.clock.map {
          abs($0) < 2 ? "As your server’s" : "\(abs($0)) s \($0 > 0 ? "behind" : "ahead")"
        } ?? "Not known")
    }
  }

  // MARK: What can be pressed

  @ViewBuilder private var keys: some View {
    Key("Test it", waits: desk.presses.shows("connection.test")) { test() }
    Key("Update the tables", waits: desk.presses.shows("connection.tables")) { tables() }
      .padding(.top, 10)
    Key("Copy a report") {
      UIPasteboard.general.string = report
      Haptics.shared.play(.success)
      desk.say("The report is copied.")
    }
    .padding(.top, 10).padding(.bottom, 12)
    Says(words ?? "There is no address and no key in the report.")
  }
  private func read() async {
    room = await desk.planner.room()
    database = try? await desk.planner.server?.connection()
    wasAsked = true
  }
  private func test() {
    desk.presses.press("connection.test") {
      words = "Asking it."
      do {
        let found = try await desk.server().testConnection()
        withAnimation(Moves.by(.settle)) { checks = found }
        words = found.allSatisfy(\.isFine) ? "All of it works." : "Something does not work."
        Haptics.shared.play(found.allSatisfy(\.isFine) ? .success : .error)
      } catch {
        words = said(error)
        Haptics.shared.play(.error)
      }
      await read()
    }
  }
  private func tables() {
    desk.presses.press("connection.tables") {
      words = "Looking at the tables."
      await read()
      guard let database else {
        words = "Your server isn’t answering."
        return
      }
      if database.isCurrent {
        words = "They are the newest."
        return
      }
      guard database.updatesItself else {
        words = nil
        await desk.withPasscode("To see what to run, your planner’s passcode") {
          desk.sheet = .sql(try await desk.server().sql(passcode: $0))
        }
        return
      }
      do {
        let wrong = try await desk.server().updateTables()
        words = wrong ?? "The tables are up to date."
      } catch { words = said(error) }
      await read()
    }
  }
  /// Without the address and without a token.
  private var report: String {
    let it = desk.planner.traffic
    let base = [
      "Stellar for iPhone \(Standards.version), iOS \(UIDevice.current.systemVersion)",
      "Server \(desk.planner.facts.version), "
        + (desk.planner.isReached ? "answers" : "does not answer"),
      "Requests \(it.requests), failed \(it.failed), usually \(it.usual ?? 0) ms",
      "Live: \(it.isLive ? "yes" : "no"), heard \(it.heard). Waiting \(desk.planner.waiting), kept \(desk.planner.kept.count)",
    ]
    let tables = database.map {
      [
        "Tables \($0.tables.map { "\($0)" } ?? "?") of \($0.latest), database \($0.isReachable ? "answers" : "does not answer")"
      ]
    }
    let last = it.crossings.suffix(12).map {
      "\($0.method) \($0.path) \(Self.end($0)) \($0.milliseconds) ms"
    }
    return (base + (tables ?? []) + last).joined(separator: "\n")
  }
  private static func end(_ it: Crossing) -> String {
    if case .answered(let status) = it.end { String(status) } else { "no answer" }
  }
}

/// What to run where the server has no way to the database itself.
struct SQLSheet: View {
  let text: String
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var words: String?
  var body: some View {
    SheetBody("Update them by hand") {
      Text(
        "Your server has no way in to do it by itself. Run all of this in the SQL editor of your Supabase, then check again."
      )
      .font(.subheadline).foregroundStyle(Hue.faint)
      Text(text.prefix(1200) + (text.count > 1200 ? "\n…" : ""))
        .font(.system(.footnote, design: .monospaced)).foregroundStyle(Hue.label)
        .frame(maxWidth: .infinity, maxHeight: 260, alignment: .topLeading).clipped()
        .padding(14).background(Hue.well, in: .rect(cornerRadius: Round.well))
      if let words { Text(words).font(.small).foregroundStyle(Hue.peach) }
      HStack(spacing: 10) {
        Key("Copy it") {
          UIPasteboard.general.string = text
          Haptics.shared.play(.success)
          words = "Copied."
        }
        Key("Check again", .main, waits: desk.presses.shows("sql")) {
          desk.presses.press("sql") {
            await desk.withPasscode("To look again, your planner’s passcode") {
              if try await desk.server().verifyTables(passcode: $0) {
                dismiss()
                desk.say("The tables are up to date.")
              } else {
                words = "Not all of them are there yet."
              }
            }
          }
        }
      }
    }
  }
}

// MARK: Kept here

struct KeptSettings: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    let all = desk.planner.kept
    Page("Kept here", back: true) {
      Says(
        all.isEmpty
          ? "Nothing is waiting here." : "Nothing you wrote is thrown away before you say so.")
      ForEach(all) { card($0).padding(.bottom, 14) }
    }
  }
  private func card(_ it: KeptWords) -> some View {
    Card(inset: 18) {
      switch it.why {
      case .refused(let why):
        Text("\(it.what) was not taken").font(.system(.body, weight: .semibold))
        if !it.words.isEmpty { Text(it.words).padding(.top, 8).textSelection(.enabled) }
        Text(it.canSend ? why : "It was deleted meanwhile. The words stay here.")
          .font(.small).foregroundStyle(Hue.faint).padding(.top, 6).padding(.bottom, 12)
        HStack {
          if it.canSend { Key("Send it again", .small) { again(it) } }
          Key("Throw it away", .small) { away(it) }
        }
      case .twice(let stands):
        Text("\(it.what) was changed on two devices").font(.system(.body, weight: .semibold))
        Text("In your planner now, from the other device").font(.small).foregroundStyle(Hue.faint)
          .padding(.top, 10)
        Text(stands).textSelection(.enabled)
        Text("Kept, from this iPhone").font(.small).foregroundStyle(Hue.faint).padding(.top, 10)
        Text(it.words).textSelection(.enabled).padding(.bottom, 12)
        HStack {
          Key("Good as it is", .small) {
            withAnimation(Moves.by(.settle)) { desk.planner.throwAway(it) }
          }
          if it.canSend { Key("Take the kept one", .small) { again(it) } }
        }
      }
    }
  }
  private func again(_ it: KeptWords) {
    Haptics.shared.play(.tap)
    withAnimation(Moves.by(.settle)) { desk.planner.sendAgain(it) }
  }
  private func away(_ it: KeptWords) {
    desk.ask("Throw it away?", "What you wrote is on no other device.", verb: "Throw away") {
      withAnimation(Moves.by(.settle)) { desk.planner.throwAway(it) }
    }
  }
}

// MARK: In and out

/// Everything in the planner, as the server writes it.
nonisolated private struct PlannerFile: FileDocument {
  static let readableContentTypes = [UTType.json]
  let data: Data
  init(_ data: Data) { self.data = data }
  init(configuration: ReadConfiguration) throws {
    data = configuration.file.regularFileContents ?? Data()
  }
  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    FileWrapper(regularFileWithContents: data)
  }
}

struct DataSettings: View {
  @Environment(Desk.self) private var desk
  @State private var file: PlannerFile?
  @State private var saves = false
  @State private var opens = false
  @State private var words: String?

  var body: some View {
    Page("Bring in and take out", back: true) {
      RowsCard {
        Row("Take it out", "Everything, as one JSON file") {
          Key("Export", .small, waits: desk.presses.shows("export")) { take() }
        }
        Row("Bring it in", "Merges a Stellar export into this planner") {
          Key("Import", .small, waits: desk.presses.shows("import")) { opens = true }
        }
      }
      if let words { Says(words) }
    }
    .fileExporter(
      isPresented: $saves, document: file, contentType: .json,
      defaultFilename: "stellar-\(desk.today.text)"
    ) { result in
      file = nil
      switch result {
      case .success: desk.say("Export saved.")
      case .failure: words = "The file could not be saved."
      }
    }
    .fileImporter(isPresented: $opens, allowedContentTypes: [.json]) { result in
      if case .success(let at) = result { read(at) }
    }
  }
  private func take() {
    words = nil
    desk.presses.press("export") {
      do {
        file = PlannerFile(try await desk.server().export())
        saves = true
      } catch { words = said(error) }
    }
  }
  private func read(_ at: URL) {
    words = nil
    let may = at.startAccessingSecurityScopedResource()
    let data = try? Data(contentsOf: at)
    if may { at.stopAccessingSecurityScopedResource() }
    guard let data, (try? JSONSerialization.jsonObject(with: data)) is [String: Any] else {
      words = "That file is not a Stellar export."
      return
    }
    desk.ask(
      "Bring this file in?",
      "“\(at.lastPathComponent)” is merged into your planner. What is there already is updated, and nothing is removed.",
      verb: "Bring it in", no: "Not now"
    ) {
      desk.presses.press("import") {
        do {
          let count = try await desk.planner.bringIn(data)
          Haptics.shared.play(.success)
          desk.say(count == 0 ? "Nothing in it was new." : "\(count.formatted()) came in.")
        } catch {
          if let trouble = error as? Trouble, case .refused(let no) = trouble, no.status == 400 {
            words = "That file is not a Stellar export."
          } else {
            words = said(error)
          }
        }
      }
    }
  }
}
