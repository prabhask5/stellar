import Foundation
import Observation
import Standards
import SwiftUI

/// The one sky behind everything. What the app tells it is here; how it is drawn is in `SkyEngine` (what is where
/// at a moment) and `SkyPrinter` (Metal).
@Observable final class Sky {
  enum Spot: String, CaseIterable, Sendable {
    case universe, tasks, open, goals, routines, focus, settings, lock, connect, watch, broken
  }
  enum Reach: String, CaseIterable, Sendable { case galaxy, neighbours, everything }

  struct Planet: Identifiable, Equatable, Sendable {
    var id: String
    /// 0 to 1.
    var weight: Double
    var isLate: Bool
  }
  struct Device: Identifiable, Equatable, Sendable {
    var id: String
    var star: Int
    var isHere: Bool
    var isThis: Bool
  }
  struct Timer: Equatable, Sendable {
    enum Phase: Sendable { case focus, short, long }
    enum State: Sendable { case ready, running, paused }
    var phase = Phase.focus
    var state = State.ready
    /// What is left of the phase, from 1 to 0.
    var left = 1.0
  }
  enum Event: Equatable, Sendable {
    case born(String?)
    case done(String?, weight: Double = 0.5)
    case undone(String?)
    case deleted(String?)
    case moved(Int)
    case cleared
    case step(Int)
    case goal, routine, day, glint
    case focus, paused, resumed
    case phaseOver(wasFocus: Bool)
    case ended
    case arrived
    case joined(String)
    case nuclear, lights, recognised, refused
  }

  // MARK: what the app reads

  /// The page is to be seen: false while the opening has the screen.
  private(set) var showsPage = false
  /// Two galaxies collide, and the page steps aside.
  private(set) var isWatching = false
  /// Counts up when a goal's planet is to swell.
  private(set) var swells = 0
  /// How far out Universe looks.
  var reach = Reach.galaxy {
    didSet { if reach != oldValue, spot == .universe { fly(.universe, seconds: 1.7, now: false) } }
  }
  private(set) var spot = Spot.universe
  /// On which side of the page before the new one is.
  @ObservationIgnored private(set) var side = HorizontalEdge.trailing

  // MARK: what the app tells it

  @ObservationIgnored var scroll = 0.0 {
    didSet {
      engine.scroll = Float(scroll)
      wake()
    }
  }
  @ObservationIgnored var planets: [Planet] = [] {
    didSet {
      guard planets != oldValue else { return }
      engine.planets(
        planets.map { ($0.id, Float($0.weight), $0.isLate) }, at: isStill || !hasPlanets)
      hasPlanets = true
      wake()
    }
  }
  @ObservationIgnored private var hasPlanets = false
  @ObservationIgnored var sunlight = 0 {
    didSet {
      engine.sunlight = 1 + 0.2 * Float(min(sunlight, 6))
      wake()
    }
  }
  @ObservationIgnored var days: [Double] = [] {
    didSet {
      engine.days = days.map(Float.init)
      wake()
    }
  }
  @ObservationIgnored var devices: [Device] = [] {
    didSet {
      engine.stars = devices.prefix(12).map { d in
        let was = engine.stars.first { $0.id == d.id }
        return SkyEngine.Star(
          id: d.id, number: max(0, d.star), isHere: d.isHere,
          level: was?.level ?? (d.isHere ? 1 : 0.3), flare: was?.flare ?? 0,
          from: was?.from ?? (oldValue.isEmpty ? 0 : engine.clock))
      }
      wake()
    }
  }
  @ObservationIgnored var timer = Timer() {
    didSet { if timer != oldValue { tellTimer(was: oldValue) } }
  }
  /// The middle of the clock on the screen, as it is with the page not scrolled.
  @ObservationIgnored var clockAt = CGPoint(x: 201, y: 336) {
    didSet {
      engine.moon.x = Float(clockAt.x)
      engine.moon.y = Float(clockAt.y)
      wake()
    }
  }
  @ObservationIgnored var hasNeighbours = true {
    didSet {
      engine.hasNeighbours = hasNeighbours
      wake()
    }
  }
  /// How many digits stand on the lock, 0 to 1.
  @ObservationIgnored var nears = 0.0 {
    didSet {
      engine.nearer = Float(log(1 - 0.17 * min(1, max(0, nears))))
      wake()
    }
  }
  /// How richly it is drawn. `auto` takes what this iPhone keeps up with.
  enum Quality: Sendable {
    case auto, high, balanced, low
    /// Of `SkyPrinter.scale`.
    var level: Int? {
      switch self {
      case .auto: nil
      case .high: 0
      case .balanced: 1
      case .low: 2
      }
    }
  }
  @ObservationIgnored var quality = Quality.auto { didSet { if quality != oldValue { wake() } } }
  /// Something opaque covers it, or the app is not in front.
  @ObservationIgnored var isPaused = false { didSet { wake() } }
  /// The timer has the screen for itself: half as many pictures.
  @ObservationIgnored var isCalm = false { didSet { wake() } }
  /// Reduce Motion, or a picture is taken.
  var isStill: Bool { Standards.still || UIAccessibility.isReduceMotionEnabled }

