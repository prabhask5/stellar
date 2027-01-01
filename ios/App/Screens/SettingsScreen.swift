import Core
import Standards
import SwiftUI
import Wire

/// Settings: a list of pages, and each of them. The lock is App's.
struct SettingsScreen: View {
  let page: Place.Setting
  var body: some View {
    switch page {
    case .list: SettingsList()
    case .sky: SkySettings()
    case .general: GeneralSettings()
    case .notifications: RingSettings()
    case .feel: FeelSettings()
    case .lock, .newPasscode, .faceOffer: LockSettings(page: page)
    case .passcode: PasscodeSettings()
    case .devices: DeviceSettings()
    case .tokens: TokenSettings()
    case .extension: ExtensionSettings()
    case .connection: ConnectionSettings()
    case .kept: KeptSettings()
    case .data: DataSettings()
    case .quotes: QuoteSettings()
    case .about: AboutSettings()
    }
  }
}

private struct SettingsList: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    let planner = desk.planner
    let others = desk.contents.devices.values.filter { $0.id != planner.device }.count
    Page("Settings", back: true) {
      RowsCard {
        row("The sky", "What moves behind your plans", .sky)
        row("General", "Time zone, week, birthdate", .general)
        row(
          "Notifications",
          desk.ringer.stand == .on ? "On, for this iPhone" : "Off, for this iPhone",
          .notifications)
        row(
          "Sound and haptics",
          desk.choices.sound
            ? desk.choices.haptics ? "Short effects, and taps you can feel" : "Short effects"
            : desk.choices.haptics ? "Taps you can feel" : "Off", .feel)
        row("Extension", "Stellar Focus in Chrome and Firefox", .extension)
      }
      .padding(.top, 8)
      RowsCard {
        row("Lock", lockWords, .lock)
        row("Passcode", "Your planner’s on the web, and passkeys", .passcode)
        row(
          "Devices",
          others == 0
            ? "This one alone" : "This one and \(others) \(others == 1 ? "other" : "others")",
          .devices)
        row("API tokens", "For your iPhone, a Shortcut or a script", .tokens)
        row(
          "Connection",
          !planner.hasSignal
            ? "No signal"
            : "\(planner.account?.address.name ?? ""), \(planner.isReached ? "live" : "no answer")",
          .connection)
        row(
          "Kept here",
          planner.kept.isEmpty ? "Nothing is waiting" : "\(planner.kept.count) to look at", .kept)
      }
      RowsCard {
        row("Bring in and take out", "Everything as one file", .data)
        row("Quotes", "One of them stands on the Goals page", .quotes)
        row("About", "Version \(Standards.version)", .about)
      }
    }
  }
  private func row(_ name: String, _ about: String, _ page: Place.Setting) -> some View {
    RowKey(name, about) { desk.go(.settings(page)) }
      .accessibilityIdentifier("settings-\(page.rawValue)")
  }
  private var lockWords: String {
    guard desk.lock.isOn else { return "Off. This planner opens without asking." }
    return switch desk.lock.after {
    case .atOnce: "Asks for your passcode every time you come back"
    case .minute: "Asks for your passcode after a minute away"
    case .fiveMinutes: "Asks for your passcode after five minutes away"
    case .hour: "Asks for your passcode after an hour away"
    }
  }
}

private struct SkySettings: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    let it = desk.contents.preferences
    Page("The sky", back: true) {
      RowsCard {
        RowSwitch(
          "Neighbouring galaxies", "Andromeda and the others, far behind", isOn: it.skyNeighbours
        ) { on in set { $0.skyNeighbours = on } }
        RowSwitch(
          "Play what happens on other devices", "Out of the star of the device it was done on",
          isOn: it.skyRemote
        ) { on in set { $0.skyRemote = on } }
        RowSwitch(
          "Step aside for the great events", "A reached goal has the screen to itself",
          isOn: it.skyAside
        ) { on in set { $0.skyAside = on } }
      }
      GroupLabel("How richly it is drawn")
      RowsCard {
        quality(.auto, "Auto", "The best for this iPhone, and a lighter one if it struggles.")
        quality(
          .cinematic, "High", "The full galaxy: the most stars, the sharpest picture, and glow.")
        quality(
          .balanced, "Balanced", "Fewer stars and pixels, glow kept. Easier on older iPhones.")
        quality(.minimal, "Low", "The fewest stars and no glow. The lightest on battery.")
      }
      RowsCard {
        RowSwitch(
          "Save battery", "Draws the lightest sky, on this iPhone only",
          isOn: desk.choices.savesBattery
        ) { desk.choices.savesBattery = $0 }
      }
    }
  }
  private func set(_ with: (inout Preferences) -> Void) { desk.change(with) }
  private func quality(_ it: Preferences.Quality, _ name: String, _ about: String) -> some View {
    let on = desk.contents.preferences.quality == it
    return Button {
      Haptics.shared.play(.tick)
      set { $0.quality = it }
    } label: {
      Row(name, about) {
        if on { Glyph(.check, 20, weight: 2.4).foregroundStyle(Hue.gold) }
      }
    }
    .buttonStyle(Lights())
    .accessibilityAddTraits(on ? .isSelected : [])
  }
}

