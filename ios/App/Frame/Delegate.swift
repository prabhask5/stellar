import BackgroundTasks
import Core
import UIKit
import UserNotifications

/// What iOS tells an app and not a view: the icon that is held, notifications and their keys, and the next refresh.
final class Delegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  nonisolated static let refresh = (Bundle.main.bundleIdentifier ?? "stellar") + ".refresh"

  static func askForRefresh() {
    let ask = BGAppRefreshTaskRequest(identifier: refresh)
    ask.earliestBeginDate = Date().addingTimeInterval(20 * 60)
    Task { try? await BGTaskScheduler.shared.submitTaskRequest(ask) }
  }

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    application.shortcutItems = [
      item("New task", Doorway.newTask.absoluteString, "plus"),
      item("Start focus", "start", "timer"),
    ]
    let center = UNUserNotificationCenter.current()
    center.delegate = self
    center.setNotificationCategories([
      UNNotificationCategory(
        identifier: "focus-phase",
        actions: [
          UNNotificationAction(identifier: "start", title: "Start"),
          UNNotificationAction(identifier: "skip", title: "Skip"),
        ], intentIdentifiers: [])
    ])
    return true
  }
  private func item(_ name: String, _ type: String, _ sign: String) -> UIApplicationShortcutItem {
    UIApplicationShortcutItem(
      type: type, localizedTitle: name, localizedSubtitle: nil,
      icon: UIApplicationShortcutIcon(systemImageName: sign))
  }
  func application(
    _ application: UIApplication, configurationForConnecting session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let scene = UISceneConfiguration(name: nil, sessionRole: session.role)
    scene.delegateClass = SceneDelegate.self
    if let pressed = options.shortcutItem { SceneDelegate.does(pressed.type) }
    return scene
  }

  func application(
    _ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data
  ) { Stellar.shared.desk.ringer.gets(token) }
  func application(
    _ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error
  ) { Stellar.shared.desk.ringer.gets(nil) }

  /// While Stellar is open the island has said it already; only the test is shown.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    notification.request.content.title.hasPrefix("Focus")
      || notification.request.content.title.hasPrefix("Break") ? [] : [.banner, .sound]
  }
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
  ) async {
    let action = response.actionIdentifier
    guard action != UNNotificationDismissActionIdentifier else { return }
    await Self.does(action)
  }
  @MainActor private static func does(_ action: String) async {
    let desk = Stellar.shared.desk
    switch action {
    case "start", "skip":
      await desk.planner.opened()
      await desk.planner.refresh()
      desk.planner.timer(action == "start" ? .start : .skip)
      await desk.planner.settled()
      for _ in 0..<20 where desk.planner.waiting > 0 { try? await Task.sleep(for: .seconds(1)) }
    default: desk.open(.focus)
    }
  }
}

final class SceneDelegate: NSObject, UIWindowSceneDelegate {
  func windowScene(
    _ scene: UIWindowScene, performActionFor item: UIApplicationShortcutItem
  ) async -> Bool {
    Self.does(item.type)
    return true
  }
  static func does(_ type: String) {
    if type == "start" {
      Doorway.leave(Doorway.focus)
      Task { try? await Outdoors.timer(.start) }
    } else if let to = URL(string: type) {
      Doorway.leave(to)
    }
  }
}
