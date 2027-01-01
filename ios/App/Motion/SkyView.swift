import MetalKit
import SwiftUI

/// The sky on the screen. It draws while something moves, as often as that needs, and not at all when nobody sees it.
struct SkyView: UIViewRepresentable {
  let sky: Sky

  func makeCoordinator() -> SkyDriver { SkyDriver(sky) }
  func makeUIView(context: Context) -> MTKView {
    let view = MTKView(frame: .zero, device: SkyPrinter.shared?.device)
    view.colorPixelFormat = SkyPrinter.screen
    view.autoResizeDrawable = false
    view.isOpaque = true
    // (Until the first picture is there, the launch picture goes on.)
    view.backgroundColor = UIColor(red: 7 / 255, green: 6 / 255, blue: 21 / 255, alpha: 1)
    (view.layer as? CAMetalLayer)?.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
    view.isUserInteractionEnabled = false
    view.delegate = context.coordinator
    context.coordinator.begin(view)
    return view
  }
  func updateUIView(_ view: MTKView, context: Context) {}
  static func dismantleUIView(_ view: MTKView, coordinator: SkyDriver) {
    view.isPaused = true
    coordinator.end()
  }
}

final class SkyDriver: NSObject, MTKViewDelegate {
  private let sky: Sky
  private weak var view: MTKView?
  private var last: CFTimeInterval?
  private var isBehind = false
  private var isNew = true
  private var slow = (frames: 0, seconds: 0.0)
  /// How many of the pixels and stars: 0 all.
  private var level = SkyPrinter.firstLevel

  init(_ sky: Sky) { self.sky = sky }

  func begin(_ view: MTKView) {
    self.view = view
    sky.wakes = { [weak self] in self?.wake() }
    SkyPrinter.shared?.made = { [weak self] in self?.wake() }
    let all = NotificationCenter.default
    all.addObserver(
      self, selector: #selector(goesBehind), name: UIApplication.didEnterBackgroundNotification,
      object: nil)
    all.addObserver(
      self, selector: #selector(comesBack), name: UIApplication.willEnterForegroundNotification,
      object: nil)
    all.addObserver(
      self, selector: #selector(comesBack),
      name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
  }
  func end() {
    sky.wakes = nil
    NotificationCenter.default.removeObserver(self)
  }
  @objc private func goesBehind() {
    isBehind = true
    view?.isPaused = true
  }
  @objc private func comesBack() {
    isBehind = false
    wake()
  }
  /// Something is new: one picture at least.
  private func wake() {
    isNew = true
    guard !isBehind, !sky.isPaused, let view, view.isPaused else { return }
    last = nil
    view.isPaused = false
  }

  func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}
  func draw(in view: MTKView) {
    let room = view.bounds.size
    guard room.width > 1, let printer = SkyPrinter.shared else { return }
    let level = sky.quality.level ?? level
    let scale = printer.scale(level)
    let pixels = CGSize(
      width: (room.width * scale).rounded(), height: (room.height * scale).rounded())
    if view.drawableSize != pixels { view.drawableSize = pixels }
    sky.size = room

    let now = CACurrentMediaTime()
    let passed = now - (last ?? now)
    last = now
    sky.move(passed)
    if printer.draw(sky.engine, room, scale, level: level, in: view) { isNew = false }

    let rate = sky.rate
    if rate == 0, !isNew {
      view.isPaused = true
    } else {
      let wanted = rate == 0 ? 30 : rate
      if view.preferredFramesPerSecond != wanted { view.preferredFramesPerSecond = wanted }
    }
    measure(passed, rate)
  }

  /// An older phone that can't keep up gets fewer stars and pixels, never a slower movement.
  private func measure(_ seconds: Double, _ rate: Int) {
    guard rate >= 60, level < 2, sky.quality == .auto, seconds > 0, seconds < 0.2 else { return }
    slow.frames += 1
    slow.seconds += seconds
    guard slow.seconds >= 2 else { return }
    if slow.seconds / Double(slow.frames) > 0.02 { level += 1 }
    slow = (0, 0)
  }
}