private struct GeneralSettings: View {
  @Environment(Desk.self) private var desk
  @State private var years: Int?
  var body: some View {
    let it = desk.contents.preferences
    Page("General", back: true) {
      RowsCard {
        RowKey(
          "Time zone", "When your day starts and ends",
          value: it.zone.replacingOccurrences(of: "_", with: " ")
        ) { desk.sheet = .timeZone }
        Row("The week starts on") {
          Segments(
            "The week starts on", [(1, "Mon"), (0, "Sun")],
            chosen: Binding(
              get: { it.weekStart },
              set: { new in desk.change { (it: inout Preferences) in it.weekStart = new } }),
            inCard: true
          )
          .frame(width: 132)
        }
        RowKey(
          "Birthdate", "For the Life bar",
          value: it.birthdate.map { "\(Words.short($0)), \(String($0.year))" } ?? "Add it"
        ) { desk.sheet = .birthdate }
        Row("Expected lifespan", "In years") {
          NumberSteps("Expected lifespan", Double(years ?? it.lifespan), in: 1...150) {
            years = min(150, max(1, (years ?? it.lifespan) + Int($0)))
          }
        }
      }
    }
    .task(id: years) {
      try? await Task.sleep(for: .milliseconds(300))
      if !Task.isCancelled { save() }
    }
    .onDisappear { save() }
  }
  private func save() {
    guard let years else { return }
    desk.change { (it: inout Preferences) in it.lifespan = years }
  }
}

struct ZoneSheet: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var asked = ""
  private static let all = TimeZone.knownTimeZoneIdentifiers.sorted()

  var body: some View {
    let now = desk.contents.preferences.zone
    let words = asked.lowercased()
    let found = Self.all.filter {
      words.isEmpty || $0.replacingOccurrences(of: "_", with: " ").lowercased().contains(words)
    }
    SheetBody("Time zone") {
      Field(nil, "Search a city", text: $asked)
      if found.isEmpty {
        EmptyCard("Nothing by that name", "Try a larger city near it.")
      }
      LazyVStack(spacing: 0) {
        if words.isEmpty { row(now, now) }
        if words.isEmpty, TimeZone.current.identifier != now {
          row(TimeZone.current.identifier, now)
        }
        ForEach(words.isEmpty ? found.filter { $0 != now } : found, id: \.self) { row($0, now) }
      }
      .padding(.horizontal, -14)
    }
  }
  private func row(_ zone: String, _ now: String) -> some View {
    Button {
      Haptics.shared.play(.tick)
      desk.change { (it: inout Preferences) in it.zone = zone }
      dismiss()
    } label: {
      Row(zone.replacingOccurrences(of: "_", with: " ")) {
        if zone == now { Glyph(.check, 19, weight: 2.4).foregroundStyle(Hue.gold) }
      }
    }
    .buttonStyle(Lights())
    .accessibilityAddTraits(zone == now ? .isSelected : [])
  }
}

