import SwiftUI

/// The window over everything, sheets too: the lock, a question, and what comes out of the Dynamic Island. It takes
/// touches only where something of it is.
@MainActor final class Over {
  static let shared = Over()
  private var window: PassingWindow?

  static var scene: UIWindowScene? {
    UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
  }

  func stands(over desk: Desk) {
    guard let scene = Self.scene else { return }
    let window = PassingWindow(windowScene: scene)
    window.desk = desk
    window.windowLevel = .statusBar - 1
    window.overrideUserInterfaceStyle = .dark
    let host = UIHostingController(rootView: OverView(desk: desk))
    host.view.backgroundColor = .clear
    window.rootViewController = host
    window.isHidden = false
    self.window = window
  }

  /// A keyboard of its own types into the lock, and into nothing under it.
  func takesKeys(_ takes: Bool) {
    if takes {
      window?.makeKey()
    } else {
      Self.scene?.windows.first { !($0 is PassingWindow) }?.makeKey()
    }
  }

  /// What lies over the page is hidden with it, and stays as it is: nothing that was typed is lost.
  static func hidesSheets(_ hides: Bool) {
    guard let scene else { return }
    for window in scene.windows where !(window is PassingWindow) {
      var over = window.rootViewController?.presentedViewController
      while let one = over {
        one.presentationController?.containerView?.isHidden = hides
        over = one.presentedViewController
      }
      if hides { window.endEditing(true) }
    }
  }
}

private final class PassingWindow: UIWindow {
  weak var desk: Desk?
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    guard let desk else { return nil }
    let all = desk.lock.isLocked || desk.question != nil || desk.proof != nil
    guard all || desk.islandAt.contains(point) else { return nil }
    return super.hitTest(point, with: event)
  }
}

private struct OverView: View {
  let desk: Desk
  var body: some View {
    GeometryReader { room in
      ZStack {
        // (a passcode that is being looked at goes on under the lock: it is hidden, and never begun anew)
        FromBelow(desk: desk)
          .opacity(desk.isHidden ? 0 : 1).disabled(desk.isHidden)
          .accessibilityHidden(desk.isHidden)
        if desk.lock.isLocked { LockPage(desk: desk).transition(.opacity) }
        IslandView(
          island: desk.island, top: room.safeAreaInsets.top, isLocked: desk.isHidden
        ) { desk.islandAt = $0 }
      }
    }
    .onChange(of: desk.lock.isLocked || desk.proof != nil, initial: true) { _, takes in
      Over.shared.takesKeys(takes)
    }
    .environment(desk)
    .preferredColorScheme(.dark)
    .tint(Hue.gold)
  }
}
