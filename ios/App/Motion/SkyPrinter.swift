import MetalKit

/// Draws a moment of the sky: gas, everything that shines, its glow, and all of it together. The stars are moved by
/// the graphics card; what is sent each frame are a few numbers and the points of what happens.
final class SkyPrinter {
  static let shared = SkyPrinter()
  nonisolated static let screen = MTLPixelFormat.bgra8Unorm
  private static let light = MTLPixelFormat.rgba16Float
  private static let depth = MTLPixelFormat.depth32Float
  private static let stars = [34_000, 24_000, 16_000]
  /// Where an older phone begins.
  static var firstLevel: Int {
    ProcessInfo.processInfo.physicalMemory < 4_600_000_000 ? 1 : 0
  }

  let device: any MTLDevice
  private let queue: any MTLCommandQueue
  private let star: any MTLRenderPipelineState
  private let dust: any MTLRenderPipelineState
  private let lights: any MTLRenderPipelineState
  private let other: any MTLRenderPipelineState
  private let body: any MTLRenderPipelineState
  private let mark: any MTLRenderPipelineState
  private let gas: any MTLRenderPipelineState
  private let bright: any MTLRenderPipelineState
  private let blur: any MTLRenderPipelineState
  private let together: any MTLRenderPipelineState
  private let tide: any MTLComputePipelineState
  private let solid: any MTLDepthStencilState

  private struct Layer {
    var orbit: any MTLBuffer
    var about: any MTLBuffer
    var count: Int
    /// Where its stars are in a collision: of our galaxy, and of the other one.
    var falls: [any MTLBuffer] = []
  }
  private struct Sheets {
    var size: CGSize
    var all: any MTLTexture
    var deep: any MTLTexture
    var small: any MTLTexture
    var soft: any MTLTexture
    var gas: any MTLTexture
  }
  private struct Shape {
    var points: any MTLBuffer
    var count: Int
  }
  private nonisolated struct TideHow {
    var own = V4(), other = V4(), at = V4(), falls = V4()
    var lies0 = V4(1, 0, 0, 0), lies1 = V4(0, 1, 0, 0), lies2 = V4(0, 0, 1, 0)
    var time = V4()
    var what = SIMD4<UInt32>()
  }
  private nonisolated struct MarkHow {
    var stands: M4
    var light: V4
    var dark: V4
    var how: V4
  }
  private nonisolated struct Other {
    var at: V4
    var side: V4
    var up: V4
    var colour: V4
  }

  private var far: Layer?
  private var web: Layer?
  private var haze: Layer?
  private var main: Layer?
  private var lanes: Layer?
  private var knots: Layer?
  private var bright600: [V3] = []
  private var sheets: Sheets?
  private var shapes: (star: Shape, ring: Shape, moon: Shape, small: Shape)?
  private var others: [Other]
  private let points: [any MTLBuffer]
  private var turn = 0
  private let gate = DispatchSemaphore(value: 3)
  private var collision = 0
  private var hasLanded = false