struct BirthdateSheet: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var date = Date()

  var body: some View {
    let old = desk.contents.preferences.birthdate
    SheetBody("Birthdate") {
      DatePicker(
        "Birthdate", selection: $date, in: Self.date(Day(year: 1900, month: 1, day: 1))...Date(),
        displayedComponents: .date
      )
      .datePickerStyle(.wheel).labelsHidden()
      .environment(\.timeZone, .gmt)
      .environment(\.calendar, Self.calendar)
      .frame(maxWidth: .infinity)
      HStack(spacing: 10) {
        if old != nil {
          Key("Remove it", .red) {
            desk.change { (it: inout Preferences) in it.birthdate = nil }
            dismiss()
          }
        }
        Key("Save", .main) {
          let day = Day(number: Int((date.timeIntervalSince1970 / 86_400).rounded(.down)))
          desk.change { (it: inout Preferences) in it.birthdate = day }
          dismiss()
        }
      }
    }
    .onAppear { date = Self.date(old ?? Day(year: 1991, month: 1, day: 1)) }
  }
  private static func date(_ day: Day) -> Date {
    Date(timeIntervalSince1970: Double(day.number) * 86_400 + 43_200)
  }
  private static let calendar: Calendar = {
    var it = Calendar(identifier: .gregorian)
    it.timeZone = .gmt
    return it
  }()
}

private struct RingSettings: View {
  @Environment(Desk.self) private var desk
  @Environment(\.openURL) private var openURL
  @State private var said: String?
  @State private var rests = false

  var body: some View {
    let ringer = desk.ringer
    Page("Notifications", back: true) {
      RowsCard {
        if ringer.stand == .denied {
          Row("On this iPhone", "Switched off for Stellar in iOS Settings.") {
            Key("Open Settings", .small) {
              if let at = URL(string: UIApplication.openNotificationSettingsURLString) {
                openURL(at)
              }
            }
          }
        } else {
          RowSwitch(
            "On this iPhone",
            ringer.stand == .on ? "Also while Stellar is closed." : "Off. Nothing rings here.",
            isOn: ringer.stand == .on
          ) { on in turn(on) }
          .disabled(ringer.isAtWork)
          .overlay(alignment: .trailing) {
            if desk.presses.shows("ring") {
              WaitMark().padding(.trailing, 84)
            }
          }
        }
        RowSwitch(
          "The timer on the Lock Screen",
          "And in the Dynamic Island, also when it was started elsewhere",
          isOn: desk.choices.showsTimer
        ) {
          desk.choices.showsTimer = $0
          ringer.timerChanged()
        }
        if ringer.stand == .on {
          Row("Send a test", "It comes to every device that has them on.") {
            Key("Send", .small, waits: desk.presses.shows("test")) {
              desk.presses.press("test") {
                said = await ringer.test()
                rests = true
                Task {
                  try? await Task.sleep(for: .seconds(5))
                  rests = false
                }
              }
            }
            .disabled(rests)
          }
        }
      }
      if let said { Says(said) }
    }
    .task { await ringer.looks() }
  }
  private func turn(_ on: Bool) {
    desk.presses.press("ring") {
      said = nil
      if !on { return await desk.ringer.off() }
      do { try await desk.ringer.letItRing() } catch {
        said = (error as? Ringer.Silent)?.why
      }
    }
  }
}

private struct FeelSettings: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    Page("Sound and haptics", back: true) {
      RowsCard {
        RowSwitch(
          "Sound", "Short effects. They follow the silent switch and never stop your music.",
          isOn: desk.choices.sound
        ) { desk.choices.sound = $0 }
        RowSwitch("Haptics", "What lands, you feel", isOn: desk.choices.haptics) {
          desk.choices.haptics = $0
        }
      }
    }
  }
}

private struct ExtensionSettings: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    Page("Extension", back: true) {
      Says(
        "Stellar Focus shows the same timer in your browser, and keeps the sites on your two block lists closed. It stays in sync with every other device."
      )
      browser(
        "Chrome, Edge, Brave, Arc", "chrome",
        [
          "Unzip the download.", "Open chrome://extensions and turn on Developer mode.",
          "Choose “Load unpacked” and pick the unzipped folder.",
        ])
      browser(
        "Firefox", "firefox",
        [
          "Open about:debugging and choose “This Firefox”.",
          "Choose “Load Temporary Add-on” and pick the zip.",
          "It stays until Firefox restarts. The store version installs for good.",
        ])
    }
  }
  private func browser(_ name: String, _ file: String, _ steps: [String]) -> some View {
    Card(inset: 18) {
      HStack {
        Text(name).font(.system(.body, weight: .semibold))
        Spacer()
        if let at = desk.planner.account?.address.url("extension/stellar-focus-\(file).zip") {
          ShareLink(item: at) {
            Text("Download zip").font(.system(.subheadline, weight: .semibold))
              .padding(.horizontal, 14).frame(minHeight: 38)
              .background(Hue.fill, in: .capsule)
          }
          .buttonStyle(Gives())
        }
      }
      VStack(alignment: .leading, spacing: 10) {
        ForEach(steps.indices, id: \.self) { at in
          HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(at + 1, format: .number).fontWeight(.bold).foregroundStyle(Hue.gold)
            Text(steps[at]).foregroundStyle(Hue.faint)
          }
          .font(.subheadline)
        }
      }
      .padding(.top, 12)
    }
    .padding(.bottom, 14)
  }
}