  // MARK: what lies over the page

  struct Spark: Identifiable {
    let id: Int
    var from: CGPoint
    var to: CGPoint
    var colour: V3
    var began: Date
  }
  struct Ring: Identifiable {
    let id: Int
    var at: CGPoint
    var strength: Double
    var colour: V3
    var began: Date
  }
  private(set) var sparks: [Spark] = []
  private(set) var rings: [Ring] = []
  @ObservationIgnored private var number = 0

  @ObservationIgnored let engine = SkyEngine()
  /// Set by the view: it draws again if it had stopped.
  @ObservationIgnored var wakes: (() -> Void)?
  @ObservationIgnored var size = CGSize(width: 402, height: 874)
  @ObservationIgnored private var watching: Task<Void, Never>?
  @ObservationIgnored private var lastStep = Date.distantPast
  @ObservationIgnored private var filmIsOver: (() -> Void)?
  @ObservationIgnored private var heard: Float = -1

  init() {
    if isStill {
      showsPage = true
      engine.isStill = true
    } else {
      engine.film = 0
    }
    engine.hit = { [weak self] k in self?.passes(k) }
  }

  func wake() { wakes?() }

  // MARK: where one looks from

  func go(_ to: Spot, now: Bool = false) {
    if to == spot, !now { return }
    let all = Spot.allCases
    side = (all.firstIndex(of: to) ?? 0) >= (all.firstIndex(of: spot) ?? 0) ? .trailing : .leading
    spot = to
    if isWatching { stopWatching() }
    if to == .connect { engine.darken() } else { engine.lightsOn(isStill: true) }
    fly(to, seconds: to == .watch ? 1.7 : 0.9, now: now)
  }
  private func fly(_ to: Spot, seconds: Float, now: Bool) {
    engine.isStill = isStill
    engine.go(place(to), seconds: seconds, now: now || isStill)
    wake()
  }
  private func place(_ to: Spot) -> SkyEngine.Spot {
    switch to {
    case .universe:
      switch reach {
      case .galaxy: .universe
      case .neighbours: .neighbours
      case .everything: .everything
      }
    case .tasks: .tasks
    case .open: .open
    case .goals: .goals
    case .routines: .routines
    case .focus: .focus
    case .settings: .settings
    case .lock: .lock
    case .connect: .connect
    case .watch: .watch
    case .broken: .broken
    }
  }

  func turn(by way: CGSize) {
    engine.isHeld = true
    engine.hand.x -= Float(way.width) * 0.008
    engine.hand.y += Float(way.height) * 0.005
    wake()
  }
  func letGo(speed: CGSize) {
    engine.isHeld = false
    engine.handSpeed = isStill ? 0 : Float(max(-6, min(6, -speed.width * 0.008)))
    wake()
  }
  @ObservationIgnored private var zoomed: Float?
  /// `magnification` since the two fingers came.
  func zoom(_ magnification: Double) {
    let from = zoomed ?? engine.hand.z
    zoomed = from
    engine.hand.z = max(-log(3), min(log(2.6), from - log(Float(max(0.05, magnification)))))
    wake()
  }
  /// Further out than half as large, or back in again: the next reach.
  func zoomEnded() {
    zoomed = nil
    let out = engine.hand.z
    let all = Reach.allCases
    let at = all.firstIndex(of: reach) ?? 0
    if out > log(1.7), at < 2 {
      reach = all[at + 1]
    } else if out < -log(1.7), at > 0 {
      reach = all[at - 1]
    }
  }
  func home() {
    Haptics.shared.play(.tick)
    fly(.universe, seconds: 0.9, now: false)
  }

