import SwiftUI
import Wire

/// The bar at the foot and the plus beside it, of one piece of glass. It draws together to the page one is on when one
/// scrolls down, and goes when the keyboard comes.
struct FootBar: View {
  let desk: Desk
  @Environment(\.dynamicTypeSize) private var size
  @Namespace private var glass

  var body: some View {
    let small = desk.bar.isSmall
    GlassEffectContainer(spacing: 6) {
      HStack(spacing: 9) {
        HStack(spacing: 0) {
          ForEach(Tab.allCases) { tab in
            if !small || tab == desk.place.tab { key(tab, small: small) }
          }
        }
        .padding(4)
        .frame(height: 62)
        .frame(maxWidth: small ? 62 : .infinity)
        .glassEffect(.regular.interactive(), in: .capsule)
        .glassEffectID("bar", in: glass)
        if small { Spacer(minLength: 0) }
        RoundKey(.plus, "Add", size: 62, gold: true) { desk.plus() }
          .scaleEffect(small ? 0.86 : 1)
          .accessibilityIdentifier("plus")
      }
    }
    .padding(.horizontal, 16)
    .padding(.bottom, 22)
    .frame(maxHeight: .infinity, alignment: .bottom)
    .ignoresSafeArea()
    .offset(y: desk.barIsDown && !Moves.isStill ? 130 : 0)
    .opacity(desk.barIsDown ? 0 : 1)
    .allowsHitTesting(!desk.barIsDown)
    .accessibilityHidden(desk.barIsDown)
    .animation(Moves.by(.settle), value: small)
    .animation(Moves.by(.settle), value: desk.barIsDown)
    .animation(Moves.by(.slide), value: desk.place.tab)
  }

  private func key(_ tab: Tab, small: Bool) -> some View {
    let on = desk.place.tab == tab
    return Button {
      if small { return desk.bar.open() }
      desk.go(tab.place)
    } label: {
      VStack(spacing: 2) {
        Glyph(tab.sign, size.isAccessibilitySize ? 26 : 23, weight: 1.9)
        if !small, !size.isAccessibilitySize {
          Text(tab.name).font(.system(size: 10, weight: on ? .semibold : .medium)).lineLimit(1)
        }
      }
      .foregroundStyle(on ? Hue.goldBright : Hue.text)
      .frame(maxWidth: .infinity).frame(height: 54)
      .background {
        if on {
          Capsule().fill(.white.opacity(0.13)).matchedGeometryEffect(id: "thumb", in: glass)
        }
      }
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(tab.name)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityShowsLargeContentViewer { Text(tab.name) }
    .accessibilityIdentifier("tab-\(tab.rawValue)")
  }
}

/// What one did: glass over the bar, or over the keyboard. A gold line under it runs out.
struct ToastView: View {
  let messages: Messages
  let keyboard: CGFloat
  @State private var pulled: CGFloat = 0

  var body: some View {
    VStack {
      Spacer(minLength: 0)
      if let message = messages.shown {
        capsule(message)
          .id(message.text)
          .offset(y: max(0, pulled))
          .gesture(
            DragGesture(minimumDistance: 6)
              .onChanged { pulled = $0.translation.height }
              .onEnded {
                if $0.translation.height > 18 { messages.putAway() }
                pulled = 0
              }
          )
          .transition(
            Moves.isStill
              ? .opacity
              : .asymmetric(
                insertion: .scale(scale: 0.86).combined(with: .offset(y: 48)).combined(
                  with: .opacity),
                removal: .offset(y: 40).combined(with: .opacity)))
      }
    }
    .padding(.horizontal, 16)
    .padding(.bottom, keyboard > 0 ? keyboard + 12 : 100)
    .ignoresSafeArea()
    .animation(Moves.by(.slide), value: messages.shown?.text)
    .onChange(of: messages.shown?.text) {
      if let shown = messages.shown { AccessibilityNotification.Announcement(shown.text).post() }
    }
  }

  private func capsule(_ message: Messages.Message) -> some View {
    HStack(spacing: 8) {
      VStack(alignment: .leading, spacing: 0) {
        Text(message.text).font(.system(.subheadline, weight: .semibold))
          .accessibilityIdentifier("said")
        if let about = message.about { Text(about).font(.small).foregroundStyle(Hue.faint) }
      }
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      if let button = message.button {
        Button {
          messages.pressButton()
        } label: {
          Text(button.label).font(.system(.subheadline, weight: .semibold))
            .foregroundStyle(Hue.goldBright)
            .padding(.horizontal, 16).frame(minHeight: 44)
            .waits(messages.isWorking)
        }
        .buttonStyle(Gives())
      }
    }
    .foregroundStyle(Hue.text)
    .padding(EdgeInsets(top: 5, leading: 20, bottom: 5, trailing: 6))
    .frame(minHeight: 54)
    .overlay(alignment: .bottom) {
      if let end = messages.goesAt { RunsOut(until: end).id(message.text) }
    }
    .clipShape(.rect(cornerRadius: 27))
    .glassy(Color(hex: 0x18133C).opacity(0.75), in: .rect(cornerRadius: 27), gives: false)
  }
}

/// How long it stays.
private struct RunsOut: View {
  let until: ContinuousClock.Instant
  @State private var left = 1.0
  var body: some View {
    Hue.gold.frame(height: 2)
      .scaleEffect(x: left, anchor: .leading)
      .onAppear {
        guard !Moves.isStill else { return }
        let time = ContinuousClock.now.duration(to: until) / .seconds(1)
        withAnimation(.linear(duration: max(0, time))) { left = 0 }
      }
      .accessibilityHidden(true)
  }
}