  private init?() {
    guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue(),
      let library = device.makeDefaultLibrary()
    else { return nil }
    self.device = device
    self.queue = queue

    enum Blend { case none, adds, darkens, covers }
    func made(
      _ vertex: String, _ fragment: String, _ blend: Blend,
      _ format: MTLPixelFormat = SkyPrinter.light,
      deep: Bool = true
    ) -> (any MTLRenderPipelineState)? {
      let how = MTLRenderPipelineDescriptor()
      how.vertexFunction = library.makeFunction(name: vertex)
      how.fragmentFunction = library.makeFunction(name: fragment)
      if deep { how.depthAttachmentPixelFormat = Self.depth }
      let colour = how.colorAttachments[0]
      colour?.pixelFormat = format
      colour?.isBlendingEnabled = blend != .none
      switch blend {
      case .none: break
      case .adds:
        colour?.sourceRGBBlendFactor = .one
        colour?.destinationRGBBlendFactor = .one
        colour?.sourceAlphaBlendFactor = .one
        colour?.destinationAlphaBlendFactor = .one
      case .darkens:
        colour?.sourceRGBBlendFactor = .zero
        colour?.destinationRGBBlendFactor = .oneMinusSourceAlpha
        colour?.sourceAlphaBlendFactor = .zero
        colour?.destinationAlphaBlendFactor = .one
      case .covers:
        colour?.sourceRGBBlendFactor = .one
        colour?.destinationRGBBlendFactor = .oneMinusSourceAlpha
        colour?.sourceAlphaBlendFactor = .one
        colour?.destinationAlphaBlendFactor = .oneMinusSourceAlpha
      }
      return try? device.makeRenderPipelineState(descriptor: how)
    }
    let near = MTLDepthStencilDescriptor()
    near.depthCompareFunction = .less
    near.isDepthWriteEnabled = true
    guard let star = made("skyStarPlace", "skyStarLook", .adds),
      let dust = made("skyStarPlace", "skyStarLook", .darkens),
      let lights = made("skyLightPlace", "skyLightLook", .adds),
      let other = made("skyOtherPlace", "skyOtherLook", .adds),
      let body = made("skyBodyPlace", "skyBodyLook", .covers),
      let mark = made("skyMarkPlace", "skyMarkLook", .none),
      let gas = made("skyWhole", "skyGas", .none, deep: false),
      let bright = made("skyWhole", "skyBright", .none, deep: false),
      let blur = made("skyWhole", "skyBlur", .none, deep: false),
      let together = made("skyWhole", "skyTogether", .none, Self.screen, deep: false),
      let falls = library.makeFunction(name: "skyTide"),
      let tide = try? device.makeComputePipelineState(function: falls),
      let solid = device.makeDepthStencilState(descriptor: near)
    else { return nil }
    (self.star, self.dust, self.lights, self.other) = (star, dust, lights, other)
    (self.body, self.mark, self.gas, self.bright) = (body, mark, gas, bright)
    (self.blur, self.together, self.tide, self.solid) = (blur, together, tide, solid)

    let length = SkyEngine.room * MemoryLayout<SkyPoint>.stride
    points = (0..<3).compactMap { _ in
      device.makeBuffer(length: length, options: .storageModeShared)
    }
    guard points.count == 3 else { return nil }
    others = Self.neighbours
    shapes = Self.shapes(device)
    Task { await generate() }
  }

  /// The stars, made away from the main thread: the opening needs them only when it bursts.
  private func generate() async {
    let g = await Self.galaxy()
    take(g)
    made?()
  }
  /// The stars are there: a sky that stands still has to be drawn once more.
  var made: (() -> Void)?
  @concurrent private nonisolated static func galaxy() async -> Galaxy { Galaxy.make() }
  private func take(_ g: Galaxy) {
    func layer(_ l: Galaxy.Layer) -> Layer? {
      let bytes = l.count * MemoryLayout<V4>.stride
      guard
        let orbit = device.makeBuffer(bytes: l.orbit, length: bytes, options: .storageModeShared),
        let about = device.makeBuffer(bytes: l.about, length: bytes, options: .storageModeShared)
      else { return nil }
      return Layer(orbit: orbit, about: about, count: l.count)
    }
    far = layer(g.far)
    web = layer(g.web)
    haze = layer(g.haze)
    lanes = layer(g.dust)
    knots = layer(g.knots)
    bright600 = g.bright
    main = layer(g.stars)
  }
  /// For a picture that is taken: the stars at once.
  func ready() { if main == nil { take(Galaxy.make()) } }

  /// Pixels for a point.
  func scale(_ level: Int) -> Double { [2, 1.5, 1.2][min(2, level)] }

  // MARK: a picture

  /// False when the card is still at work on the ones before: this one is left out.
  func draw(_ sky: SkyEngine, _ room: CGSize, _ scale: Double, level: Int, in view: MTKView) -> Bool
  {
    guard gate.wait(timeout: .now()) == .success else { return false }
    guard let buffer = queue.makeCommandBuffer(), let drawable = view.currentDrawable,
      draw(sky, room, scale, level: level, onto: drawable.texture, buffer)
    else {
      gate.signal()
      return false
    }
    let gate = gate
    buffer.addCompletedHandler { @Sendable _ in gate.signal() }
    buffer.present(drawable)
    buffer.commit()
    return true
  }

