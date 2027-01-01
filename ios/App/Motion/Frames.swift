#if STEPS
  import MetalKit
  import UIKit

  /// Any moment of the sky as a picture, for the tests: nothing of it is seen on a screen.
  enum Frames {
    /// The opening after so many seconds.
    static func opening(at seconds: Double, size: CGSize) -> UIImage? {
      let engine = SkyEngine()
      engine.film = Float(seconds * 1000)
      return picture(engine, size)
    }
    /// A place, and something that happens there, so many seconds after it began. `days` and `planets` are made up.
    static func sky(
      _ spot: SkyEngine.Spot, event: SkyEngine.Happening? = nil, at seconds: Double = 0,
      size: CGSize
    ) -> UIImage? {
      let engine = full(spot)
      if let event { engine.fire(event, number: 3) }
      run(engine, seconds)
      return picture(engine, size)
    }
    /// Two galaxies, so many seconds after they began to fall. Every step is taken on the card.
    static func collision(at seconds: Double, size: CGSize) -> UIImage? {
      let engine = full(.watch)
      engine.collide()
      var last: UIImage?
      var t = 0.0
      while t < seconds {
        engine.move(1.0 / 20)
        t += 1.0 / 20
        last = picture(engine, size, scale: 1)
      }
      return last
    }

    private static func full(_ spot: SkyEngine.Spot) -> SkyEngine {
      let engine = SkyEngine()
      engine.planets(
        [("one", 0.5, true), ("two", 0.8, false), ("three", 0.4, false), ("four", 0.6, false)],
        at: true)
      engine.days = (0..<22).map { $0 % 6 == 4 ? 0.5 : 1 }
      engine.go(spot, now: true)
      return engine
    }
    private static func run(_ engine: SkyEngine, _ seconds: Double) {
      var left = seconds
      while left > 0 {
        engine.move(min(left, 1.0 / 60))
        left -= 1.0 / 60
      }
    }
    private static func picture(_ engine: SkyEngine, _ size: CGSize, scale: Double = 2) -> UIImage?
    {
      guard let printer = SkyPrinter.shared, let queue = printer.device.makeCommandQueue(),
        let buffer = queue.makeCommandBuffer()
      else { return nil }
      printer.ready()
      let (width, height) = (Int(size.width * scale), Int(size.height * scale))
      let like = MTLTextureDescriptor.texture2DDescriptor(
        pixelFormat: SkyPrinter.screen, width: width, height: height, mipmapped: false)
      like.usage = .renderTarget
      like.storageMode = .shared
      guard let whole = printer.device.makeTexture(descriptor: like),
        printer.draw(engine, size, scale, level: 0, onto: whole, buffer)
      else { return nil }
      buffer.commit()
      buffer.waitUntilCompleted()
      var bytes = [UInt8](repeating: 0, count: width * height * 4)
      let layout =
        CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
      return bytes.withUnsafeMutableBytes { raw -> UIImage? in
        guard let start = raw.baseAddress, let space = CGColorSpace(name: CGColorSpace.sRGB) else {
          return nil
        }
        whole.getBytes(
          start, bytesPerRow: width * 4, from: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0)
        let pen = CGContext(
          data: start, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
          space: space, bitmapInfo: layout)
        return pen?.makeImage().map { UIImage(cgImage: $0, scale: scale, orientation: .up) }
      }
    }
  }
#endif