private struct QuoteSettings: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    let own = desk.contents.ownQuotes
    Page("Quotes", back: true) {
      Says(
        "The Goals page shows one of them: of \(desk.contents.quotes.count - own.count) that are there, and of those you add."
      )
      if own.isEmpty {
        Card { EmptyCard("None of your own yet", "Add a line worth remembering.") }
          .padding(.bottom, 14)
      } else {
        RowsCard {
          ForEach(own) { quote in
            Row(quote.text, quote.author.isEmpty ? nil : quote.author) {
              Button("Remove") { desk.delete(quote) }
                .font(.small.weight(.semibold)).foregroundStyle(Hue.danger)
                .frame(minHeight: 44)
            }
          }
        }
      }
      Key("Add a quote", sign: .plus) { desk.sheet = .quote }
    }
  }
}

struct QuoteForm: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var words = ""
  @State private var author = ""
  @State private var wrong: String?
  var body: some View {
    SheetBody("Add a quote") {
      Field("The words", "", text: $words, wrong: wrong, lines: true)
      Field("Who said it (optional)", "Nobody you remember", text: $author)
      Key("Add it", .main) {
        guard let text = Typed.kept(words) else {
          wrong = "Write the words first."
          return Haptics.shared.play(.error)
        }
        desk.save(Quote(text: text, author: Typed.kept(author) ?? ""))
        dismiss()
      }
    }
  }
}

private struct AboutSettings: View {
  @Environment(Desk.self) private var desk
  @Environment(\.openURL) private var openURL
  var body: some View {
    Page("About", back: true) {
      MarkPicture().frame(width: 120, height: 120).frame(maxWidth: .infinity)
        .padding(.top, 10).padding(.bottom, 22)
      RowsCard {
        Fact("Version", Standards.version)
        Fact("On your server", desk.planner.facts.version)
        RowKey("The API", "What a program can ask of Stellar, described for programs") {
          open(desk.planner.account?.address.url("api/v1/openapi.json"))
        }
        RowKey("The source", "Open for everybody") {
          open(URL(string: "https://github.com/prabhask5/stellar"))
        }
      }
    }
    .task { await desk.planner.readFacts() }
  }
  private func open(_ at: URL?) {
    guard let at else { return }
    openURL(at)
    desk.say("Opens in Safari.")
  }
}

/// The mark: a star with its ring and two moons.
private struct MarkPicture: View {
  var body: some View {
    Canvas { @Sendable at, size in
      let unit = size.width / 512
      at.scaleBy(x: unit, y: unit)
      func ring(_ at: GraphicsContext, _ from: Double, _ to: Double) {
        var it = at
        it.translateBy(x: 256, y: 256)
        it.rotate(by: .degrees(-22))
        it.scaleBy(x: 1, y: 82 / 220)
        var line = Path()
        line.addArc(
          center: .zero, radius: 220, startAngle: .degrees(from), endAngle: .degrees(to),
          clockwise: false)
        it.stroke(line, with: .color(Hue.violet), style: .init(lineWidth: 20, lineCap: .round))
      }
      ring(at, 180, 360)
      at.fill(
        Path(
          drawn:
            "M256 92C269 200 312 243 420 256C312 269 269 312 256 420C243 312 200 269 92 256C200 243 243 200 256 92Z"
        ),
        with: .linearGradient(
          Gradient(colors: [Color(hex: 0xFFE0A0), Color(hex: 0xF6BD58)]),
          startPoint: CGPoint(x: 160, y: 92), endPoint: CGPoint(x: 350, y: 420)))
      ring(at, 0, 180)
      at.fill(
        Path(ellipseIn: CGRect(x: 403, y: 116, width: 68, height: 68)),
        with: .color(Color(hex: 0xC3B8FF)))
      at.fill(
        Path(ellipseIn: CGRect(x: 86, y: 350, width: 40, height: 40)), with: .color(Hue.text))
    }
    .accessibilityHidden(true)
  }
}