  func draw(
    _ sky: SkyEngine, _ room: CGSize, _ scale: Double, level: Int, onto screen: any MTLTexture,
    _ buffer: any MTLCommandBuffer
  ) -> Bool {
    guard let sheets = made(CGSize(width: screen.width, height: screen.height)) else {
      return false
    }
    turn = (turn + 1) % 3
    if sky.brightStars.isEmpty, !bright600.isEmpty { sky.brightStars = bright600 }
    let lightsBuffer = points[turn]
    var f = sky.compose(
      Float(room.width), Float(room.height), scale: Float(scale),
      into: lightsBuffer.contents().assumingMemoryBound(to: SkyPoint.self))
    if f.fall.x > 0, !falls(sky, f, buffer) { f.fall = V4() }

    // the gas, very small
    guard let clouds = pass(buffer, sheets.gas) else { return false }
    clouds.setRenderPipelineState(gas)
    clouds.setFragmentBytes(&f, length: MemoryLayout<SkyFrame>.stride, index: 0)
    clouds.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
    clouds.endEncoding()

    // everything that shines
    guard let e = pass(buffer, sheets.all, deep: sheets.deep) else { return false }
    e.setVertexBytes(&f, length: MemoryLayout<SkyFrame>.stride, index: 0)
    let shows = f.way.y > 0.02
    let isFalling = f.fall.x > 0
    // (Fewer stars, each brighter by the root of what is missing.)
    let most = Self.stars[min(2, level)]
    let share = Double(most) / Double(Self.stars[0])
    let more = Float((1 / share).squareRoot()) * 1.5
    e.setRenderPipelineState(star)
    put(e, far, sky.layers.far, near: 0, most: 4)
    if sky.layers.web > 0.004 { put(e, web, sky.layers.web, near: 0, most: 8) }
    drawOthers(e, sky)
    e.setRenderPipelineState(star)
    if shows {
      let d = sky.layers.disk
      let fall = isFalling ? 0 : nil as Int?
      put(e, haze, 0.05 * more * d, near: 0.3, most: 120, share: share, fall: fall)
      put(e, main, 0.62 * more * d, near: 0.16, most: 26, share: share, fall: fall)
      e.setRenderPipelineState(dust)
      put(e, lanes, 0.2, near: 0.3, most: 120, isDust: true, fall: fall)
      e.setRenderPipelineState(star)
      put(e, knots, 0.2 * d, near: 0.2, most: 60, tint: Glow.knot, fall: fall)
    }
    if isFalling, sky.layers.other > 0.005 {
      let l = sky.layers.other
      put(e, haze, 0.05 * more * l, near: 0.2, most: 60, share: share, fall: 1, at: sky.otherAt)
      put(e, main, 0.62 * more * l, near: 0.1, most: 20, share: share, fall: 1, at: sky.otherAt)
    }
    if sky.points > 0 {
      e.setRenderPipelineState(lights)
      e.setVertexBuffer(lightsBuffer, offset: 0, index: 1)
      e.drawPrimitives(type: .point, vertexStart: 0, vertexCount: sky.points)
    }
    if let m = sky.mark { drawMark(e, m) }
    if !sky.drawn.isEmpty {
      e.setRenderPipelineState(body)
      let count = min(24, sky.drawn.count)
      let length = count * MemoryLayout<SkyBody>.stride
      sky.drawn.withUnsafeBytes { bytes in
        guard let start = bytes.baseAddress else { return }
        e.setVertexBytes(start, length: length, index: 1)
        e.setFragmentBytes(start, length: length, index: 1)
      }
      e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: count)
    }
    e.endEncoding()

