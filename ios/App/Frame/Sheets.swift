import Core
import SwiftUI
import Wire

/// What lies over a page. What each holds is in App/Screens (`SheetView`).
enum Sheet: Identifiable, Hashable {
  case task(String)
  case reschedule(String)
  case list(String)
  case listForm(String?)
  case goals(String)
  case goalListForm(String?)
  case goal(list: String, id: String?)
  case goalAmount(String)
  case event(String?)
  case routine(String?)
  case day(Day)
  case amount(routine: String, day: Day)
  case sites(BlockList)
  case timerSettings, timeZone, birthdate, quote
  case sql(String)
  var id: Self { self }
}

/// What every sheet is made of: a title, a way out, and as high as what is in it. The glass, the grabber, the keyboard
/// and the stack are the system's.
struct SheetBody<Accessory: View, Content: View>: View {
  let title: String
  /// Left of *Close*.
  @ViewBuilder let accessory: () -> Accessory
  @ViewBuilder let content: () -> Content
  @Environment(\.dismiss) private var dismiss
  @State private var high: CGFloat = 320

  init(
    _ title: String, @ViewBuilder accessory: @escaping () -> Accessory = { EmptyView() },
    @ViewBuilder content: @escaping () -> Content
  ) {
    self.title = title
    self.accessory = accessory
    self.content = content
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        HStack {
          Text(title).font(.cardTitle).accessibilityAddTraits(.isHeader)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
          accessory()
          Button {
            dismiss()
          } label: {
            Glyph(.close, 18, weight: 2).frame(width: 36, height: 36)
              .background(Hue.fill, in: .circle).padding(4)
          }
          .buttonStyle(Gives())
          .accessibilityLabel("Close")
        }
        content()
      }
      .padding(EdgeInsets(top: 22, leading: 20, bottom: 20, trailing: 20))
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height.rounded(.up)
      } action: {
        high = $0
      }
    }
    .scrollIndicators(.hidden)
    .scrollBounceBehavior(.basedOnSize)
    .scrollDismissesKeyboard(.interactively)
    .foregroundStyle(Hue.text)
    .presentationDetents([.height(high)])
    .presentationDragIndicator(.visible)
    .presentationCornerRadius(44)
    .preferredColorScheme(.dark)
  }
}

/// The plate of glass for a question and for the planner's passcode: 8 from three sides. Pulled down it is a no.
private struct GlassFromBelow<Content: View>: View {
  let away: @MainActor () -> Void
  @ViewBuilder let content: () -> Content
  @State private var pulled: CGFloat = 0

  var body: some View {
    let shape = UnevenRoundedRectangle(
      topLeadingRadius: 44, bottomLeadingRadius: 54, bottomTrailingRadius: 54, topTrailingRadius: 44
    )
    VStack(spacing: 0) {
      Capsule().fill(.white.opacity(0.35)).frame(width: 38, height: 5)
        .padding(.top, 9).accessibilityHidden(true)
      content()
    }
    .frame(maxWidth: .infinity)
    .foregroundStyle(Hue.text)
    .glassy(Color(hex: 0x18133C).opacity(0.5), in: shape, gives: false)
    .offset(y: pulled > 0 ? pulled : pulled * 0.12)
    .gesture(
      DragGesture()
        .onChanged { pulled = $0.translation.height }
        .onEnded { drag in
          if drag.translation.height > 110 || drag.predictedEndTranslation.height > 260 { away() }
          withAnimation(.settle) { pulled = 0 }
        }
    )
    .padding(8)
    .ignoresSafeArea(.container, edges: .bottom)
    .accessibilityElement(children: .contain)
    .accessibilityAddTraits(.isModal)
    .accessibilityAction(.escape) { away() }
  }
}

/// The question and the passcode, over everything.
struct FromBelow: View {
  let desk: Desk
  var body: some View {
    ZStack(alignment: .bottom) {
      if desk.question != nil || desk.proof != nil {
        Color(hex: 0x050410).opacity(0.5).ignoresSafeArea()
          .onTapGesture { away() }
          .accessibilityHidden(true)
          .transition(.opacity)
      }
      if let question = desk.question {
        QuestionSheet(question: question) { desk.stay(question.id) }.id(question.id).transition(
          rise)
      }
      if let proof = desk.proof {
        ProofSheet(proof: proof, digits: desk.planner.facts.passcodeLength)
          .id(proof.id).transition(rise)
      }
    }
    .frame(maxHeight: .infinity, alignment: .bottom)
    .animation(
      Moves.by(.spring(response: 0.36, dampingFraction: 0.86)), value: desk.question?.id
    )
    .animation(Moves.by(.spring(response: 0.36, dampingFraction: 0.86)), value: desk.proof?.id)
  }
  private var rise: AnyTransition {
    Moves.isStill ? .opacity : .move(edge: .bottom).combined(with: .offset(y: 60))
  }
  private func away() {
    if desk.question != nil { desk.stay() }
  }
}