  /// Which planet of the day was touched.
  func planet(at point: CGPoint) -> String? {
    var best: (id: String, far: Double)?
    for b in engine.bodies where b.until == .infinity && b.seen.z > 0 {
      let far = hypot(Double(b.seen.x) - point.x, Double(b.seen.y) - point.y)
      if far < max(30, Double(b.seen.z) + 12), far < best?.far ?? .infinity { best = (b.id, far) }
    }
    return best?.id
  }
  /// Where a planet stands on the screen, in points.
  func place(of id: String) -> CGPoint? {
    engine.bodies.first { $0.id == id && $0.seen.z > 0 }.map {
      CGPoint(x: Double($0.seen.x), y: Double($0.seen.y))
    }
  }

  // MARK: the timer

  private func tellTimer(was: Timer) {
    engine.left = Float(min(1, max(0, timer.state == .ready ? 1 : timer.left)))
    let isBreak = timer.phase != .focus
    engine.bite =
      switch timer.state {
      case .ready: [-0.17, 0.15]
      case .paused: [0.2, 0.15]
      case .running: isBreak ? [0.3, 0.38] : [0, 0]
      }
    engine.corona =
      switch timer.state {
      case .ready: 0.5
      case .paused: 0.55
      case .running: 1.15
      }
    engine.coronaColour =
      switch timer.phase {
      case .focus: Glow.light(0xFFCF80)
      case .short: Glow.light(0xB9ADFF)
      case .long: Glow.light(0xA3D3FF)
      }
    if timer.state != was.state {
      engine.eclipseSpeed =
        timer.state == .running
        ? (was.state == .paused ? 5 : 2.8) : timer.state == .paused ? 5 : 3.4
    }
    wake()
  }

  // MARK: the opening

  func open(done: @escaping () -> Void) {
    filmIsOver = done
    heard = -1
    guard !isStill, engine.film != nil else { return endFilm() }
    wake()
  }
  /// A touch ends it.
  func endFilm() {
    engine.film = nil
    if !showsPage { showsPage = true }
    let over = filmIsOver
    filmIsOver = nil
    over?()
    wake()
  }

  // MARK: a frame

  /// Called before each picture.
  func move(_ seconds: Double) {
    if let ms = engine.film {
      guard filmIsOver != nil else { return }
      let to = ms + Float(min(seconds, 0.05) * 1000)
      if heard < 0 { feel(.tick, .spark) }
      if heard < Film.burst, to >= Film.burst { feel(.thud, .burst) }
      heard = to
      engine.film = min(to, Film.length)
      if to >= Film.page, !showsPage { showsPage = true }
      // (Not while the picture is being drawn.)
      if to >= Film.length { Task { endFilm() } }
    }
    engine.isStill = isStill
    engine.calmTo = isWatching || engine.film != nil ? 1 : 0.28
    engine.move(seconds)
  }
  /// How many pictures a second, or 0 when nothing moves.
  var rate: Int {
    if isPaused { return 0 }
    if isStill { return engine.isPlaying ? 30 : 0 }
    if engine.film != nil || engine.isHeld || engine.isFlying { return 120 }
    if ProcessInfo.processInfo.isLowPowerModeEnabled { return 30 }
    return isCalm && !engine.isPlaying ? 30 : 60
  }

  // MARK: what happens

  private func feel(_ haptic: Haptics.Feel?, _ sound: Sound? = nil) {
    if let haptic { Haptics.shared.play(haptic) }
    if let sound { Sounds.shared.play(sound) }
  }
  private func after(_ seconds: Double, _ then: @escaping () -> Void) {
    Task {
      try? await Task.sleep(for: .seconds(seconds))
      then()
    }
  }
  /// Where something happens that has no planet of its own, and how large.
  private var here: (at: V3?, scale: Float) {
    switch spot {
    case .universe, .watch, .lock, .connect: (nil, 1)
    case .focus: (nil, 0.34)
    default: (SkyEngine.pose(place(spot)).target, 0.34)
    }
  }
  private var middle: CGPoint {
    CGPoint(x: size.width / 2, y: size.height * (spot == .universe ? 0.33 : 0.17))
  }
  private func fire(
    _ kind: SkyEngine.Happening, _ at: (at: V3?, scale: Float)? = nil, times: Float = 1,
    big: Float = 1, number: Int? = nil, colour: V3 = Glow.cream
  ) {
    let h = at ?? here
    guard !Standards.still else { return }
    if isStill {
      // a glow at its place, and no more
      engine.fire(.glow, at: h.at, scale: h.scale, number: number, colour: colour)
    } else {
      engine.fire(
        kind, at: h.at, scale: h.scale * times, big: big, number: number, colour: colour)
    }
    wake()
  }

