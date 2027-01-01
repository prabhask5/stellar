import Core
import Foundation
import Standards
import WidgetKit

/// What is seen of Stellar while it is not open: what its widgets read, and the timer's Live Activity.
@MainActor final class Outsider {
  private let desk: Desk
  private var writing: Task<Void, Never>?
  private var written: Glance?
  private var timer: FocusActivityAttributes.ContentState?

  init(desk: Desk) {
    self.desk = desk
    Task {
      for await _ in NotificationCenter.default.notifications(named: Outdoors.changed).map({ _ in })
      { await desk.planner.refresh() }
    }
  }

  /// After each change, once for many. The timer is not kept waiting.
  func changed() {
    showsTimer()
    guard writing == nil else { return }
    writing = Task {
      try? await Task.sleep(for: .milliseconds(500))
      writing = nil
      write()
    }
  }
  func write() {
    let planner = desk.planner
    guard planner.account != nil else {
      guard written != nil || Standards.shared.data(for: Outdoors.glance) != nil else { return }
      written = nil
      Standards.shared.set(nil, for: Outdoors.glance)
      return WidgetCenter.shared.reloadAllTimelines()
    }
    guard planner.isRead else { return }
    let now = planner.contents.glance(planner.now, isLocked: desk.lock.isOn)
    guard now != written else { return }
    written = now
    Standards.shared.set(now, for: Outdoors.glance)
    WidgetCenter.shared.reloadAllTimelines()
  }

  private func showsTimer() {
    guard desk.planner.isRead else { return }
    let isHere = desk.choices.showsTimer && desk.planner.account != nil
    var state = FocusActivityAttributes.ContentState(desk.planner.contents.timerState())
    if !isHere { state.status = "idle" }
    guard state != timer else { return }
    timer = state
    desk.ringer.ringsByItself(of: desk.planner.contents)
    Task { await Activities.shows(state) }
  }
}