private struct QuestionSheet: View {
  let question: Question
  let stay: @MainActor () -> Void
  /// A yes is not taken in the first 0.45 s.
  private let came = ContinuousClock.now
  @State private var runs = false
  @Environment(\.dynamicTypeSize) private var size

  init(question: Question, stay: @escaping @MainActor () -> Void) {
    self.question = question
    self.stay = stay
  }
  var body: some View {
    GlassFromBelow {
      if !runs { stay() }
    } content: {
      VStack(alignment: .leading, spacing: 8) {
        Text(question.title).font(.system(.title2, weight: .semibold))
          .accessibilityAddTraits(.isHeader)
        Text(question.line).foregroundStyle(Hue.label)
        let layout =
          size.isAccessibilitySize
          ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
        layout {
          Key(question.verb, question.no == "Stay" ? .red : .main, waits: runs) { go() }
            .accessibilityIdentifier("yes")
          Key(question.no) { if !runs { stay() } }
        }
        .padding(.top, 12)
      }
      .fixedSize(horizontal: false, vertical: true)
      .padding(EdgeInsets(top: 18, leading: 22, bottom: 22, trailing: 22))
    }
  }
  private func go() {
    guard !runs, ContinuousClock.now - came > .milliseconds(450) else { return }
    runs = true
    Task {
      await question.run()
      stay()
    }
  }
}

/// The planner's passcode: typed each time, sent once, kept nowhere.
private struct ProofSheet: View {
  let proof: Proof
  let digits: Int
  @State private var code: [Int] = []
  @State private var said = ""
  @State private var shaken = 0
  @State private var asks = false
  @State private var rests: Date?

  var body: some View {
    GlassFromBelow {
      if !asks { proof.done(false) }
    } content: {
      VStack(spacing: 0) {
        HStack {
          Button {
            if !asks { proof.done(false) }
          } label: {
            Glyph(.left, 21).frame(width: 44, height: 44)
          }
          .buttonStyle(Gives())
          .accessibilityLabel("Back")
          Spacer()
        }
        Text(proof.why).font(.cardTitle).multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, 20).padding(.bottom, 22)
          .accessibilityIdentifier("proof")
        CodePad(
          code: $code, digits: digits, said: said, shaken: shaken, rests: rests != nil,
          checks: asks
        ) {
        } full: {
          send($0)
        }
      }
      .padding(EdgeInsets(top: 4, leading: 12, bottom: 30, trailing: 12))
    }
    .task(id: rests) {
      while let rests, rests > Date() {
        said = "Too many tries. Again in \(Lock.spoken(rests.timeIntervalSinceNow))."
        try? await Task.sleep(for: .seconds(1))
        if Task.isCancelled { return }
      }
      if rests != nil {
        rests = nil
        said = ""
      }
    }
  }

  private func send(_ typed: String) {
    guard !asks, rests == nil else { return }
    asks = true
    said = ""
    Task {
      var trouble: Trouble?
      do { try await proof.work(typed) } catch { trouble = error as? Trouble ?? .notUnderstood }
      asks = false
      guard let trouble else { return proof.done(true) }
      switch trouble {
      case .refused(let no) where no.code == "wrong_passcode": wrong("Not that one.")
      case .wait(let seconds, _):
        wrong("")
        rests = Date().addingTimeInterval(seconds)
      case .refused(let no): wrong(no.message.isEmpty ? proof.failed : no.message)
      // (the token is dead: that is said by itself, and another one is asked for)
      case .signedOut: proof.done(false)
      case .noSignal: wrong("No signal. Try it again when there is.")
      default: wrong(proof.failed)
      }
    }
  }
  private func wrong(_ text: String) {
    Haptics.shared.play(.error)
    Sounds.shared.play(.wrong)
    if !text.isEmpty { AccessibilityNotification.Announcement(text).post() }
    said = text
    shaken += 1
    Task {
      if !Moves.isStill { try? await Task.sleep(for: .milliseconds(420)) }
      if !asks { code = [] }
    }
  }
}