    // its glow
    guard
      wash(
        buffer, sheets.all, sheets.small, bright,
        { e in
          e.setFragmentBytes(&f, length: MemoryLayout<SkyFrame>.stride, index: 0)
        })
    else { return false }
    let (w, h) = (Float(sheets.small.width), Float(sheets.small.height))
    for i in 1..<3 {
      var across = SIMD2<Float>(Float(i) * 1.2 / w, 0)
      var down = SIMD2<Float>(0, Float(i) * 1.2 / h)
      guard
        wash(
          buffer, sheets.small, sheets.soft, blur,
          { $0.setFragmentBytes(&across, length: 8, index: 1) }),
        wash(
          buffer, sheets.soft, sheets.small, blur,
          { $0.setFragmentBytes(&down, length: 8, index: 1) })
      else { return false }
    }

    // all of it
    guard let last = pass(buffer, screen) else { return false }
    last.setRenderPipelineState(together)
    last.setFragmentBytes(&f, length: MemoryLayout<SkyFrame>.stride, index: 0)
    last.setFragmentTexture(sheets.all, index: 0)
    last.setFragmentTexture(sheets.small, index: 1)
    last.setFragmentTexture(sheets.gas, index: 2)
    last.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
    last.endEncoding()
    return true
  }

  private func pass(
    _ buffer: any MTLCommandBuffer, _ onto: any MTLTexture, deep: (any MTLTexture)? = nil
  ) -> (any MTLRenderCommandEncoder)? {
    let how = MTLRenderPassDescriptor()
    how.colorAttachments[0].texture = onto
    how.colorAttachments[0].loadAction = deep == nil ? .dontCare : .clear
    how.colorAttachments[0].storeAction = .store
    how.colorAttachments[0].clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 1)
    if let deep {
      how.depthAttachment.texture = deep
      how.depthAttachment.loadAction = .clear
      how.depthAttachment.storeAction = .dontCare
      how.depthAttachment.clearDepth = 1
    }
    return buffer.makeRenderCommandEncoder(descriptor: how)
  }
  private func wash(
    _ buffer: any MTLCommandBuffer, _ from: any MTLTexture, _ onto: any MTLTexture,
    _ how: any MTLRenderPipelineState, _ tell: (any MTLRenderCommandEncoder) -> Void
  ) -> Bool {
    guard let e = pass(buffer, onto) else { return false }
    e.setRenderPipelineState(how)
    e.setFragmentTexture(from, index: 0)
    tell(e)
    e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
    e.endEncoding()
    return true
  }

  private func put(
    _ e: any MTLRenderCommandEncoder, _ layer: Layer?, _ light: Float, near: Float, most: Float,
    share: Double = 1, isDust: Bool = false, tint: V3? = nil, fall: Int? = nil, at: V3 = V3()
  ) {
    guard let layer, light > 0.0005 else { return }
    let falls = fall.flatMap { $0 < layer.falls.count ? layer.falls[$0] : nil }
    if fall != nil, falls == nil { return }
    var l = SkyLayer(
      light: V4(light, isDust ? 1 : 0, near, tint == nil ? 0 : 1), tint: V4(tint ?? V3(1, 1, 1), 0),
      at: V4(at, 1), size: V4(1.2, most, falls == nil ? 0 : 1, 0))
    e.setVertexBytes(&l, length: MemoryLayout<SkyLayer>.stride, index: 1)
    e.setFragmentBytes(&l, length: MemoryLayout<SkyLayer>.stride, index: 1)
    e.setVertexBuffer(layer.orbit, offset: 0, index: 2)
    e.setVertexBuffer(layer.about, offset: 0, index: 3)
    e.setVertexBuffer(falls ?? layer.orbit, offset: 0, index: 4)
    e.drawPrimitives(type: .point, vertexStart: 0, vertexCount: Int(Double(layer.count) * share))
  }

  private func drawOthers(_ e: any MTLRenderCommandEncoder, _ sky: SkyEngine) {
    for i in others.indices { others[i].colour.w = sky.neighbours[i] }
    guard others.contains(where: { $0.colour.w > 0.002 }) else { return }
    e.setRenderPipelineState(other)
    others.withUnsafeBytes { bytes in
      if let start = bytes.baseAddress { e.setVertexBytes(start, length: bytes.count, index: 1) }
    }
    e.drawPrimitives(
      type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: others.count)
  }

  private func drawMark(_ e: any MTLRenderCommandEncoder, _ m: SkyMark) {
    guard let shapes else { return }
    e.setRenderPipelineState(mark)
    e.setDepthStencilState(solid)
    func put(
      _ s: Shape, _ stands: M4, _ light: UInt32, _ dark: UInt32, _ gain: Float, _ drawn: Float
    ) {
      var how = MarkHow(
        stands: stands, light: V4(Glow.light(light), 0), dark: V4(Glow.light(dark), 0),
        how: V4(gain, drawn, 0, 0))
      e.setVertexBytes(&how, length: MemoryLayout<MarkHow>.stride, index: 1)
      e.setFragmentBytes(&how, length: MemoryLayout<MarkHow>.stride, index: 1)
      e.setVertexBuffer(s.points, offset: 0, index: 2)
      e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: s.count)
    }
    put(shapes.star, m.star, 0xFFE0A0, 0xE9A03C, m.gain, 9)
    if m.drawn > 0 { put(shapes.ring, m.ring, 0xB9ADFF, 0x5A45C8, 1, m.drawn >= 1 ? 9 : m.drawn) }
    if m.hasMoons {
      put(shapes.moon, m.moon, 0xE6E0FF, 0x7A68D8, 1, 9)
      put(shapes.small, m.small, 0xFFFFFF, 0xB9B0FF, 1, 9)
    }
  }

  // MARK: a collision

  private func falls(_ sky: SkyEngine, _ f: SkyFrame, _ buffer: any MTLCommandBuffer) -> Bool {
    guard let c = sky.collision, main != nil else { return false }
    let isNew = collision != sky.collisions
    if isNew {
      guard room() else { return false }
      collision = sky.collisions
      hasLanded = false
    }
    let lands = sky.isLanding
    let steps = hasLanded || c.owed <= 0 ? 0 : min(8, Int((c.owed / 0.011).rounded(.up)))
    guard isNew || steps > 0 || (lands && !hasLanded) else { return true }
    guard let e = buffer.makeComputeCommandEncoder() else { return false }
    e.setComputePipelineState(tide)
    func all(_ what: UInt32, _ n: Int, _ h: Float) {
      for g in 0..<2 {
        // (Each galaxy falls seen from its own heart. Where they land, both are seen from ours.)
        let side: Float = what == 2 ? Float(g) : g == 0 ? 1 : -1
        var how = TideHow()
        how.own = V4(g == 0 ? Collision.haloes.ours : Collision.haloes.other, 0)
        how.other = V4(g == 0 ? Collision.haloes.other : Collision.haloes.ours, 0)
        how.at = V4(c.core * side, 0)
        how.falls = V4(g == 0 ? c.falls.ours : c.falls.other, 0)
        if g == 1 {
          how.lies0 = V4(Collision.lies.0, 0)
          how.lies1 = V4(Collision.lies.1, 0)
          how.lies2 = V4(Collision.lies.2, 0)
        }
        how.time = V4(f.screen.z, h, g == 0 ? 1 : Collision.size, Float(n))
        for layer in g == 0 ? [haze, main, lanes, knots] : [haze, main] {
          guard let layer, g < layer.falls.count else { continue }
          how.what = SIMD4(what, UInt32(layer.count), 0, 0)
          e.setBytes(&how, length: MemoryLayout<TideHow>.stride, index: 0)
          e.setBuffer(layer.orbit, offset: 0, index: 1)
          e.setBuffer(layer.about, offset: 0, index: 2)
          e.setBuffer(layer.falls[g], offset: 0, index: 3)
          let wide = tide.threadExecutionWidth
          e.dispatchThreadgroups(
            MTLSize(width: (layer.count + wide - 1) / wide, height: 1, depth: 1),
            threadsPerThreadgroup: MTLSize(width: wide, height: 1, depth: 1))
        }
      }
    }
    if isNew { all(1, 0, 0) }
    if steps > 0 { all(0, steps, min(c.owed / Float(steps), 0.0176)) }
    if lands, !hasLanded {
      all(2, 0, 0)
      hasLanded = true
    }
    e.endEncoding()
    sky.fallen()
    return true
  }
  /// Room for where each star is, made with the first collision and kept.
  private func room() -> Bool {
    func grow(_ layer: inout Layer?, _ n: Int) -> Bool {
      guard var l = layer else { return false }
      while l.falls.count < n {
        guard let b = device.makeBuffer(length: l.count * 32, options: .storageModePrivate) else {
          return false
        }
        l.falls.append(b)
      }
      layer = l
      return true
    }
    return grow(&haze, 2) && grow(&main, 2) && grow(&lanes, 1) && grow(&knots, 1)
  }

  // MARK: paper to draw on

  private func made(_ size: CGSize) -> Sheets? {
    if let sheets, sheets.size == size { return sheets }
    func sheet(_ by: Int, _ format: MTLPixelFormat = SkyPrinter.light) -> (any MTLTexture)? {
      let how = MTLTextureDescriptor.texture2DDescriptor(
        pixelFormat: format, width: max(2, Int(size.width) / by),
        height: max(2, Int(size.height) / by), mipmapped: false)
      how.usage = [.renderTarget, .shaderRead]
      how.storageMode = .private
      if format == Self.depth {
        how.usage = .renderTarget
        #if !targetEnvironment(simulator)
          how.storageMode = .memoryless
        #endif
      }
      return device.makeTexture(descriptor: how)
    }
    guard let all = sheet(1), let deep = sheet(1, Self.depth), let small = sheet(4),
      let soft = sheet(4), let gas = sheet(9)
    else { return nil }
    sheets = Sheets(size: size, all: all, deep: deep, small: small, soft: soft, gas: gas)
    return sheets
  }

  // MARK: what stands in it

  private static let neighbours: [Other] = {
    let all: [(V3, Float, Float, Float, UInt32, V3)] = [
      (V3(0.2, -0.24, -3.05), 0.55, 0, 0.3, 0xA9CBFF, V3(0.3, 0.8, 0.52)),
      (V3(2.4, 1.1, -2.6), 0.32, 1, 0.2, 0xFFD9A0, V3(0.2, 1, 0.3)),
      (V3(-3.2, -0.6, -1.2), 0.42, 2, 0.6, 0xFFB3C8, V3(0.6, 0.7, 0.2)),
      (V3(1.7, -1.5, 1.4), 0.22, 2, 0.9, 0xA8ECD9, V3(0.1, 1, -0.6)),
      (V3(3.7, 2.2, -5), 0.9, 0, 0.8, 0xC3B2FF, V3(0.8, 0.5, 0.5)),
      (V3(-5, 2.8, -4.5), 0.8, 0, 0.55, 0xFFD9A0, V3(-0.2, 0.6, 1)),
      (V3(4.8, -2.4, -2), 0.5, 1, 0.4, 0xC3B2FF, V3(1, 0.3, 0.2)),
      (V3(-2.2, 3.4, -6), 0.6, 0, 0.1, 0xA8ECD9, V3(0.3, 0.3, 1)),
    ]
    return all.map { at, radius, kind, seed, colour, normal in
      let n = normal.unit
      let side = V3(0, 0, 1).cross(n).unit
      return Other(
        at: V4(at, radius), side: V4(side, kind), up: V4(n.cross(side), seed),
        colour: V4(Glow.light(colour), 1))
    }
  }()

  private static func shapes(
    _ device: any MTLDevice
  ) -> (star: Shape, ring: Shape, moon: Shape, small: Shape)? {
    func shape(_ solid: Solid) -> Shape? {
      device.makeBuffer(
        bytes: solid.all, length: solid.all.count * 4, options: .storageModeShared
      ).map { Shape(points: $0, count: solid.all.count / 7) }
    }
    guard let star = shape(.star), let ring = shape(.ring), let moon = shape(.ball(0.34)),
      let small = shape(.ball(0.2))
    else { return nil }
    return (star, ring, moon, small)
  }
}
