import SwiftUI

/// How Stellar opens. The sky itself plays it (`Film`); this is the touch that ends it.
struct Opening: View {
  let sky: Sky
  let done: () -> Void
  @State private var isOver = false

  init(sky: Sky, done: @escaping () -> Void) {
    self.sky = sky
    self.done = done
  }

  var body: some View {
    if !isOver {
      Color.clear
        .contentShape(.rect)
        .onTapGesture { sky.endFilm() }
        .accessibilityHidden(true)
        .onAppear {
          sky.open {
            isOver = true
            done()
          }
        }
    }
  }
}