  /// The whole of it: the spark, the event when it arrives, the wave through the glass, sound and haptics. What
  /// another device did falls from that device's star, unheard.
  func play(_ event: Event, from: CGPoint? = nil, device: String? = nil) {
    let isOurs = device == nil
    func felt(_ haptic: Haptics.Feel?, _ sound: Sound? = nil) { if isOurs { feel(haptic, sound) } }
    var start = from
    var colour = Glow.gold
    if let device, let i = engine.stars.firstIndex(where: { $0.id == device }) {
      engine.stars[i].flare = 1
      colour = Glow.devices[engine.stars[i].number % 8]
      if let p = engine.star(device).map(engine.project), p.z > 0 {
        // (From the edge where its star is out of the picture.)
        start = CGPoint(
          x: min(size.width, max(0, Double(p.x))), y: min(size.height, max(0, Double(p.y))))
      }
    } else if device == nil, let i = devices.firstIndex(where: \.isThis), i < engine.stars.count {
      engine.stars[i].flare = 0.6
    }
    let onDay = spot == .tasks || spot == .open

    switch event {
    case .born(let id):
      felt(.tap, .born)
      let hasPlace = id != nil && onDay
      if let id, hasPlace, !isStill { engine.born(id, after: 0.9) }
      // (The list may follow in the same breath.)
      Task {
        let at = hasPlace ? id.flatMap(engine.place).map { ($0, Float(0.36)) } : nil
        fire(.born, at, colour: Glow.sky)
        if let start { spark(start, id.flatMap(place(of:)) ?? middle, colour) }
      }
      after(0.95) { felt(.thud) }

    case .done(let id, let weight):
      felt(.tap, .done)
      let w = Float(min(1, max(0, weight)))
      Task {
        let known = onDay ? id.flatMap(engine.place) : nil
        let to = known == nil ? middle : id.flatMap(place(of:)) ?? middle
        if let id { engine.ends(id, after: isStill ? 0 : 0.3) }
        if let start, !isStill {
          spark(start, to, colour)
          try? await Task.sleep(for: .milliseconds(300))
        }
        let now = id.flatMap(engine.place) ?? known
        if let id, now != nil { engine.push(from: id) }
        fire(.nova, now.map { ($0, 0.42) }, big: 0.7 + 0.9 * w)
        felt(.thud)
        wave(to, 0.8 + Double(w) * 0.5)
      }

    case .undone(let id):
      felt(.tap, .undo)
      if let id { engine.stays(id) }
      fire(.back)

    case .deleted(let id):
      felt(.thud, .del)
      let at = onDay ? id.flatMap(engine.place).map { ($0, Float(0.36)) } : nil
      fire(.eat, at, colour: Glow.ember)

    case .moved(let count):
      felt(.thud, .travel)
      fire(.comet, number: count)

    case .cleared:
      fire(.arms, (nil, 1))
      wave(CGPoint(x: size.width / 2, y: size.height * 0.34), 1.6)
      felt(.success, .day)

    case .step(let arm):
      felt(.tap, .step)
      guard Date().timeIntervalSince(lastStep) > 0.6 else { return }
      lastStep = Date()
      fire(.arm, number: arm, colour: Glow.rose)

    case .goal: watch(felt)

    case .routine:
      felt(.tap, .done)
      fire(.shoot, times: 0.6, colour: Glow.sea)
      if let start { spark(start, middle, colour) }

    case .day:
      fire(.meteor, times: 0.7, colour: Glow.sea)
      felt(.success, .day)
      wave(CGPoint(x: size.width * 0.82, y: size.height * 0.34), 1.8, Glow.light(0xA4E6C8))

    case .glint: fire(.glint)

    case .focus:
      felt(.rise, .total)
      fire(.gather, (nil, 1))
      after(0.7) { [self] in
        felt(.thud)
        guard !isStill else { return }
        fire(.out, (nil, 1), colour: Glow.sun)
        engine.flash = 0.03
        wave(clockAt, 1.6)
      }

    case .paused:
      felt(.tap, .pause)
      fire(.gather, (nil, 1))

    case .resumed:
      felt(.tap, .resume)
      fire(.out, (nil, 1), colour: Glow.sun)

    case .phaseOver(let wasFocus):
      felt(.success, .end)
      fire(wasFocus ? .shell : .out, (nil, 1), colour: Glow.lilac)
      wave(CGPoint(x: size.width / 2, y: size.height * 0.42), 1.8)
      if wasFocus, !isStill { after(0.7) { [self] in fire(.snow, (nil, 1)) } }

    case .ended:
      felt(.tap, .close)
      fire(.embers, (nil, 1), colour: Glow.ember)

    case .arrived:
      fire(.merge, (nil, 1))
      after(isStill ? 0 : 2.2) { [self] in
        felt(.success, .day)
        wave(CGPoint(x: size.width / 2, y: size.height * 0.34), 2)
      }

    case .joined(let id):
      let star = devices.first { $0.id == id }?.star ?? 0
      if let i = engine.stars.firstIndex(where: { $0.id == id }), !isStill {
        engine.stars[i].from = engine.clock
      }
      fire(.join, (nil, 1), number: max(0, star), colour: Glow.devices[max(0, star) % 8])

    case .nuclear:
      felt(.thud, .lock)
      fire(.gather, (nil, 1), colour: Glow.ember)
      wave(start ?? middle, 0.55, Glow.ember)

    case .lights:
      felt(.rise, .light)
      engine.lightsOn(isStill: isStill)
      guard !isStill else { return wake() }
      engine.boost = 1.2
      engine.wave(0, 0, Glow.sun, 0, 1.5, 1.9, 0.12, 2.4)
      after(0.3) { [self] in
        felt(.thud)
        engine.flash = 0.03
      }

    case .recognised:
      felt(.success, .back)
      after(isStill ? 0 : 0.3) { [self] in
        felt(.thud)
        // one flies through the glass
        if !isStill { engine.nearer = -0.5 }
      }

    case .refused:
      felt(.error, .wrong)
      fire(.embers, (nil, 1), colour: Glow.ember)
      engine.nearer = Float(log(5.9 / 5.4))
      after(0.42) { [self] in
        // (Not where one was let in meanwhile.)
        if engine.nearer > 0 { engine.nearer = 0 }
        wake()
      }
    }
    wake()
  }

