import Foundation

/// One point of light of an event: where and how large, its colour and how bright.
nonisolated struct SkyPoint {
  var place: V4
  var colour: V4
}

/// Everything the graphics card is told once a frame. The same in Sky.metal, field by field.
nonisolated struct SkyFrame {
  var view = M4()
  var lens = M4()
  /// Where the middle of the lens stands, the time the galaxy turned, pixels at distance 1.
  var screen = V4()
  /// How fast one flies, how much of the disk shows, how far it is wound out, the picture's scale.
  var way = V4()
  var wave0 = V4(), wave1 = V4(), wave2 = V4(), wave3 = V4()
  var tint0 = V4(1, 1, 1, 1), tint1 = V4(1, 1, 1, 1), tint2 = V4(1, 1, 1, 1), tint3 = V4(1, 1, 1, 1)
  var right = V4(), up = V4(), back = V4()
  /// The lens' two tangents, how much gas, the time.
  var gas = V4()
  /// The heart: where (shares of the picture), how wide in pixels, how bright.
  var core = V4()
  /// Exposure, glow, light of the whole picture, how much of the launch picture still stands.
  var look = V4()
  /// The moon: middle and radius in pixels, whether it is there.
  var moon = V4()
  /// The sun behind it: where, what is left of the phase, how bright its corona is.
  var sun = V4()
  var corona = V4()
  var size = V4()
  /// A collision: 0 none, 1 falling, 2 landing; seconds since it began to land, the turn at that moment, new stars.
  var fall = V4()
}

/// A planet of the day, traced in one square.
nonisolated struct SkyBody {
  /// Middle and half sides, in the lens' units.
  var box: V4
  var light: V4
  var middle: V4
  var dark: V4
  /// Where its sun is.
  var sun: V4
  /// Radius in its square, kind, seed, time.
  var how: V4
  /// Moons, heat, how much it is there, ring.
  var more: V4
}

/// What one layer of stars needs beside the frame.
nonisolated struct SkyLayer {
  /// Light, dust, how near a star fades, whether it has one colour.
  var light: V4
  var tint: V4
  var at = V4(0, 0, 0, 1)
  /// Smallest and largest in pixels, whether this layer falls in a collision.
  var size: V4
}

/// The mark of the icon, in three dimensions.
nonisolated struct SkyMark {
  var star = M4()
  var ring = M4()
  var moon = M4()
  var small = M4()
  var drawn: Float = 0
  var gain: Float = 1
  var hasMoons = false
}

