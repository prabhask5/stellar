import Core
import Foundation
import Observation

/// What the planner has, as it stands in the sky, and what happens to it, as the sky plays it. The one place where
/// the two meet: nothing else plays what was done to the planner, so nothing is played twice.
@MainActor final class Heavens {
  private let desk: Desk

  init(desk: Desk) {
    self.desk = desk
    Task {
      for await _ in Observations({
        (desk.planner.contents, desk.choices.savesBattery, desk.isAlone)
      }) { self.stands() }
    }
    Task {
      for await all in desk.planner.happenings { for one in all { self.plays(one) } }
    }
    Task {
      // (the corona burns down)
      while !Task.isCancelled {
        self.burns()
        try? await Task.sleep(for: .seconds(1))
      }
    }
  }

  func stands() {
    let (sky, contents, now) = (desk.sky, desk.contents, desk.now)
    let picture = contents.sky(now)
    sky.planets = picture.planets.map { Sky.Planet(id: $0.id, weight: $0.mass, isLate: $0.isHot) }
    sky.sunlight = contents.numbers(desk.today).done
    sky.days = picture.month.filter { $0.day <= desk.today }.map { contents.share(on: $0.day) ?? 0 }
    let this = desk.planner.device
    sky.devices = contents.devicesInOrder.compactMap { it in
      it.star.map {
        Sky.Device(id: it.id, star: $0.number, isHere: it.isOnline == true, isThis: it.id == this)
      }
    }
    sky.hasNeighbours = contents.preferences.skyNeighbours
    sky.quality =
      desk.choices.savesBattery ? .low : Self.quality(contents.preferences.quality)
    sky.isCalm = desk.isAlone && desk.place == .focus
    burns()
  }

  private static func quality(_ it: Preferences.Quality) -> Sky.Quality {
    switch it {
    case .auto: .auto
    case .cinematic: .high
    case .balanced: .balanced
    case .minimal: .low
    }
  }

  private func burns() {
    let timer = desk.contents.timer
    let phase: Sky.Timer.Phase =
      switch timer.phase {
      case .focus: .focus
      case .shortBreak: .short
      case .longBreak: .long
      }
    let state: Sky.Timer.State =
      switch timer.status {
      case .idle, .awaiting: .ready
      case .running: .running
      case .paused: .paused
      }
    let new = Sky.Timer(
      phase: phase, state: state, left: timer.shareLeft(at: desk.now, desk.contents.focus))
    if desk.sky.timer != new { desk.sky.timer = new }
  }

  private func plays(_ it: SkyEvent) {
    let contents = desk.contents
    guard it.star == nil || contents.preferences.skyRemote else { return }
    let device = it.star.flatMap { star in
      contents.devices.values.first { $0.star == star }?.id
    }
    let from = it.star == nil ? desk.touched : nil
    desk.touched = nil
    guard let event = event(it, contents) else { return }
    desk.sky.play(event, from: from, device: device)
  }
  private func event(_ it: SkyEvent, _ contents: Contents) -> Sky.Event? {
    var todo: String?
    if case .todo(let id) = it.about { todo = id }
    switch it.kind {
    case .nova: return .done(todo ?? "", weight: it.strength)
    case .born: return .born(desk.sky.planets.contains { $0.id == todo } ? todo : nil)
    case .back: return .undone(todo ?? "")
    case .eat: return .deleted(todo ?? "")
    case .comet: return .moved(it.count)
    case .arm:
      guard case .goal(_, let list) = it.about else { return .step(0) }
      return .step(contents.goalListsInOrder.firstIndex { $0.id == list } ?? 0)
    case .arms: return .cleared
    case .shoot: return .routine
    case .meteor: return .day
    case .glint: return .glint
    case .gather: return contents.timer.status == .paused ? .paused : .focus
    case .out: return .resumed
    case .shell: return .phaseOver(wasFocus: true)
    // (the break's snow falls out of the phase that ended)
    case .snow: return nil
    case .embers: return it.about == .timer ? .ended : .nuclear
    case .merge: return .arrived
    case .join:
      guard case .device(let id) = it.about else { return nil }
      return .joined(id)
    case .collide: return contents.preferences.skyAside ? .goal : .glint
    }
  }
}
