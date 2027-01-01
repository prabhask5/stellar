import Core
import Standards
import SwiftUI

/// The app's window: the sky, the pages on it, the bar, and the film of a cold start over the page that is there.
struct Root: View {
  let desk: Desk
  @Environment(\.scenePhase) private var phase

  var body: some View {
    @Bindable var desk = desk
    ZStack {
      Hue.void.ignoresSafeArea()
      SkyView(sky: desk.sky).ignoresSafeArea(.all).accessibilityHidden(true)
      pages
        .opacity(desk.isHidden || !desk.sky.showsPage ? 0 : 1)
        .allowsHitTesting(!desk.isHidden && desk.sky.showsPage)
        .disabled(desk.isHidden)
        .accessibilityHidden(desk.isHidden || desk.question != nil || desk.proof != nil)
        .animation(Moves.by(.easeOut(duration: 0.5)), value: desk.sky.showsPage)
      SkyLights(sky: desk.sky).ignoresSafeArea().allowsHitTesting(false)
        .accessibilityHidden(true)
      if desk.sky.isWatching {
        Color.clear.contentShape(.rect).ignoresSafeArea()
          .onTapGesture { desk.sky.stopWatching() }
          .accessibilityLabel("Back to the page").accessibilityAddTraits(.isButton)
      }
      if desk.opens {
        Opening(sky: desk.sky) { desk.opens = false }.ignoresSafeArea()
      }
    }
    .environment(desk)
    .preferredColorScheme(.dark)
    .tint(Hue.gold)
    .sheet(item: $desk.sheet) { SheetView(sheet: $0).environment(desk) }
    .confirmationDialog("What is it?", isPresented: $desk.asksWhat) {
      Button("A date to count down to") { desk.sheet = .event(nil) }
      Button("A list of goals") { desk.sheet = .goalListForm(nil) }
    }
    .onReceive(
      NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)
    ) { keyboard($0) }
    .onChange(of: phase, initial: true) {
      desk.isCovered =
        phase != .active && (desk.lock.isOn || desk.showsSecret) && desk.lock.face != .looks
      desk.sky.isPaused = phase == .background
    }
    .onChange(of: desk.isHidden, initial: true) { Over.hidesSheets(desk.isHidden) }
    .onAppear { Over.shared.stands(over: desk) }
    .task { await Sounds.shared.prepare() }
  }

  private var pages: some View {
    ZStack {
      if let owner = Updates.shared.closed {
        ClosedPage(by: owner)
      } else if desk.before == .connect {
        ConnectPage(desk: desk).ignoresSafeArea(.keyboard).transition(.opacity)
      } else if desk.planner.account != nil,
        desk.planner.isBroken || desk.planner.isTooOld != nil
      {
        BrokenPage(desk: desk).transition(.opacity)
      } else if desk.before == .arriving {
        ArrivingPage(desk: desk).transition(.opacity)
      } else {
        page
          .id(desk.place)
          .transition(.leaves(toward: desk.toward))
          // (what lies under the writing bar is not read, and not pressed by what reads)
          .accessibilityHidden(desk.composing != nil)
          .overlay(alignment: .leading) {
            if case .settings = desk.place { EdgeBack(desk: desk) }
          }
        // (the page makes room for the keyboard by itself; these know how high it stands)
        Group {
          FootBar(desk: desk)
          ComposeBar()
          ToastView(messages: desk.toast, keyboard: desk.keyboard)
        }
        .ignoresSafeArea(.keyboard)
      }
    }
  }
  @ViewBuilder private var page: some View {
    switch desk.place {
    case .universe: UniverseScreen()
    case .tasks: TasksScreen()
    case .goals: GoalsScreen()
    case .routines: RoutinesScreen()
    case .focus: FocusScreen()
    case .settings(let page): SettingsScreen(page: page)
    case .gone: GonePage()
    }
  }

  private func keyboard(_ note: Notification) {
    guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
      let time = note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double
    else { return }
    let high = Over.scene?.screen.bounds.maxY ?? frame.minY
    withAnimation(Moves.by(.smooth(duration: max(0.2, time)))) {
      // (one of a sheet is the sheet's)
      desk.keyboard(stands: desk.sheet == nil ? max(0, high - frame.minY) : 0)
    }
  }
}

