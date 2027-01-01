import SwiftUI

/// The lock of this iPhone, and its two pages: a passcode, and the offer of Face ID.
struct LockSettings: View {
  let page: Place.Setting
  var body: some View {
    switch page {
    case .newPasscode: NewPasscode()
    case .faceOffer: FaceOffer()
    default: LockList()
    }
  }
}

private struct LockList: View {
  @Environment(Desk.self) private var desk
  @State private var asks = false
  var body: some View {
    let lock = desk.lock
    Page("Lock", back: true) {
      RowsCard {
        RowSwitch(
          "Lock", lock.isOn ? nil : "Off. This planner opens without asking.", isOn: lock.isOn
        ) { on in
          if on { return desk.go(.settings(.newPasscode)) }
          Task {
            if await lock.knows("To switch the lock off.") { return lock.switchOff() }
            asks = true
          }
        }
        .accessibilityIdentifier("lock-switch")
        if lock.isOn {
          RowKey("Change the passcode") { desk.go(.settings(.newPasscode)) }
          RowKey("Ask for it", "When you come back after", value: Self.word(lock.after), sign: nil)
          {
            Haptics.shared.play(.tick)
            let all = Lock.After.allCases
            lock.ask(all[((all.firstIndex(of: lock.after) ?? 0) + 1) % all.count])
          }
          if lock.hasFace {
            RowSwitch(
              "Face ID", "Asked first. The passcode always works too", isOn: lock.usesFace
            ) { on in
              desk.presses.press("face") {
                _ = await lock.useFace(on, why: "To open your planner.")
              }
            }
          }
        }
      }
      if lock.isOn {
        Says(
          "It opens with no signal. Forgotten: leave this planner and connect again. Everything stays on your server."
        )
      }
    }
    .sheet(isPresented: $asks) {
      SheetBody("Your passcode") {
        KnownCode {
          lock.switchOff()
          asks = false
        }
      }
    }
  }
  static func word(_ after: Lock.After) -> String {
    switch after {
    case .atOnce: "At once"
    case .minute: "A minute"
    case .fiveMinutes: "Five minutes"
    case .hour: "An hour"
    }
  }
}

/// Dots and keys that take the lock's own passcode, and say when it is not that one.
private struct KnownCode: View {
  let right: @MainActor () -> Void
  @Environment(Desk.self) private var desk
  @State private var code: [Int] = []
  @State private var said = ""
  @State private var shaken = 0
  var body: some View {
    let lock = desk.lock
    CodePad(
      code: $code, digits: lock.digits, said: said, shaken: shaken, rests: lock.rests != nil
    ) {
    } full: { typed in
      Task {
        if await lock.enter(typed) == .right { return right() }
        Haptics.shared.play(.error)
        Sounds.shared.play(.wrong)
        shaken += 1
        said = "Not that one."
        if !Moves.isStill { try? await Task.sleep(for: .milliseconds(420)) }
        code = []
      }
    }
    .frame(maxWidth: .infinity)
    .task(id: lock.rests) {
      while let rests = lock.rests, !Task.isCancelled {
        said = "Too many tries. Again in \(Lock.spoken(rests.timeIntervalSinceNow))."
        try? await Task.sleep(for: .seconds(1))
      }
      if said.hasPrefix("Too many") { said = "" }
    }
  }
}

/// A passcode for this iPhone, twice. Changing it asks for the one there is first, unless Face ID knew its owner.
private struct NewPasscode: View {
  @Environment(Desk.self) private var desk
  private enum Step { case now, new, again }
  @State private var step = Step.new
  @State private var first = ""
  @State private var code: [Int] = []
  @State private var digits = Lock.shortest
  @State private var said = ""
  @State private var shaken = 0
  @State private var wasOn = false

  var body: some View {
    VStack(spacing: 0) {
      HStack {
        RoundKey(.left, "Back") { desk.back() }.accessibilityIdentifier("back")
        Spacer()
      }
      .padding(.horizontal, 16).padding(.top, 6)
      Spacer(minLength: 0)
      if step == .now {
        Text("Your passcode").font(.cardTitle).padding(.bottom, 24)
        KnownCode { step = .new }
      } else {
        CodePad(
          code: $code, digits: digits, said: line, shaken: shaken,
          special: step == .new && digits < Lock.longest ? .word("Longer") : .none
        ) {
          digits += 1
        } full: {
          full($0)
        }
      }
    }
    .padding(.bottom, 46)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .foregroundStyle(Hue.text)
    .task {
      wasOn = desk.lock.isOn
      guard wasOn else { return }
      step = .now
      if await desk.lock.knows("To change the passcode.") { step = .new }
    }
  }
  private var line: String {
    if !said.isEmpty { return said }
    if step == .again { return "Once more" }
    let words = ["six", "seven", "eight", "nine", "ten", "eleven", "twelve"]
    return "Choose \(words[digits - Lock.shortest]) digits"
  }

  private func full(_ typed: String) {
    if step == .new {
      first = typed
      code = []
      said = ""
      step = .again
      return
    }
    guard typed == first else {
      Haptics.shared.play(.error)
      Sounds.shared.play(.wrong)
      shaken += 1
      said = "Not the same twice."
      AccessibilityNotification.Announcement(said).post()
      code = []
      first = ""
      step = .new
      return
    }
    Task {
      guard await desk.lock.choose(typed) else {
        said = "This iPhone could not keep it."
        code = []
        step = .new
        return
      }
      Haptics.shared.play(.success)
      Sounds.shared.play(.back)
      if !wasOn, desk.lock.hasFace { return desk.go(.settings(.faceOffer)) }
      desk.back()
    }
  }
}

/// Asked once, after a passcode was chosen.
private struct FaceOffer: View {
  @Environment(Desk.self) private var desk
  @State private var waits = false
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Spacer()
      Text("Open with Face ID").font(.system(size: 28, weight: .bold))
        .accessibilityAddTraits(.isHeader)
      Text("It is asked first. Your passcode always works too.").foregroundStyle(Hue.label)
        .padding(.bottom, 10)
      Key("Use Face ID", .main, sign: .face, waits: waits) {
        waits = true
        Task {
          _ = await desk.lock.useFace(true, why: "To open your planner.")
          waits = false
          done()
        }
      }
      Key("Not now") { done() }
    }
    .foregroundStyle(Hue.text)
    .padding(.horizontal, 22).padding(.bottom, 40)
  }
  private func done() { desk.open(.settings(.lock)) }
}
