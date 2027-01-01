import SwiftUI

/// Ten keys of glass and two beside the 0.
struct Keypad: View {
  enum Special: Equatable {
    case none
    case word(String)
    case face
  }
  var special = Special.none
  var rests = false
  let digit: @MainActor (Int) -> Void
  let other: @MainActor () -> Void
  let delete: @MainActor () -> Void

  var body: some View {
    GlassEffectContainer(spacing: 8) {
      Grid(horizontalSpacing: 24, verticalSpacing: 13) {
        ForEach(0..<3) { row in
          GridRow { ForEach(1..<4) { number(row * 3 + $0) } }
        }
        GridRow {
          switch special {
          case .none: Color.clear.frame(width: 78, height: 1)
          case .word(let word): inWords(word) { other() }
          case .face:
            button(glass: false) {
              Glyph(.face, 32, weight: 1.6)
            } action: {
              other()
            }
            .accessibilityLabel("Face ID")
          }
          number(0)
          inWords("Delete") { delete() }
        }
      }
    }
    .foregroundStyle(Hue.text)
    .dynamicTypeSize(...DynamicTypeSize.large)
  }

  private func number(_ digit: Int) -> some View {
    button(glass: true) {
      Text(String(digit)).font(.system(size: 32))
    } action: {
      self.digit(digit)
    }
    .disabled(rests)
    .opacity(rests ? 0.4 : 1)
  }
  private func inWords(_ word: String, action: @escaping @MainActor () -> Void) -> some View {
    button(glass: false) {
      Text(word).font(.system(size: 16, weight: .medium)).lineLimit(1)
    } action: {
      action()
    }
  }
  private func button(
    glass: Bool, @ViewBuilder label: () -> some View, action: @escaping @MainActor () -> Void
  ) -> some View {
    Button {
      Haptics.shared.play(.tick)
      Sounds.shared.play(.tick)
      action()
    } label: {
      if glass {
        label().frame(width: 78, height: 78).glassy(in: .circle)
      } else {
        label().frame(width: 78, height: 78).contentShape(.circle)
      }
    }
    .buttonStyle(KeyGives())
  }
}

/// (A digit has its own tick, so the key gives without another.)
private struct KeyGives: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed && !Moves.isStill ? 0.93 : 1)
      .brightness(configuration.isPressed ? 0.15 : 0)
      .animation(.press, value: configuration.isPressed)
  }
}

/// Dots, a line under them and keys, for a passcode of any kind. `full` hears each code that fills them.
struct CodePad: View {
  @Binding var code: [Int]
  let digits: Int
  var said = ""
  var shaken = 0
  var special = Keypad.Special.none
  var rests = false
  var checks = false
  var gone = false
  let other: @MainActor () -> Void
  let full: @MainActor (String) -> Void

  var body: some View {
    VStack(spacing: 0) {
      LockDots(filled: code.count, of: digits, shaken: shaken, isChecking: checks, isGone: gone)
        .frame(height: 30)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(code.count) of \(digits) digits")
      Text(said).font(.subheadline).foregroundStyle(Hue.label)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(minHeight: 24)
        .padding(.top, 12).padding(.bottom, 14)
        .padding(.horizontal, 24)
        .accessibilityIdentifier("code-said")
      Keypad(special: special, rests: rests) {
        type($0)
      } other: {
        other()
      } delete: {
        takeBack()
      }
      .opacity(gone ? 0 : 1)
      .animation(.easeOut(duration: 0.25), value: gone)
    }
    .typesDigits {
      type($0)
    } delete: {
      takeBack()
    }
  }
  private func takeBack() { if !checks, !gone { _ = code.popLast() } }
  private func type(_ digit: Int) {
    guard !checks, !gone, !rests, code.count < digits else { return }
    code.append(digit)
    guard code.count == digits else { return }
    let typed = code.map(String.init).joined()
    Task {
      // (the last dot is seen full)
      if !Moves.isStill { try? await Task.sleep(for: .milliseconds(150)) }
      full(typed)
    }
  }
}

/// A hardware keyboard types digits, too.
extension View {
  func typesDigits(
    _ digit: @escaping @MainActor (Int) -> Void, delete: @escaping @MainActor () -> Void
  ) -> some View { modifier(TypesDigits(digit: digit, delete: delete)) }
}
private struct TypesDigits: ViewModifier {
  let digit: @MainActor (Int) -> Void
  let delete: @MainActor () -> Void
  @FocusState private var has: Bool
  func body(content: Content) -> some View {
    content
      .focusable()
      .focusEffectDisabled()
      .focused($has)
      .onAppear { has = true }
      .onKeyPress(characters: .decimalDigits) { press in
        guard let number = Int(press.characters) else { return .ignored }
        digit(number)
        return .handled
      }
      .onKeyPress(.delete) {
        delete()
        return .handled
      }
  }
}