/// A finger from the left edge goes back.
private struct EdgeBack: View {
  let desk: Desk
  var body: some View {
    Color.clear.frame(width: 18).contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 12).onEnded {
          if $0.translation.width > 70, abs($0.translation.height) < 90 { desk.back() }
        }
      )
      .accessibilityHidden(true)
      .ignoresSafeArea()
  }
}

/// What is on the iPhone can't be opened: its disk is full, say, or a newer version of the app wrote it.
private struct BrokenPage: View {
  let desk: Desk
  @State private var tries = false
  var body: some View {
    let waiting = desk.planner.isTooOld
    VStack(spacing: 10) {
      Text(waiting == nil ? "This page hit a problem" : "This app is older than your planner here")
        .font(.system(.title2, weight: .semibold))
        .accessibilityAddTraits(.isHeader)
      Text(about(waiting)).font(.subheadline).foregroundStyle(Hue.label)
      Group {
        if waiting == nil {
          Key("Try again", .main, waits: tries) {
            tries = true
            Task {
              await desk.planner.opened()
              tries = false
            }
          }
        } else {
          Key("Install the newer one", .main) { Updates.shared.install() }
          Key("Go on without it") {
            do { try desk.planner.startAnew() } catch {
              desk.say("That did not work.", "Try it once more.")
            }
          }
        }
      }
      .frame(maxWidth: 260).padding(.top, 8)
    }
    .multilineTextAlignment(.center)
    .fixedSize(horizontal: false, vertical: true)
    .foregroundStyle(Hue.text)
    .skyShade()
    .padding(.horizontal, 24)
    .frame(maxHeight: .infinity)
    .onAppear { desk.sky.go(.broken) }
    .onDisappear { desk.sky.go(desk.spot) }
    .accessibilityIdentifier("broken")
  }
  private func about(_ waiting: Int?) -> String {
    guard let waiting else {
      return
        "What is on this iPhone can’t be read just now. Its disk may be full. Everything that was sent is safe on your server."
    }
    let kept =
      waiting == 0
      ? ""
      : waiting == 1
        ? " 1 change in it has not been sent yet. It is kept, and comes back with the newer one."
        : " \(waiting) changes in it have not been sent yet. They are kept, and come back with the newer one."
    return "A newer version of Stellar wrote what is on this iPhone." + kept
  }
}

/// A link to something that was deleted.
private struct GonePage: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    VStack(spacing: 10) {
      Text("There is nothing here").font(.system(.title2, weight: .semibold))
        .accessibilityAddTraits(.isHeader)
      Text("What this led to was deleted meanwhile. Everything else is where you left it.")
        .font(.subheadline).foregroundStyle(Hue.label)
      Key("Go home", .main) { desk.open(.universe) }.frame(maxWidth: 220).padding(.top, 12)
    }
    .multilineTextAlignment(.center)
    .foregroundStyle(Hue.text)
    .skyShade()
    .padding(.horizontal, 24)
    .padding(.top, 280)
  }
}

/// All there is once whoever owns the app shares it with somebody no longer.
private struct ClosedPage: View {
  let by: String
  var body: some View {
    VStack(spacing: 8) {
      Text("This app is closed.").font(.system(.title2, weight: .semibold))
      Text(by.isEmpty ? "It is not shared with you any more." : "\(by) does not share it any more.")
        .foregroundStyle(Hue.label)
    }
    .foregroundStyle(Hue.text)
    .padding(24)
    .accessibilityIdentifier("closed")
  }
}
