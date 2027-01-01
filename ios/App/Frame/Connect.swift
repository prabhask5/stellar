import Core
import Observation
import SwiftUI
import Wire

/// Where is the planner, and with what token? Only the heart of the galaxy shines; when both are right the lights come
/// on.
struct ConnectPage: View {
  let desk: Desk
  @FocusState private var writes: ConnectModel.Field?

  var body: some View {
    @Bindable var model = desk.connect
    ScrollView {
      VStack(spacing: 22) {
        Spacer(minLength: 120)
        Text("Stellar").font(.pageTitle).tracking(-0.8)
          .accessibilityAddTraits(.isHeader)
        VStack(alignment: .leading, spacing: 14) {
          Entry(
            label: "Address", hint: "planner.example.com", text: $model.addressText,
            state: model.address, said: model.addressSaid
          ) { model.look() }
          .focused($writes, equals: .address)
          .textContentType(.URL).keyboardType(.URL).submitLabel(.next)
          .onSubmit { model.look() }
          Entry(
            label: "Token", hint: "sp_…", text: $model.tokenText, state: model.token,
            said: model.tokenSaid, secret: true
          ) { model.connect(desk) }
          .focused($writes, equals: .token)
          .submitLabel(.go)
          .onSubmit { model.connect(desk) }
          if model.leaves != nil {
            Key("Let them go, and connect", .red) { model.connect(desk) }
          }
        }
        .padding(EdgeInsets(top: 20, leading: 18, bottom: 20, trailing: 18))
        .plate(corner: 34)
      }
      .padding(.horizontal, 14).padding(.bottom, 24)
      .containerRelativeFrame(.vertical, alignment: .bottom) { high, _ in high - desk.keyboard }
      .opacity(model.token == .right ? 0 : 1)
      .scaleEffect(model.token == .right && !Moves.isStill ? 1.15 : 1)
      .animation(Moves.by(.easeOut(duration: 0.6)), value: model.token == .right)
    }
    .scrollIndicators(.hidden)
    .scrollBounceBehavior(.basedOnSize)
    .scrollDismissesKeyboard(.interactively)
    .foregroundStyle(Hue.text)
    .overlay(alignment: .topLeading) {
      if desk.planner.account != nil, model.token != .right {
        // (a token that was stopped: what is on the phone can go on being read)
        RoundKey(.left, "Back") {
          desk.before = nil
          desk.sky.go(desk.spot)
        }
        .padding(.leading, 16).padding(.top, 6)
      }
    }
    .onChange(of: writes) { was, now in
      if was == .address, now != .address { model.look() }
      if was == .token, now == nil { model.connect(desk) }
    }
    .onChange(of: model.address) { _, state in
      guard state == .right else { return }
      Haptics.shared.play(.tap)
      if !model.tokenText.isEmpty {
        model.connect(desk)
      } else if writes != nil {
        writes = .token
      }
    }
  }
}

@MainActor @Observable final class ConnectModel {
  enum Field: Hashable { case address, token }
  enum State: Equatable { case open, asks, right, wrong }

  var addressText = "" { didSet { if addressText != oldValue, !isTidying { changed() } } }
  var tokenText = "" {
    didSet {
      if tokenText != oldValue, token != .asks {
        token = .open
        tokenSaid = ""
      }
    }
  }
  private(set) var address = State.open
  private(set) var token = State.open
  private(set) var addressSaid = ""
  private(set) var tokenSaid = ""
  private(set) var found: Address?
  /// What is on the phone is of another planner: so many changes wait for that one.
  private(set) var leaves: Int?
  /// What was typed is written as the address it is: nobody has to look at it again.
  @ObservationIgnored private var isTidying = false
  @ObservationIgnored private var asking: Task<Void, Never>?
  @ObservationIgnored private let planner: Planner

  init(_ planner: Planner) {
    self.planner = planner
    if let address = planner.account?.address { addressText = address.name }
  }

  private func changed() {
    asking?.cancel()
    address = .open
    addressSaid = ""
    found = nil
  }

  /// Is a planner there? Asked as the field is left. With no signal it is asked again by itself.
  func look() {
    guard address == .open || address == .wrong,
      !addressText.trimmingCharacters(in: .whitespaces).isEmpty
    else {
      return
    }
    let at: Address
    do throws(Address.Wrong) { at = try Address(typed: addressText) } catch {
      return wrong(
        error == .notSafe
          ? "It has to begin with https." : "Nothing answers there. Look at the address again.")
    }
    address = .asks
    asking = Task {
      while !Task.isCancelled {
        do throws(NotThisOne) {
          _ = try await planner.look(at: at)
          guard !Task.isCancelled else { return }
          found = at
          isTidying = true
          addressText = at.name
          isTidying = false
          address = .right
          addressSaid = ""
          return
        } catch {
          guard !Task.isCancelled else { return }
          switch error {
          case .trouble(.noSignal):
            addressSaid = "No signal. Look at it again when there is."
            address = .wrong
            try? await Task.sleep(for: .seconds(2))
            continue
          case .notSetUp:
            wrong(
              "This planner is new. Set it up in your browser, then come back with its token.")
          case .gate: wrong("A sign-in page stands before it. /api has to be open.")
          case .tooNew: wrong("It is newer than this app. Install the app’s new version first.")
          case .another, .nothing, .trouble:
            wrong("Nothing answers there. Look at the address again.")
          }
          return
        }
      }
    }
  }
  private func wrong(_ text: String) {
    address = .wrong
    addressSaid = text
    Haptics.shared.play(.error)
    AccessibilityNotification.Announcement(text).post()
  }

