import Foundation

// The timer's steps (packages/shared/src/timer.ts, and `sp__timer_apply` in the database), line for line.

extension FocusSettings {
  /// In milliseconds.
  public func length(_ phase: Phase) -> Int64 {
    let minutes =
      switch phase {
      case .focus: focus
      case .shortBreak: shortBreak
      case .longBreak: longBreak
      }
    return Int64(minutes) * 60_000
  }
  func starts(_ phase: Phase) -> Bool { phase == .focus ? startsFocus : startsBreaks }

  /// After a long break the rounds begin again.
  public func next(after phase: Phase, round: Int) -> (phase: Phase, round: Int) {
    switch phase {
    case .focus: (round % max(1, rounds) == 0 ? .longBreak : .shortBreak, round)
    case .longBreak: (.focus, 1)
    case .shortBreak: (.focus, round + 1)
    }
  }
}

extension FocusTimer {
  public enum No: Error, Equatable, Sendable {
    /// Another device was first: the timer is another by now.
    case another
    case impossible
    case notDue
  }

  /// What is left of the phase, in milliseconds; its whole length before it begins.
  public func left(at now: Moment, _ settings: FocusSettings) -> Int64 {
    if status == .running, let endsAt { return max(0, endsAt - now) }
    if status == .paused, let left { return max(0, left) }
    return settings.length(phase)
  }
  /// How much of the phase is left, 1 to 0: the lit part of the corona.
  public func shareLeft(at now: Moment, _ settings: FocusSettings) -> Double {
    let whole = status == .running || status == .paused ? total ?? 0 : settings.length(phase)
    return whole > 0 ? Progress.clamp(Double(left(at: now, settings)) / Double(whole)) : 0
  }
  /// A focus phase runs or is paused: the sites of its list are closed.
  public var blocks: Bool { phase == .focus && (status == .running || status == .paused) }
  public func isDue(at now: Moment) -> Bool {
    status == .running && endsAt.map { now >= $0 } ?? false
  }
  /// What its keys offer.
  public var offers: [Action] {
    switch status {
    case .idle: [.start]
    case .running: [.pause, .skip, .end]
    case .paused: [.resume, .skip, .end]
    case .awaiting: [.start, .skip, .end]
    }
  }

  private func record(_ now: Moment) -> FocusSession? {
    guard status == .running || status == .paused else { return nil }
    let total = total ?? 0
    let rest = status == .running ? max(0, (endsAt ?? now) - now) : max(0, left ?? 0)
    return FocusSession(
      startedAt: startedAt ?? now, endedAt: now, phase: phase, planned: Self.seconds(total),
      actual: Self.seconds(min(total, max(0, total - rest))), isComplete: false, round: round)
  }
  private static func seconds(_ ms: Int64) -> Int { Int((ms + 500) / 1000) }

  private func begun(_ phase: Phase, _ round: Int, _ at: Moment, _ settings: FocusSettings)
    -> FocusTimer
  {
    var it = self
    it.status = .running
    it.phase = phase
    it.round = round
    it.startedAt = at
    it.total = settings.length(phase)
    it.endsAt = at + settings.length(phase)
    it.left = nil
    return it
  }
  private func cleared(_ status: Status, _ phase: Phase, _ round: Int) -> FocusTimer {
    var it = self
    it.status = status
    it.phase = phase
    it.round = round
    it.startedAt = nil
    it.endsAt = nil
    it.left = nil
    it.total = nil
    return it
  }

  /// The timer after it, and the phase that ended with it.
  public func applying(
    _ action: Action, seen: Int64, at now: Moment, _ settings: FocusSettings,
    session: () -> String = Ident.make
  ) throws(No) -> (timer: FocusTimer, over: FocusSession?) {
    guard seen == version else { throw .another }
    var next = self
    var over: FocusSession?
    switch action {
    case .start:
      switch status {
      case .idle:
        next.session = session()
        next = next.begun(.focus, 1, now, settings)
      case .awaiting: next = begun(phase, round, now, settings)
      case .running, .paused: throw .impossible
      }
    case .pause:
      guard status == .running, let endsAt else { throw .impossible }
      next.status = .paused
      next.left = max(0, endsAt - now)
      next.endsAt = nil
    case .resume:
      guard status == .paused, let left else { throw .impossible }
      next.status = .running
      next.endsAt = now + left
      next.left = nil
    case .skip:
      guard status != .idle else { throw .impossible }
      over = record(now)
      let (phase, round) = settings.next(after: phase, round: round)
      next =
        settings.starts(phase)
        ? begun(phase, round, now, settings) : cleared(.awaiting, phase, round)
    case .end:
      guard status != .idle else { throw .impossible }
      over = record(now)
      next = cleared(.idle, .focus, 1)
      next.session = nil
    case .advance:
      guard status == .running, let ended = endsAt else { throw .impossible }
      guard now >= ended else { throw .notDue }
      let whole = total ?? 0
      over = FocusSession(
        startedAt: startedAt ?? ended + -whole, endedAt: ended, phase: phase,
        planned: Self.seconds(whole), actual: Self.seconds(whole), isComplete: true, round: round)
      next.lastPhase = phase
      next.lastAt = ended
      let (phase, round) = settings.next(after: phase, round: round)
      // (at most 10 s late, the next one begins where this one ended)
      next =
        settings.starts(phase)
        ? next.begun(phase, round, now - ended <= 10_000 ? ended : now, settings)
        : next.cleared(.awaiting, phase, round)
    }
    next.version = version + 1
    return (next, over)
  }
}