/// The sky at a moment: where one looks from, what happens, and what is drawn. Nothing in it needs a phone.
nonisolated final class SkyEngine {
  enum Spot: String, CaseIterable, Sendable {
    case universe, neighbours, everything, tasks, open, goals, routines, focus, settings, lock
    case connect, watch, broken
  }

  /// Turn, tilt, ln distance, what it looks at, where that stands on the screen, exposure.
  struct Pose: Equatable {
    var a: V4
    var b: V4
    var exposure: Float
    init(
      _ turn: Float, _ tilt: Float, _ far: Float, _ x: Float, _ y: Float, _ exposure: Float,
      at: V3 = V3()
    ) {
      a = V4(turn, tilt, log(far), at.x)
      b = V4(at.y, at.z, x, y)
      self.exposure = exposure
    }
    var target: V3 { V3(a.w, b.x, b.y) }
  }

  static let field: Float = 0.9
  private static let tangent = tan(field / 2)
  private static func fill(_ f: Float) -> Float { 2 / (f * 2 * tangent * 0.46) }
  private static func inArm(_ a: Float, _ more: Float, _ height: Float) -> V3 {
    let at = Galaxy.arm(a) + more
    return V3(a * cos(at), height, a * sin(at))
  }
  static let daySun = inArm(0.62, 0.02, 0)
  static let goalPlace = inArm(0.86, .pi, 0.05)
  static let month = inArm(0.72, .pi - 0.1, 0.1)
  private static let poses: [Spot: Pose] = [
    .universe: Pose(0.6, 0.61, fill(1.22), 0.5, 0.34, 1),
    .neighbours: Pose(0.75, 0.42, fill(0.4), 0.5, 0.36, 1.05),
    .everything: Pose(0.95, 0.5, fill(0.1), 0.5, 0.38, 1.15),
    .tasks: Pose(1.75, 0.3, 1.1, 0.72, 0.2, 0.85, at: daySun),
    .open: Pose(2, 0.72, 0.86, 0.5, 0.42, 0.9, at: daySun),
    .goals: Pose(-1.1, 0.2, 1.15, 0.72, 0.13, 0.85, at: goalPlace),
    .routines: Pose(2.9, 0.5, 1.05, 0.68, 0.12, 0.85, at: month),
    .focus: Pose(0.7, 0.16, 0.95, 0.5, 0.385, 0.72),
    .settings: Pose(0.35, 0.07, 3.1, 0.72, 0.11, 0.8),
    .lock: Pose(0.2, 0.85, 5.4, 0.5, 0.21, 0.95),
    .connect: Pose(0.1, 0.72, 4.2, 0.5, 0.28, 1),
    .watch: Pose(0.9, 0.7, 5, 0.5, 0.47, 1.05),
    .broken: Pose(0.9, 0.32, 0.62, 0.5, 0.3, 0.95, at: V3(0.95, 0.62, -0.2)),
  ]
  static func pose(_ spot: Spot) -> Pose { poses[spot] ?? Pose(0.6, 0.61, 3.7, 0.5, 0.34, 1) }

  // MARK: where one looks from

  private(set) var spot = Spot.universe
  private var now = pose(.universe)
  private var goal = pose(.universe)
  private var speedA = V4(), speedB = V4()
  private var speedE: Float = 0
  private var hurry: Float = 5.8
  private var warp: Float = 0
  /// What the hand adds: turn, tilt, ln distance.
  var hand = V3()
  var handSpeed: Float = 0
  var isHeld = false
  var scroll: Float = 0
  /// Seconds of this sky, and how far the galaxy has turned.
  private(set) var clock: Double = 31
  private(set) var turned: Double = 31
  private var spin: Float = 1
  var isStill = false
  /// The galaxy's distance on the lock, added to ln distance.
  var nearer: Float = 0
  private var nearerNow: Float = 0

  func go(_ to: Spot, seconds: Float = 0.9, now isNow: Bool = false) {
    spot = to
    var p = Self.pose(to)
    p.a.x += ((now.a.x + hand.x - p.a.x) / Ease.turn).rounded() * Ease.turn
    // what the hand had turned is kept as where one comes from
    now.a.x += hand.x
    now.a.y = max(-1.45, min(1.45, now.a.y + hand.y))
    now.a.z += hand.z
    hand = V3()
    handSpeed = 0
    goal = p
    hurry = 5.2 / max(0.1, seconds)
    if isNow {
      now = p
      speedA = V4()
      speedB = V4()
      speedE = 0
      system = to == .tasks || to == .open ? 1 : 0
      chain = to == .routines ? 1 : 0
      eclipse = to == .focus ? 1 : 0
    }
  }

  /// Whether the camera still flies.
  var isFlying: Bool {
    let a = goal.a - now.a
    let b = goal.b - now.b
    return (a * a).sum() + (b * b).sum() > 0.000_02 || (speedA * speedA).sum() > 0.000_5
      || abs(handSpeed) > 0.05
  }

  // MARK: what is there

  struct Body {
    var id: String
    var orbit: Float
    var at: Float
    var fast: Float
    var lean: Float
    var size: Float
    var hue: Int
    var kind: Float
    var seed: Float
    var ring: Bool
    var heat: Float
    var isHot: Bool
    var push: Float = 0
    var pushed: Float = 0
    /// How grown it is, and how grown it is to be.
    var grown: Float = 0
    var grows: Float = 1
    /// When it begins to grow, and when it is gone.
    var from: Double = 0
    var until: Double = .infinity
    /// On the screen, in points: where, and its radius.
    var seen = V3()
    var depth: Float = 0
  }
  private(set) var bodies: [Body] = []
  var sunlight: Float = 1
  var days: [Float] = []
  struct Star {
    var id: String
    var number: Int
    var isHere: Bool
    var level: Float
    var flare: Float = 0
    var from: Double = 0
  }
  var stars: [Star] = []
  var hasNeighbours = true

  private var system: Float = 0
  private var chain: Float = 0
  // the eclipse
  private var eclipse: Float = 0
  var moon = SIMD3<Float>(201, 336, 140)
  private var moonY: Float = 336
  var bite = SIMD2<Float>(-0.17, 0.15)
  private var biteNow = SIMD2<Float>(-0.17, 0.15)
  var corona: Float = 0.5
  private var coronaNow: Float = 0.5
  var coronaColour = Glow.light(0xFFCF80)
  private var coronaColourNow = Glow.light(0xFFCF80)
  var left: Float = 1
  var eclipseSpeed: Float = 3.4

  /// The light of the heart and of the whole picture.
  var boost: Float = 0
  var flash: Float = 0
  /// How much of the disk shows, when the lights come on.
  private var lightsFrom: Double?
  private var isDark = false
  /// 1 while one watches a collision, less when it goes on behind a page.
  var calmTo: Float = 1
  private var calm: Float = 1

  /// The open tasks, in their order. Those that are gone shrink, unless something is being played on them.
  func planets(_ list: [(id: String, weight: Float, late: Bool)], at once: Bool) {
    for i in bodies.indices
    where bodies[i].until == .infinity && !list.contains(where: { $0.id == bodies[i].id }) {
      bodies[i].grows = 0
      bodies[i].until = clock + (once ? 0 : 0.9)
    }
    let orbits: [Float] = [1.35, 1.35, 1.7, 2.05, 2.4, 2.7, 2.95, 3.15, 3.3]
    for (i, t) in list.prefix(9).enumerated() {
      if let k = bodies.firstIndex(where: { $0.id == t.id }) {
        // there again before it was gone
        if bodies[k].until != .infinity, bodies[k].grows == 0 { stays(t.id) }
        if bodies[k].isHot, !t.late { bodies[k].pushed = 3 }
        bodies[k].isHot = t.late
        continue
      }
      // (Its end was played, and the list still has it for a moment.)
      if ended.contains(where: { $0.id == t.id && $0.at + 2 > clock }) { continue }
      var h: UInt32 = 7
      for c in t.id.utf8 { h = h &* 31 &+ UInt32(c) }
      h ^= h >> 15
      let orbit = t.late ? 0.95 : orbits[i]
      bodies.append(
        Body(
          id: t.id, orbit: orbit, at: Float(h % 628) / 100 + Float(i) * 1.9,
          fast: 0.5 / orbit.squareRoot(), lean: 0.12 * (Float(h % 7) / 3.5 - 1),
          size: 0.11 + 0.22 * t.weight, hue: t.late ? 5 : Int(h % 5),
          kind: t.late ? 1 : Float(h % 3), seed: Float(h % 97) / 97,
          ring: t.weight > 0.75 && !t.late, heat: t.late ? 1 : 0, isHot: t.late,
          grown: once ? 1 : 0, from: births.last(where: { $0.id == t.id })?.at ?? 0))
    }
    births.removeAll { $0.at < clock }
    ended.removeAll { $0.at + 2 < clock }
    if once { bodies.removeAll { $0.until <= clock } }
  }
  private var births: [(id: String, at: Double)] = []
  private var ended: [(id: String, at: Double)] = []

  /// This one is being born: it grows when its gas has fallen in.
  func born(_ id: String, after: Double) {
    stays(id)
    births.append((id, clock + after))
    if let i = bodies.firstIndex(where: { $0.id == id }) {
      bodies[i].grown = 0
      bodies[i].from = clock + after
      bodies[i].until = .infinity
      bodies[i].grows = 1
    }
  }
  /// This one's end is being played: it stays so long.
  func ends(_ id: String, after: Double) {
    guard let i = bodies.firstIndex(where: { $0.id == id }) else { return }
    bodies[i].grows = bodies[i].grown
    bodies[i].until = clock + after
    ended.append((id, clock + after))
  }
  /// It is taken back.
  func stays(_ id: String) {
    ended.removeAll { $0.id == id }
    guard let i = bodies.firstIndex(where: { $0.id == id }) else { return }
    bodies[i].until = .infinity
    bodies[i].grows = 1
  }
  /// A blast pushes the others.
  func push(from id: String) {
    let orbit = bodies.first { $0.id == id }?.orbit ?? 0
    for i in bodies.indices where bodies[i].id != id {
      bodies[i].pushed += 2.4 / (1 + abs(bodies[i].orbit - orbit))
    }
  }
  func place(of id: String) -> V3? { bodies.first { $0.id == id }.map(Self.place) }

  private static let scale: Float = 0.105
  private static let lean = SIMD2<Float>(cos(Float(1.75)) * 0.45, -sin(Float(1.75)) * 0.45)
  /// The plane of the day leans away from the title, so that no planet ever passes behind words.
  private static func orbit(_ b: Body, _ at: Float, _ r: Float) -> V3 {
    let x = cos(at) * r
    let z = sin(at) * r
    let y = sin(at + b.lean * 3) * r * b.lean + x * lean.x + z * lean.y
    return daySun + V3(x, y, z)
  }
  private static func place(_ b: Body) -> V3 { orbit(b, b.at, (b.orbit + b.push) * scale) }

  func darken() {
    isDark = true
    lightsFrom = nil
  }
  func lightsOn(isStill: Bool) {
    guard isDark else { return }
    isDark = false
    lightsFrom = isStill ? nil : clock
  }

  // MARK: what happens

  enum Happening: UInt8 {
    case nova, born, back, eat, comet, arm, arms, shoot, meteor, glint, gather, out, shell, snow
    case embers, merge, join, glow
  }
  struct Event {
    var kind: Happening
    var from: Double
    var length: Double
    var seed: UInt32
    var at: V3?
    var scale: Float = 1
    var big: Float = 1
    var number = 0
    var colour = Glow.cream
  }
  private(set) var events: [Event] = []
  struct Wave {
    var x: Float
    var z: Float
    var colour: V3
    var from: Float
    var to: Float
    var length: Float
    var width: Float
    var high: Float
    var begins: Double
  }
  private var waves: [Wave] = []
  private(set) var collision: Collision?
  /// Which collision this is: with a new one the stars begin anew.
  private(set) var collisions = 0
  /// Told at each near pass (0.5) and when they are one (1).
  var hit: ((Float) -> Void)?
  private var hits = 0
  private var landedTurn: Double = 0
  private var number: UInt32 = 1

  init() {
    events.reserveCapacity(16)
    waves.reserveCapacity(16)
    bodies.reserveCapacity(24)
    drawn.reserveCapacity(24)
    let at = UInt32.random(in: 1...0xFF_FFFF)
    number = at
  }

  var isPlaying: Bool { !events.isEmpty || collision != nil || !waves.isEmpty }

  private static func length(_ k: Happening) -> Double {
    switch k {
    case .nova: 5
    case .born: 3.6
    case .back: 1.4
    case .eat: 2.8
    case .comet: 4.6
    case .arm: 2.6
    case .arms: 5
    case .shoot: 2.4
    case .meteor: 5.6
    case .glint, .gather, .out: 2
    case .shell: 4.5
    case .snow: 4
    case .embers: 3.6
    case .merge: 5.6
    case .join: 2.6
    case .glow: 0.9
    }
  }

  func fire(
    _ kind: Happening, at: V3? = nil, scale: Float = 1, big: Float = 1, number n: Int? = nil,
    colour: V3 = Glow.cream, after: Double = 0
  ) {
    number = number &* 1_664_525 &+ 1_013_904_223
    let e = Event(
      kind: kind, from: clock + after, length: Self.length(kind), seed: number, at: at,
      scale: scale, big: big, number: n ?? Int(number >> 8), colour: colour)
    if events.count >= 8 { events.removeFirst() }
    events.append(e)
    let t = clock + after
    switch kind {
    case .nova:
      boost = max(boost, 0.25)
      if scale > 0.6 {
        let p = at ?? bright(e.number)
        wave(p.x, p.z, Glow.sun, 0, 0.75, 1.7, 0.05, 1.5, t)
      }
    case .arms: wave(0, 0, Glow.sky, 0, 1.5, 3.2, 0.12, 1.6, t + 0.1)
    case .gather: wave(0, 0, Glow.sun, 1.5, 0.02, 1, 0.12, 1.1, t)
    case .out:
      boost = 0.5
      wave(0, 0, colour, 0, 1.2, 1.6, 0.09, 1.4, t)
    case .shell:
      boost = 2
      flash = 0.05
      wave(0, 0, Glow.cream, 0, 1.8, 2, 0.13, 2.4, t)
      wave(0, 0, Glow.rose, 0, 1.8, 2.4, 0.1, 1.4, t + 0.4)
    case .embers: wave(0, 0, Glow.ember, 0, 1.3, 2.4, 0.12, 0.8, t)
    case .merge:
      wave(0, 0, Glow.cream, 0, 1.6, 2.2, 0.07, 1.7, t + 2.2)
      wave(0, 0, Glow.lilac, 0, 1.6, 2.2, 0.07, 1.35, t + 2.6)
      wave(0, 0, Glow.sky, 0, 1.6, 2.2, 0.07, 1, t + 3)
    default: break
    }
  }
  func wave(
    _ x: Float, _ z: Float, _ colour: V3, _ from: Float, _ to: Float, _ length: Float,
    _ width: Float, _ high: Float, _ begins: Double? = nil
  ) {
    if waves.count >= 8 { waves.removeFirst() }
    waves.append(
      Wave(
        x: x, z: z, colour: colour, from: from, to: to, length: length, width: width, high: high,
        begins: begins ?? clock))
  }
  /// One at a time: a second goal joins the one that runs.
  func collide() {
    guard collision == nil else { return }
    collision = Collision()
    collisions = Int.random(in: 1...9_999_999)
    hits = 0
  }
  func fallen() { collision?.owed = 0 }
  var isLanding: Bool { (collision?.since ?? 0) >= Collision.lands }

  /// Lets everything that happens go, for the opening.
  func clear() {
    events.removeAll(keepingCapacity: true)
    waves.removeAll(keepingCapacity: true)
    collision = nil
    boost = 0
    flash = 0
  }

  // MARK: time

  func move(_ seconds: Double) {
    let dt = Float(min(seconds, 0.05))
    // (a still sky is drawn once for each change, with no time between)
    if isStill { settle() }
    guard dt > 0 else { return }
    clock += Double(dt)
    if film == nil, !isStill {
      spin = min(1, spin + dt / 1.4)
      turned += Double(dt * spin)
    }
    let n = max(1, (dt / 0.012).rounded(.up))
    let h = dt / n
    let w = hurry
    for _ in 0..<Int(n) {
      speedA += ((goal.a - now.a) * (w * w) - speedA * (2 * w)) * h
      speedB += ((goal.b - now.b) * (w * w) - speedB * (2 * w)) * h
      speedE += ((goal.exposure - now.exposure) * (w * w) - speedE * (2 * w)) * h
      now.a += speedA * h
      now.b += speedB * h
      now.exposure += speedE * h
    }
    if isStill { settle() }
    let travels = V3(speedA.w, speedB.x, speedB.y).length / exp(now.a.z)
    let fast = travels * 0.5 + abs(speedA.z) * 0.16
    warp += (Ease.held(fast - 0.25) - warp) * min(1, dt * 10)
    if !isHeld {
      hand.x += handSpeed * dt
      handSpeed *= exp(-dt * 3)
      if film == nil, !isStill, spot == .universe || spot == .neighbours || spot == .everything {
        hand.x += dt * 0.025 * spin
      }
      // a zoom that stays within this reach comes to rest where it is let go
    }
    nearerNow += (nearer - nearerNow) * min(1, dt * 6)
    let k = 1 - exp(-dt * 5)
    system += ((spot == .tasks || spot == .open ? 1 : 0) - system) * k
    chain += ((spot == .routines ? 1 : 0) - chain) * k
    eclipse += ((spot == .focus ? 1 : 0) - eclipse) * min(1, dt * 4.5)
    let e = 1 - exp(-dt * eclipseSpeed)
    biteNow += (bite - biteNow) * e
    coronaNow += (corona - coronaNow) * e
    coronaColourNow += (coronaColour - coronaColourNow) * e
    moonY = eclipse < 0.02 ? moon.y : moonY + (moon.y - moonY) * min(1, dt * 4)
    boost *= exp(-dt * 1.8)
    flash *= exp(-dt * 5)
    calm += (calmTo - calm) * min(1, dt * 3)
    let slow: Float = spot == .open ? 0.5 : 1
    for i in bodies.indices {
      if !isStill { bodies[i].at += dt * bodies[i].fast * slow }
      bodies[i].pushed += (-bodies[i].push * 26 - bodies[i].pushed * 5) * dt
      bodies[i].push += bodies[i].pushed * dt
      if clock >= bodies[i].from {
        bodies[i].grown += (bodies[i].grows - bodies[i].grown) * min(1, dt * 6)
      }
      bodies[i].heat += ((bodies[i].isHot ? 1 : 0) - bodies[i].heat) * min(1, dt * 2.5)
    }
    bodies.removeAll { $0.until <= clock }
    for i in stars.indices {
      stars[i].level += ((stars[i].isHere ? 1 : 0.3) - stars[i].level) * min(1, dt * 2.5)
      stars[i].flare *= exp(-dt * 1.6)
    }
    let t = clock
    events.removeAll { t - $0.from >= $0.length }
    waves.removeAll { t - $0.begins >= Double($0.length) }
    if let since = lightsFrom, t - since >= 1.9 { lightsFrom = nil }
    if collision != nil {
      collision?.move(dt)
      let s = collision?.since ?? 0
      let core = collision?.core ?? V3()
      if hits == 0, s >= 2.55 { near(core, Glow.sky, 0.5) }
      if hits == 1, s >= 4.6 { near(core, Glow.rose, 0.8) }
      if hits == 2, s >= Collision.merges {
        hits = 3
        boost = 2.4 * calm
        flash = 0.05
        wave(0, 0, Glow.cream, 0, 1.7, 2.4, 0.13, 2.4)
        wave(0, 0, Glow.rose, 0, 1.7, 2.8, 0.1, 1.8, t + 0.35)
        wave(0, 0, Glow.sky, 0, 1.7, 3.2, 0.1, 1.4, t + 0.8)
        hit?(1)
      }
      if hits == 3, s >= Collision.lands {
        hits = 4
        landedTurn = turned
      }
      if Double(s) >= Collision.length { collision = nil }
    }
  }
  private func near(_ core: V3, _ colour: V3, _ light: Float) {
    hits += 1
    boost = light
    wave(core.x, core.z, colour, 0, 1.4, 2, 0.08, 1.3)
    hit?(0.5)
  }
  /// Everything is where it goes to.
  func settle() {
    now = goal
    speedA = V4()
    speedB = V4()
    speedE = 0
    warp = 0
    handSpeed = 0
    nearerNow = nearer
    system = spot == .tasks || spot == .open ? 1 : 0
    chain = spot == .routines ? 1 : 0
    eclipse = spot == .focus ? 1 : 0
    biteNow = bite
    coronaNow = corona
    coronaColourNow = coronaColour
    moonY = moon.y
    spin = 1
    for i in bodies.indices {
      bodies[i].grown = bodies[i].grows
      bodies[i].heat = bodies[i].isHot ? 1 : 0
      bodies[i].push = 0
      bodies[i].pushed = 0
    }
  }

  // MARK: the opening

  /// Milliseconds of the opening, while it runs. The galaxy stands still under it.
  var film: Float? {
    didSet {
      if film == nil, oldValue != nil {
        spin = 0
        now = goal
        speedA = V4()
        speedB = V4()
        speedE = 0
        boost = 0
        flash = 0
        warp = 0
      }
    }
  }

  // MARK: a picture

  private var eye = V3()
  private var axes = (V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1))
  private var shift = SIMD2<Float>()
  private var room = SIMD2<Float>(402, 874)
  private var pen: UnsafeMutablePointer<SkyPoint>?
  private(set) var points = 0
  static let room = 9000
  private var dimmed: Float = 1
  private(set) var drawn: [SkyBody] = []
  private(set) var mark: SkyMark?
  /// How bright the layers are in this frame: disk, the other galaxy, web, far sky, neighbours.
  private(set) var layers = (disk: Float(1), other: Float(0), web: Float(0), far: Float(1))
  private(set) var otherAt = V3()
  private(set) var neighbours = [Float](repeating: 0, count: 8)

  /// Where a place of the sky is on the screen in points, how far away, and points for one unit there.
  func project(_ p: V3) -> V4 {
    let d = p - eye
    let z = -d.dot(axes.2)
    let far = max(0.004, z)
    let x = d.dot(axes.0) / (far * Self.tangent) * room.y / room.x + shift.x
    let y = d.dot(axes.1) / (far * Self.tangent) + shift.y
    return V4(
      (x * 0.5 + 0.5) * room.x, (0.5 - y * 0.5) * room.y, z, room.y / 2 / Self.tangent / far)
  }

  /// The picture of this moment: `width` by `height` points, `scale` pixels for a point.
  func compose(
    _ width: Float, _ height: Float, scale: Float,
    into buffer: UnsafeMutablePointer<SkyPoint>
  ) -> SkyFrame {
    var f = SkyFrame()
    pen = buffer
    points = 0
    dimmed = 1
    room = SIMD2(width, height)
    mark = nil

    var pose = now
    var reveal: Float = 9
    var wind: Float = 9
    var gasAmount: Float = 1
    var neighbour: Float = hasNeighbours ? 1 : 0
    var dim: Float = 1
    var roll: Float = 0
    var ground: Float = 0
    var heart = boost
    var light = flash
    var speed = warp
    var parts = (system: system, chain: chain, eclipse: eclipse)

    if let ms = film {
      let s = Film.scene(ms, goal: goal)
      pose = s.pose
      (reveal, wind, gasAmount, roll, ground) = (s.reveal, s.wind, s.gas, s.roll, s.ground)
      (heart, light, speed) = (s.heart, s.flash, s.warp)
      neighbour *= s.neighbours
      let on = Ease.part(ms, 1880, 2500)
      parts = (
        spot == .tasks || spot == .open ? on : 0, spot == .routines ? on : 0,
        spot == .focus ? on : 0
      )
    } else {
      pose.a.x += hand.x
      pose.a.y = max(-1.45, min(1.45, pose.a.y + hand.y))
      pose.a.z += hand.z + nearerNow
      if isDark {
        reveal = 0.34
        dim = 0.62
        gasAmount = 0.35
      } else if let since = lightsFrom {
        let u = Float((clock - since) / 1.9)
        dim = min(1, 0.62 + u)
        reveal = 0.34 + 1.3 * Ease.both(u)
      }
    }

    let target = pose.target
    let apart = film == nil ? 0.55 * (goal.target - target).length : 0
    let far = exp(pose.a.z) + apart
    let from = V3(cos(pose.a.y) * sin(pose.a.x), sin(pose.a.y), cos(pose.a.y) * cos(pose.a.x))
    eye = target + from * far
    let back = from
    let right = V3(sin(roll), 1, 0).cross(back).unit
    let up = back.cross(right)
    axes = (right, up, back)
    let share: Float =
      switch spot {
      case .tasks, .goals, .routines, .settings: 0.7
      case .focus: 1
      default: 0
      }
    shift = SIMD2(pose.b.z * 2 - 1, 1 - (pose.b.w - scroll * share / height) * 2)
    f.view = M4(
      x: V4(right.x, up.x, back.x, 0), y: V4(right.y, up.y, back.y, 0),
      z: V4(right.z, up.z, back.z, 0), w: V4(-right.dot(eye), -up.dot(eye), -back.dot(eye), 1))
    let (near, end): (Float, Float) = (0.004, 400)
    let t = 1 / Self.tangent
    f.lens = M4(
      x: V4(t * height / width, 0, 0, 0), y: V4(0, t, 0, 0),
      z: V4(0, 0, end / (near - end), -1), w: V4(0, 0, near * end / (near - end), 0))
    let (w, h) = (width * scale, height * scale)
    f.screen = V4(shift.x, shift.y, Float(turned), h / 2 / Self.tangent)
    f.way = V4(speed, reveal, wind, scale / 1.6)
    f.right = V4(right, 0)
    f.up = V4(up, 0)
    f.back = V4(back, 0)
    f.size = V4(w, h, 1 / w, 1 / h)

    writeWaves(&f)
    let distance = exp(pose.a.z)
    let web = Ease.held((distance - 5) / 10)
    layers = (1, 0, 0.9 * web, 0.55 * gasAmount)
    let near8 = Ease.mix(0.55, 1.5, Ease.held((distance - 3.6) / 5))
    for i in neighbours.indices { neighbours[i] = (i < 4 ? 1 : 0.55) * neighbour * near8 }

    let quiet = collision == nil ? 1 : pow(calm, 1.6)
    if let c = collision { writeCollision(c, quiet, &f) }
    for e in events {
      let t = Float(clock - e.from)
      if t >= 0 { play(e, t) }
    }
    if reveal > 1, film == nil { writeDevices() }
    if let ms = film { mark = Film.write(ms, self) }
    if parts.system > 0.01 { writeDay(parts.system) }
    if parts.chain > 0.01, days.count > 1 { writeMonth(parts.chain) }
    writeBodies(parts.system)

    f.gas = V4(Self.tangent * width / height, Self.tangent, 0.14 * gasAmount * quiet, Float(clock))
    let c = project(V3())
    var shines = quiet * (0.62 + heart) * (c.z > 0.05 ? 1 : 0) * Ease.held(reveal * 2) * dim
    shines *= (1 - 0.7 * parts.eclipse) * (distance > 12 ? 0.5 : 1)
    f.core = V4(c.x / width, c.y / height, max(1, min(h * 0.9, 0.13 * c.w * scale)), shines)
    let exposure = pose.exposure * dim * (collision == nil ? 1 : 0.55 + 0.45 * calm)
    f.look = V4(exposure, 0.9, light, ground)
    f.moon = V4(
      moon.x * scale, (moonY - scroll) * scale, moon.z * scale,
      parts.eclipse < 0.01 ? 0 : parts.eclipse)
    f.sun = V4(biteNow.x, biteNow.y, left, coronaNow)
    f.corona = V4(coronaColourNow, 0)
    pen = nil
    return f
  }

  private func writeWaves(_ f: inout SkyFrame) {
    var n = 0
    for w in waves {
      let t = Float(clock - w.begins) / w.length
      guard t >= 0, t < 1, n < 4 else { continue }
      let wave = V4(
        w.x, w.z, Ease.mix(w.from, w.to, Ease.out(t)), w.high * Ease.bell(t.squareRoot()))
      let tint = V4(w.colour, w.width)
      switch n {
      case 0: (f.wave0, f.tint0) = (wave, tint)
      case 1: (f.wave1, f.tint1) = (wave, tint)
      case 2: (f.wave2, f.tint2) = (wave, tint)
      default: (f.wave3, f.tint3) = (wave, tint)
      }
      n += 1
    }
  }

  private func writeDevices() {
    for s in stars {
      let t = Float(clock - s.from)
      if t < 1.6 { continue }
      let p = Self.place(of: s, clock)
      let c = Glow.devices[s.number % 8]
      let l = s.level * (1 + 2.5 * s.flare)
      put(p, c, 1.1 * l, 0.05 * (1 + 0.6 * s.flare))
      put(p, Glow.white, 1.3 * l, 0.018)
    }
  }
  static func angle(_ number: Int) -> Float {
    Glow.angles[number % 8] + Float(number / 8) * 0.3
  }
  private static func place(of s: Star, _ clock: Double) -> V3 {
    let a = angle(s.number) + Float(clock * 0.004)
    return V3(cos(a) * 1.28, 0.34, sin(a) * 1.28)
  }
  func star(_ id: String) -> V3? { stars.first { $0.id == id }.map { Self.place(of: $0, clock) } }

  private func writeDay(_ k: Float) {
    let s = Self.scale * 4
    put(Self.daySun, Glow.sun, 2.6 * k * sunlight, 0.115 * s)
    put(Self.daySun, Glow.cream, 4 * k * sunlight, 0.05 * s)
    put(Self.daySun, Glow.ember, 0.7 * k * sunlight, 0.3 * s)
    for b in bodies {
      let colour = Glow.lilac + (Glow.ember - Glow.lilac) * b.heat
      for i in 0..<70 {
        let u = Float(i) / 70
        let r = (b.orbit + b.push * (1 - u)) * Self.scale
        put(
          Self.orbit(b, b.at - u * Ease.turn * 0.82, r), colour,
          0.55 * k * pow(1 - u, 1.3) * b.grown, 0.0024)
      }
    }
  }

  private func writeBodies(_ k: Float) {
    drawn.removeAll(keepingCapacity: true)
    guard k > 0.02 else { return }
    let sun = project(Self.daySun)
    for i in bodies.indices {
      let p = project(Self.place(bodies[i]))
      bodies[i].seen = V3(p.x, p.y, bodies[i].size * Self.scale * p.w * bodies[i].grown)
      bodies[i].depth = p.z
    }
    // (Few, and nearly in order: no list is made for it.)
    for i in bodies.indices.dropFirst() {
      var j = i
      while j > 0, bodies[j].depth > bodies[j - 1].depth {
        bodies.swapAt(j, j - 1)
        j -= 1
      }
    }
    for b in bodies where b.seen.z >= 0.6 {
      let c = Glow.planets[b.hue % 6]
      let half = b.seen.z / 0.42
      let away = V3(sun.x - b.seen.x, b.seen.y - sun.y, 0)
      let depth = (sun.z - b.depth) * room.y / 2 / Self.tangent / max(0.004, b.depth)
      drawn.append(
        SkyBody(
          box: V4(
            b.seen.x / room.x * 2 - 1, 1 - b.seen.y / room.y * 2, half / room.x * 2,
            half / room.y * 2), light: V4(c.0, 0), middle: V4(c.1, 0), dark: V4(c.2, 0),
          sun: V4(V3(away.x, away.y, -depth + 20).unit, 0),
          how: V4(0.42, b.kind, b.seed, Float(clock)), more: V4(0, b.heat, k, b.ring ? 1 : 0)))
    }
  }

  private func writeMonth(_ k: Float) {
    let n = days.count
    func at(_ i: Int) -> V3 {
      let u = Float(i) / Float(n - 1)
      let a = u * 4.4 - 2.2
      let y = 0.17 * cos(a * 1.3) * (0.4 + u * 0.6) + 0.04 * sin(Float(i) * 2.3)
      return Self.month + V3(sin(a) * (0.1 + 0.24 * u) - 0.06, y, (u - 0.5) * 0.62)
    }
    for i in 0..<n {
      let p = at(i)
      let d = days[i]
      let whole = d >= 1
      put(
        p, whole ? Glow.gold : d > 0 ? Glow.rose : Glow.lilac, (whole ? 1.7 : 0.5 + 0.5 * d) * k,
        whole ? 0.026 : 0.016)
      guard whole else { continue }
      put(p, Glow.white, 1.6 * k, 0.009)
      guard i > 0, days[i - 1] >= 1 else { continue }
      let o = at(i - 1)
      for j in 1..<22 { put(Ease.mix(o, p, Float(j) / 22), Glow.gold, 0.42 * k, 0.0055) }
    }
  }

  private func writeCollision(_ c: Collision, _ quiet: Float, _ f: inout SkyFrame) {
    let landing = c.since >= Collision.lands
    layers.disk = quiet
    layers.other = c.light * quiet
    otherAt = landing ? V3() : c.core
    f.fall = V4(
      landing ? 2 : 1, max(0, c.since - Collision.lands), Float(landedTurn), c.born)
    neighbours[0] *= c.stands
    dimmed = quiet
    put(c.core, Glow.sun, 1.5 * c.light, 0.2)
    put(c.core, Glow.cream, 2.4 * c.light, 0.07)
    var r = Chance(UInt32(collisions) &* 7919 &+ UInt32(c.since * 12))
    for _ in 0..<Int((34 * c.born).rounded(.up)) {
      let n = r.next()
      let at = r.next() * Ease.turn
      let off = 0.07 + 0.4 * pow(r.next(), 1.5)
      let p = c.core * n + V3(cos(at) * off, (r.next() - 0.5) * 0.16, sin(at) * off)
      let pick = r.next()
      let colour = pick < 0.5 ? Glow.rose : pick < 0.75 ? Glow.sky : Glow.sun
      spot(p, colour, 1.8 * c.born * r.next(), 0.06)
    }
    let after = c.since - Collision.merges
    if after > 0 {
      spot(V3(), Glow.cream, 16 * exp(-after * 2.4), 0.5)
      shell(V3(), after, 4.6, 1.5, Glow.rose, Glow.lilac, UInt32(collisions), 300, 1.2)
      let g = after / 4.4
      if g < 1 {
        var q = Chance(UInt32(collisions) &+ 2)
        let o = Ease.out(g)
        let l = 0.9 * pow(1 - g, 1.7)
        for i in 0..<900 {
          let at = q.next() * Ease.turn + 0.9 * o
          let y = (q.next() - 0.5) * 1.1
          let r0 = (0.25 + 1.9 * pow(q.next(), 1.6)) * o
          let colour = i % 4 == 0 ? Glow.rose : i % 2 == 1 ? Glow.sun : Glow.cream
          put(
            V3(cos(at) * r0, y * r0 * 0.6, sin(at) * r0), colour, l, 0.008 + 0.01 * q.next())
        }
      }
    }
    dimmed = 1
  }

  // MARK: points

  func put(_ p: V3, _ colour: V3, _ light: Float, _ size: Float) {
    let l = light * dimmed
    guard let pen, points < Self.room, l > 0.004, size > 0 else { return }
    pen[points] = SkyPoint(place: V4(p, size), colour: V4(colour, l))
    points += 1
  }
  private func spot(_ p: V3, _ c: V3, _ l: Float, _ s: Float) {
    put(p, c, l, s)
    put(p, Glow.white, l * 1.2, s * 0.35)
  }
  private func ring(_ p: V3, _ r: Float, _ c: V3, _ l: Float, _ n: Int, _ s: Float) {
    for i in 0..<n {
      let a = Float(i) / Float(n) * Ease.turn
      put(p + V3(cos(a) * r, 0, sin(a) * r), c, l, s)
    }
  }
  private func shell(
    _ p: V3, _ t: Float, _ length: Float, _ r: Float, _ one: V3, _ two: V3, _ seed: UInt32,
    _ n: Int, _ q: Float
  ) {
    let f = t / length
    guard f >= 0, f < 1 else { return }
    var c = Chance(seed)
    let r0 = r * Ease.blast(f)
    let l = pow(1 - f, 1.6) * Ease.held(t * 3) * 0.13 * q
    for _ in 0..<n {
      let y = c.next() * 2 - 1
      let a = c.next() * Ease.turn
      let h = (1 - y * y).squareRoot()
      let far = r0 * (0.78 + 0.32 * c.next())
      let colour = c.next() < 0.55 ? one : two
      put(
        p + V3(h * cos(a) * far, y * far * 0.7, h * sin(a) * far), colour, l,
        0.02 + r0 * 0.32 * c.next())
    }
  }
  /// Something that flies from `a` to `b` with a tail.
  private func streak(
    _ a: V3, _ b: V3, _ at: Float, _ lift: Float, _ c: V3, _ l: Float, _ long: Float, _ s: Float
  ) {
    for i in 0..<90 {
      let n = Float(i)
      let f = n / 90
      let u = at - f * long
      if u < 0 { return }
      let w = 1 - u
      let j = f * s * 0.6
      var p = a * (w * w + w * u) + b * (w * u + u * u)
      p += V3(sin(n * 7.1) * j, 2 * w * u * lift + cos(n * 5.3) * j, sin(n * 3.7) * j)
      put(
        p, c, l * (1 - f) * (1 - f) * (i == 0 ? 2.2 : 0.5), i == 0 ? s * 2.4 : s * (1 - 0.6 * f))
    }
  }
  /// A star of the two great arms, where it is now.
  var brightStars: [V3] = []
  private func bright(_ i: Int) -> V3 {
    guard !brightStars.isEmpty else { return V3(0.5, 0, 0.2) }
    let b = brightStars[abs(i) % brightStars.count]
    let at = b.y + Galaxy.speed * Float(turned)
    return V3(b.x * cos(at), b.z, b.x * sin(at))
  }
  private func inArm(_ a: Float, _ more: Float) -> V3 {
    let at = Galaxy.arm(a) + more + Galaxy.speed * Float(turned)
    return V3(a * cos(at), 0, a * sin(at))
  }

  // MARK: each event

  private func play(_ e: Event, _ t: Float) {
    let s = e.scale
    let p = e.at ?? bright(e.number)
    var r = Chance(e.seed)
    switch e.kind {
    case .glow: spot(p, e.colour, 2.4 * Ease.bell(t / 0.9), 0.22 * s)

    case .nova:
      let q = e.big
      spot(p, Glow.cream, (5 * exp(-t * 2.6) + 0.5 * exp(-t * 0.9)) * q, 0.15 * s * q)
      if t < 0.9 {
        let l = 1 - t / 0.9
        ring(p, (0.02 + 0.24 * Ease.out(t / 0.9)) * s * q, Glow.sun, 0.5 * l, 240, 0.011 * s)
        ring(
          p, (0.01 + 0.15 * Ease.out((t - 0.1) / 0.8)) * s * q, Glow.rose, 0.36 * l, 160,
          0.012 * s)
      }
      shell(p, t, 4.6, 0.19 * s * q, Glow.rose, Glow.sea, e.seed, 230, 1.2)
      if t < 1.6 {
        let (o, l) = (Ease.out(t / 1.6) * s * q, 1.5 * (1 - t / 1.6) * (1 - t / 1.6))
        for i in 0..<70 {
          let a = r.next() * Ease.turn
          let y = (r.next() - 0.5) * 1.4
          let r0 = (0.05 + 0.42 * r.next()) * o
          put(
            p + V3(cos(a) * r0, y * r0 * 0.6, sin(a) * r0), i % 3 == 0 ? Glow.cream : Glow.sun, l,
            0.012 * s)
        }
      }

    case .born:
      if t < 1.3 {
        for _ in 0..<190 {
          let d = r.next() * 0.4
          let way = 1 - Ease.both((t - d) / 0.85)
          let a = r.next() * Ease.turn + Ease.swing(way, 0.72)
          let r0 = (0.07 + 0.24 * r.next()) * way * s
          let y = (r.next() - 0.5) * 0.16 * way * s
          let colour = r.next() < 0.5 ? Glow.sky : Glow.lilac
          put(
            p + V3(cos(a) * r0, y, sin(a) * r0), colour, 0.7 * Ease.bell((t - d) / 0.95),
            (0.008 + 0.01 * r.next()) * s)
        }
      }
      let a = t - 1.05
      if a > 0 {
        spot(p, Glow.sky, 1.9 * exp(-a * 2.4), 0.12 * s)
        if a < 0.8 {
          ring(p, 0.18 * Ease.out(a / 0.8) * s, Glow.sky, 0.4 * (1 - a / 0.8), 120, 0.009 * s)
        }
      }

    case .back:
      let f = t / 1.2
      let way = (1 - Ease.into(f)) * s
      for _ in 0..<160 {
        let a = r.next() * Ease.turn - f * 3
        let r0 = (0.05 + 0.2 * r.next()) * way
        put(p + V3(cos(a) * r0, 0, sin(a) * r0), Glow.sky, 0.7 * Ease.bell(f), 0.01 * s)
      }
      spot(p, Glow.cream, 2 * Ease.bell(f), 0.09 * s)

    case .eat:
      if t < 1 { spot(p, Glow.ember, 1.4 * (0.7 + 0.3 * sin(t * 38)), 0.08 * s) }
      for _ in 0..<280 {
        let d = r.next() * 0.6
        let f = Ease.held((t - d) / 1.3)
        let way = (1 - f).squareRoot()
        let r0 = (0.18 + 0.09 * r.next()) * way * s
        let a = r.next() * Ease.turn + 15 * (1 - way.squareRoot())
        let y = (r.next() - 0.5) * 0.02 * s
        let colour = r.next() < 0.7 ? Glow.ember : Glow.sun
        let big = (0.008 + 0.006 * r.next()) * s
        if f > 0, f < 1 {
          put(p + V3(cos(a) * r0, y, sin(a) * r0), colour, 0.65 * Ease.bell(f), big)
        }
      }
      if t > 1.8 { spot(p, Glow.ember, 2.6 * exp(-(t - 1.8) * 7), 0.1 * s) }

    case .comet:
      let lost = 0.55 + min(1, Float(e.number) * 0.14)
      let l = pow(Ease.bell(t / 4.6 * 1.02), 0.3)
      for i in 0..<460 {
        let n = Float(i)
        let k = n / 460
        let ago = k * lost
        if t < ago { break }
        let q = Comet.at((t - ago) / 4.6)
        let out = 1 + (0.34 * ago * ago) / (q.dot(q) + 0.05)
        let j = k * 0.05
        put(
          q * out + V3(sin(n * 12.9) * j, sin(n * 7.7) * j, cos(n * 4.3) * j),
          i % 3 == 0 ? Glow.sea : Glow.sky, (i == 0 ? 5 : 0.62) * (1 - k) * (1 - k) * l,
          i == 0 ? 0.07 : 0.011 + 0.02 * k)
      }

    case .arm:
      let l = Ease.bell(t / 2.6)
      let head = 0.1 + 0.92 * Ease.held(t / 2.1)
      for i in 0..<150 {
        let n = Float(i)
        let a = head - n / 150 * 0.3
        if a < 0.08 { break }
        let q = inArm(a, e.number % 2 == 0 ? 0 : .pi)
        put(
          q + V3(sin(n * 9.1), sin(n * 5.7), cos(n * 3.1)) * 0.012,
          i % 4 == 0 ? Glow.sun : Glow.rose, pow(1 - n / 150, 1.6) * l * (i == 0 ? 3 : 0.8),
          i == 0 ? 0.08 : 0.02)
      }

    case .arms:
      for k in 0..<2 {
        for i in 0..<190 {
          let a = 0.1 + Float(i) / 190 * 0.92
          let late = t - a * 2.2
          let l = Ease.held(late * 2.5) * exp(-max(0, late) * 0.9)
          if l < 0.01 { continue }
          let colour = i % 3 == 0 ? Glow.sky : i % 3 == 1 ? Glow.lilac : Glow.cream
          let q = inArm(a, k == 0 ? 0 : .pi)
          put(V3(q.x, 0.012 * sin(Float(i)), q.z), colour, 0.8 * l, 0.034)
        }
      }

    case .shoot:
      if t < 0.75 {
        streak(
          p + V3(0.7, 0.8, -0.4) * s, p, Ease.both(t / 0.65), 0.16 * s, Glow.sea, 1.1, 0.3,
          0.014 * s)
      }
      let a = t - 0.62
      if a > 0 {
        spot(p, Glow.sea, 2.4 * exp(-a * 2.4), 0.12 * s)
        if a < 0.9 {
          ring(p, 0.16 * Ease.out(a / 0.9) * s, Glow.sea, 0.4 * (1 - a / 0.9), 100, 0.009 * s)
        }
      }

    case .meteor:
      let middle = e.at ?? V3()
      for i in 0..<46 {
        let st = r.next() * 2.8
        let a = r.next() * Ease.turn
        let r0 = (0.15 + 0.85 * r.next().squareRoot()) * s
        let fl = 0.55 + 0.4 * r.next()
        let f = (t - st) / fl
        let c = i % 4 == 0 ? Glow.sea : i % 4 == 1 ? Glow.cream : i % 4 == 2 ? Glow.sky : Glow.rose
        let q = middle + V3(cos(a) * r0, 0, sin(a) * r0)
        if f > 0, f < 1.33 {
          for j in 0..<54 {
            let u = f - Float(j) * 0.0062
            if u < 0 { break }
            if u > 1 { continue }
            let l = 1 - Float(j) / 54
            put(
              q + V3(0.7, 1.25, -0.5) * (s * (1 - u)), c, l * l * (j == 0 ? 2.6 : 0.5),
              (j == 0 ? 0.032 : 0.0105) * s)
          }
        }
        let after = t - st - fl
        if after > 0, after < 1.3 {
          spot(q, c, 1.8 * exp(-after * 3), 0.07 * s)
          ring(
            q, 0.12 * Ease.out(after / 1.3) * s, c, 0.2 * (1 - after / 1.3), 70, 0.007 * s)
        }
      }

    case .glint:
      spot(p, Glow.cream, 2.2 * exp(-t * 2.6), 0.1 * s)
      if t < 1 { ring(p, 0.12 * Ease.out(t) * s, Glow.cream, 0.4 * (1 - t), 90, 0.008 * s) }

    case .gather:
      guard t < 1.2 else { return }
      for _ in 0..<420 {
        let a = r.next() * Ease.turn
        let d = r.next() * 0.35
        let f = Ease.held((t - d) / 0.8)
        let way = pow(1 - f * f, 2 / 3)
        let r0 = (0.9 * r.next() + 0.25) * way
        let b = a + Ease.swing(way, 0.6)
        let y = (r.next() - 0.5) * 0.12 * way
        let colour = r.next() < 0.5 ? Glow.sun : Glow.lilac
        if f > 0, f < 1 {
          put(V3(cos(b) * r0, y, sin(b) * r0), colour, 0.6 * Ease.bell(f), 0.01)
        }
      }

    case .out: break

    case .snow:
      for _ in 0..<260 {
        let a = r.next() * Ease.turn
        let r0 = r.next() * 0.9
        let f = Ease.held((t - r.next() * 1.2) / 2.6)
        let colour = r.next() < 0.5 ? Glow.lilac : Glow.rose
        put(V3(cos(a) * r0, 0.45 * (1 - f), sin(a) * r0), colour, 0.5 * Ease.bell(f), 0.011)
      }

    case .shell:
      let f = t / 3.2
      guard f < 1 else { return }
      let (o, l) = (3 * Ease.out(f), 0.55 * pow(1 - f, 1.5))
      for i in 0..<900 {
        let y = r.next() * 2 - 1
        let a = r.next() * Ease.turn
        let h = (1 - y * y).squareRoot()
        let r0 = o * (0.9 + 0.12 * r.next())
        put(V3(h * cos(a), y, h * sin(a)) * r0, Self.four(i), l, 0.015)
      }

    case .embers:
      for _ in 0..<260 {
        let a = r.next() * Ease.turn
        let f = Ease.held((t - r.next() * 0.6) / 2.8)
        let o = Ease.out(f)
        let r0 = (0.1 + 0.8 * r.next()) * o
        let y = (0.05 + 0.35 * r.next()) * o
        let colour = r.next() < 0.6 ? Glow.ember : Glow.lilac
        put(
          V3(cos(a + 0.7 * f) * r0, y, sin(a + 0.7 * f) * r0), colour, 0.6 * Ease.bell(f), 0.011)
      }

    case .merge:
      let q = V3(0.3, 0.36, 0.12)
      if t < 2.2 {
        let left = 1 - t / 2.2
        let r0 = 0.13 * pow(left, 0.25)
        let a = -58 * pow(left, 0.625)
        let step = min(0.14, 0.03 / pow(left + 0.04, 0.375))
        for i in 0..<40 {
          let n = Float(i)
          for k in 0..<2 {
            let b = a + Float(k) * .pi - n * step
            let l = (1 - n / 40) * (1 - n / 40)
            put(
              q + V3(cos(b) * r0, 0, sin(b) * r0), k == 0 ? Glow.sun : Glow.sky,
              (i == 0 ? 3.4 : 0.6) * l, i == 0 ? 0.055 : 0.014)
          }
        }
      } else {
        let a = t - 2.2
        spot(q, Glow.cream, 9 * exp(-a * 2.2), 0.24)
        shell(q, a, 3.4, 0.34, Glow.sun, Glow.lilac, 3, 300, 1.3)
      }

    case .join:
      let a = Self.angle(e.number) + Float(clock * 0.004)
      let c = Glow.devices[e.number % 8]
      let end = V3(cos(a) * 1.28, 0.34, sin(a) * 1.28)
      if t < 1.7 {
        streak(
          V3(cos(a) * 5, 3, sin(a) * 5), end, Ease.out(t / 1.6), 0.1, c, 1.4, 0.24, 0.03)
      } else {
        spot(end, c, 3 * exp(-(t - 1.7) * 2.4), 0.16)
      }
    }
  }
  static func four(_ i: Int) -> V3 {
    switch i & 3 {
    case 0: Glow.cream
    case 1: Glow.sun
    case 2: Glow.rose
    default: Glow.lilac
    }
  }
}

/// The comet's way round the heart: equal areas in equal times.
nonisolated private enum Comet {
  private static let round: [Float] = {
    let c = 2.55
    let n = 4000
    func at(_ i: Double) -> Double { -c + 2 * c * i / Double(n) }
    var sum = [0.0]
    for i in 1...n {
      let r = 1 + 0.76 * cos(at(Double(i) - 0.5))
      sum.append(sum[i - 1] + 1 / (r * r))
    }
    var all: [Float] = []
    var i = 0
    for k in 0...257 {
      while i < n, sum[i] < sum[n] * Double(k) / 256 { i += 1 }
      all.append(Float(at(Double(i))))
    }
    return all
  }()
  static func at(_ f: Float) -> V3 {
    let k = Ease.held(f) * 256
    let i = Int(k)
    let a = Ease.mix(round[i], round[i + 1], k - Float(i))
    let r = 0.35 / (1 + 0.76 * cos(a))
    let y = sin(a + 0.5) * r
    return V3(cos(a + 0.5) * r, -y * sin(Float(0.36)), y * cos(Float(0.36)))
  }
}