  /// This iPhone becomes a device of the owner's: the answer is whether the token is right.
  func connect(_ desk: Desk) {
    guard token == .open || token == .wrong, !tokenText.isEmpty else { return }
    guard let typed = Account.token(typed: tokenText, begins: "sp_") else {
      return refuse("That is not a token. It begins with sp_.")
    }
    guard let found else { return look() }
    token = .asks
    Task {
      do throws(Planner.NotConnected) {
        try await planner.connect(
          Account(address: found, token: typed), name: UIDevice.current.name,
          leaving: leaves != nil)
        leaves = nil
        token = .right
        desk.connected()
      } catch {
        switch error {
        case .trouble(.signedOut): refuse("Your planner doesn’t know this token.")
        case .trouble(.noSignal): refuse("No signal. Try it again when there is.")
        case .trouble: refuse("Your server isn’t answering.")
        case .another(let waiting):
          leaves = waiting
          refuse(
            waiting == 1
              ? "This is another planner than before. 1 change has not been sent to the old one."
              : "This is another planner than before. \(waiting) changes have not been sent to the old one."
          )
        case .notKept: refuse("This iPhone has no room left to keep it.")
        }
      }
    }
  }
  /// Nothing that was typed stays.
  func forget() {
    asking?.cancel()
    tokenText = ""
    token = .open
    tokenSaid = ""
    leaves = nil
    addressText = planner.account?.address.name ?? ""
    changed()
  }
  private func refuse(_ text: String) {
    token = .wrong
    tokenSaid = text
    Haptics.shared.play(.error)
    AccessibilityNotification.Announcement(text).post()
  }

  #if STEPS
    /// A moment of it, for its pictures.
    func pretend(
      _ address: State, _ said: String = "", token: State = .open, _ tokenSaid: String = ""
    ) {
      self.address = address
      addressSaid = said
      self.token = token
      self.tokenSaid = tokenSaid
    }
  #endif
}

/// A label, a field with *Paste* or a tick in it, and what is wrong under it.
private struct Entry: View {
  let label: String
  let hint: String
  @Binding var text: String
  let state: ConnectModel.State
  let said: String
  var secret = false
  let pasted: @MainActor () -> Void
  @FocusState private var writes: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(label).font(.group).foregroundStyle(Hue.label).padding(.leading, 6)
        .accessibilityHidden(true)
      HStack(spacing: 6) {
        Group {
          if secret {
            SecureField(label, text: $text, prompt: prompt)
          } else {
            TextField(label, text: $text, prompt: prompt)
          }
        }
        .tint(Hue.gold)
        .autocorrectionDisabled().textInputAutocapitalization(.never)
        .focused($writes)
        .accessibilityLabel(label)
        .accessibilityHint(said)
        switch state {
        case .asks: WaitMark().foregroundStyle(Hue.gold).padding(.trailing, 10)
        case .right:
          Glyph(.check, 20, weight: 2.4).foregroundStyle(Hue.gold).padding(.trailing, 12)
            .transition(.scale(scale: 0.3).combined(with: .opacity))
        case .open, .wrong:
          PasteButton(payloadType: String.self) { all in
            Task { @MainActor in
              guard let first = all.first else { return }
              text = first.trimmingCharacters(in: .whitespacesAndNewlines)
              pasted()
            }
          }
          .labelStyle(.titleOnly)
          .buttonBorderShape(.capsule)
          .tint(Color(hex: 0x3A3560))
          .controlSize(.small)
        }
      }
      .padding(.leading, 16).padding(.trailing, 6)
      .frame(minHeight: 50)
      .background(Hue.well, in: .rect(cornerRadius: Round.field))
      .overlay {
        RoundedRectangle(cornerRadius: Round.field).strokeBorder(
          state == .wrong
            ? Hue.danger : writes || state == .right ? Hue.gold : .white.opacity(0.13),
          lineWidth: writes || state == .wrong ? 1.5 : 1)
      }
      if !said.isEmpty {
        Text(said).font(.small).foregroundStyle(Hue.danger)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.leading, 6)
          .accessibilityIdentifier("\(label.lowercased())-said")
      }
    }
    .animation(Moves.by(.slide), value: state)
  }
  private var prompt: Text { Text(hint).foregroundStyle(Hue.hint) }
}

/// The whole planner comes in for the first time. A touch shows the page with what is there.
struct ArrivingPage: View {
  let desk: Desk
  var body: some View {
    let arriving = desk.planner.arriving
    VStack(spacing: 2) {
      Spacer()
      Text("Bringing your universe home").font(.system(size: 27, weight: .semibold))
        .multilineTextAlignment(.center)
        .padding(.bottom, 10)
      if let arriving {
        Text("\(arriving.here.formatted()) of \(arriving.of.formatted())")
          .font(.system(.title3, weight: .semibold)).monospacedDigit()
          .contentTransition(.numericText(value: Double(arriving.here)))
          .accessibilityIdentifier("brought")
        Text(arriving.what).font(.subheadline).foregroundStyle(Hue.faint)
      }
    }
    .padding(.horizontal, 24).padding(.bottom, 86)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .foregroundStyle(Hue.text)
    .contentShape(.rect)
    .onTapGesture { desk.arrived() }
    .accessibilityAction(named: "Show what is there") { desk.arrived() }
    .onChange(of: desk.planner.isWhole, initial: true) { _, done in if done { desk.arrived() } }
    .task {
      // (an answer that does not come: the page with what is there)
      try? await Task.sleep(for: .seconds(20))
      if !Task.isCancelled, desk.planner.arriving == nil { desk.arrived() }
    }
  }
}