  // MARK: two galaxies

  private func watch(_ felt: (Haptics.Feel?, Sound?) -> Void) {
    felt(.success, nil)
    guard !isStill else {
      swells += 1
      fire(.glint, (nil, 1), colour: Glow.gold)
      return felt(nil, .goal)
    }
    guard !isWatching else { return }
    engine.collide()
    isWatching = true
    engine.go(.watch, seconds: 1.7)
    watching?.cancel()
    watching = Task {
      try? await Task.sleep(for: .seconds(10.5))
      if !Task.isCancelled { stopWatching() }
    }
  }
  /// A touch: the page is back, and the sky goes on behind it.
  func stopWatching() {
    guard isWatching else { return }
    watching?.cancel()
    isWatching = false
    fly(spot, seconds: 0.9, now: false)
    swells += 1
  }
  private func passes(_ k: Float) {
    guard isWatching else { return }
    feel(.thud, k == 1 ? .goal : nil)
    // (Not while the picture is being drawn.)
    Task { wave(CGPoint(x: size.width / 2, y: size.height * 0.47), Double(k) * 2) }
  }

  // MARK: on the glass

  private func spark(_ from: CGPoint, _ to: CGPoint, _ colour: V3) {
    guard !isStill else { return }
    number += 1
    let id = number
    sparks.append(Spark(id: id, from: from, to: to, colour: colour, began: Date()))
    after(0.32) { [self] in sparks.removeAll { $0.id == id } }
  }
  private func wave(_ at: CGPoint, _ strength: Double, _ colour: V3 = Glow.light(0xFFE8BE)) {
    guard !isStill else { return }
    number += 1
    let id = number
    if rings.count > 3 { rings.removeFirst() }
    rings.append(Ring(id: id, at: at, strength: strength, colour: colour, began: Date()))
    after(0.92) { [self] in rings.removeAll { $0.id == id } }
  }
}
