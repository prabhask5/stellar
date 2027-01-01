import SwiftUI

/// The locked app: the living galaxy, dots and keys, and no words. Face ID is asked at once; the keys come when they
/// are needed. Each digit brings one a step nearer to the galaxy, and the right one leads through the glass into it.
struct LockPage: View {
  let desk: Desk
  @State private var code: [Int] = []
  @State private var said = ""
  @State private var shaken = 0
  @State private var gone = false
  @Environment(\.scenePhase) private var phase

  private var lock: Lock { desk.lock }
  /// Face ID looks, or is about to: no keys then, from the first frame on.
  private var looks: Bool {
    switch lock.face {
    case .looks, .knew: true
    case .no: lock.usesFace && lock.hasFace
    case .failed, .putAway: false
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      Spacer(minLength: 0)
      CodePad(
        code: $code, digits: lock.digits, said: said, shaken: shaken,
        special: lock.usesFace && lock.hasFace ? .face : .none, rests: lock.rests != nil,
        gone: gone
      ) {
        Task { await looksAtYou() }
      } full: {
        enter($0)
      }
      .opacity(looks ? 0 : 1)
      .offset(y: looks && !Moves.isStill ? 60 : 0)
      .allowsHitTesting(!looks)
      .accessibilityHidden(looks)
      .padding(.bottom, 46)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .contentShape(.rect)
    .onTapGesture { lock.useKeys() }
    .foregroundStyle(Hue.text)
    .animation(Moves.by(.settle), value: looks)
    .task { await looksAtYou() }
    .onChange(of: phase) { if phase == .active, lock.face == .no { Task { await looksAtYou() } } }
    .onChange(of: code.count) { desk.sky.nears = Double(code.count) / Double(lock.digits) }
    .onChange(of: lock.face) { _, face in
      desk.island.face = face == .looks ? .looks : face == .knew ? .knew : .none
      switch face {
      case .knew: opens()
      case .failed: failed()
      case .no, .looks, .putAway: break
      }
    }
    .onDisappear { desk.island.face = .none }
    .task(id: lock.rests) { await counts() }
    .task {
      while lock.isUnread, !Task.isCancelled {
        said = "The lock can’t be read just now. It is tried again."
        try? await Task.sleep(for: .seconds(1))
        lock.readsAgain()
        if !lock.isUnread {
          said = ""
          await looksAtYou()
        }
      }
    }
  }

  private func looksAtYou() async {
    guard lock.usesFace, phase == .active, !gone else { return }
    said = ""
    code = []
    await lock.look("To open your planner.")
  }
  private func failed() {
    said = "Not recognised."
    desk.sky.play(.refused)
    AccessibilityNotification.Announcement(said).post()
  }

  private func enter(_ typed: String) {
    Task {
      switch await lock.enter(typed) {
      case .right: opens()
      case .wrong: wrong("Not that one.")
      case .rests: wrong("")
      }
    }
  }
  private func opens() {
    guard !gone else { return }
    gone = true
    desk.unlocks()
  }
  private func wrong(_ text: String) {
    desk.sky.play(.refused)
    shaken += 1
    if !text.isEmpty {
      said = text
      AccessibilityNotification.Announcement(text).post()
    }
    Task {
      if !Moves.isStill { try? await Task.sleep(for: .milliseconds(420)) }
      if !gone { code = [] }
    }
  }
  private func counts() async {
    while let rests = lock.rests, !Task.isCancelled {
      said = "Too many tries. Again in \(Lock.spoken(rests.timeIntervalSinceNow))."
      try? await Task.sleep(for: .seconds(1))
    }
    if said.hasPrefix("Too many") { said = "" }
  }
}
