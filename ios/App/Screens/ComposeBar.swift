import Core
import SwiftUI

/// Where a task is written down, above the keyboard. It stays for the next one until somebody touches beside it.
struct ComposeBar: View {
  @Environment(Desk.self) private var desk
  @State private var shaken = 0
  @State private var chooses: Choice?
  @State private var at = Whereabout()
  @FocusState private var writes: Bool

  enum Choice: String, Identifiable {
    case day, note, list
    var id: Self { self }
  }

  var body: some View {
    ZStack(alignment: .bottom) {
      if desk.composing != nil {
        Color(hex: 0x050410).opacity(0.36).ignoresSafeArea()
          .onTapGesture { away() }
          .accessibilityLabel("Close").accessibilityAddTraits(.isButton)
          .transition(.opacity)
        bar
          .transition(
            Moves.isStill
              ? .opacity
              : .scale(scale: 0.3, anchor: .bottomTrailing).combined(with: .opacity))
      }
    }
    .animation(Moves.by(.slide), value: desk.composing == nil)
  }

  private var draft: Draft { desk.composing ?? Draft() }
  private func bind<Value>(_ path: WritableKeyPath<Draft, Value>) -> Binding<Value> {
    Binding(get: { draft[keyPath: path] }, set: { desk.composing?[keyPath: path] = $0 })
  }

  private var bar: some View {
    let draft = draft
    let list = draft.list.flatMap { desk.contents.taskLists[$0] }
    return VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        TextField(
          "Task name", text: bind(\.name), prompt: Text("Add a task…").foregroundStyle(Hue.hint)
        )
        .font(.system(.title3)).tint(Hue.gold)
        .focused($writes)
        .submitLabel(.done)
        .onSubmit { add() }
        .frame(minHeight: 44)
        .accessibilityIdentifier("compose")
        Button {
          add()
        } label: {
          Glyph(.up, 22, weight: 2.2).foregroundStyle(Hue.ink)
            .frame(width: 44, height: 44).background(Hue.key, in: .circle)
        }
        .buttonStyle(Gives())
        .opacity(draft.name.isEmpty ? 0.45 : 1)
        .accessibilityLabel("Add")
        .standing(at)
      }
      .shakes(shaken)
      ScrollView(.horizontal) {
        HStack(spacing: 8) {
          Chip(
            list != nil ? "No date in a list" : dayWords(draft), sign: .calendar,
            isOn: list == nil && draft.due != nil
          ) { choose(.day) }
          .disabled(list != nil).opacity(list != nil ? 0.5 : 1)
          Chip("Note", sign: .note, isOn: !draft.note.isEmpty) { choose(.note) }
          Chip(
            list.map { "\($0.emoji) \($0.name)" } ?? "List", sign: list == nil ? .list : nil,
            isOn: list != nil
          ) { choose(.list) }
        }
      }
      .scrollIndicators(.hidden).scrollClipDisabled()
    }
    .padding(EdgeInsets(top: 10, leading: 18, bottom: 8, trailing: 10))
    .glassy(Color(hex: 0x18133C).opacity(0.75), in: .rect(cornerRadius: 32), gives: false)
    .padding(.horizontal, 8)
    .padding(.bottom, desk.keyboard > 0 ? desk.keyboard + 8 : 34)
    .ignoresSafeArea(.container, edges: .bottom)
    .onAppear {
      // (the plus beside the bar knows of no day)
      if !draft.choseDay, draft.due == nil, draft.list == nil {
        desk.composing?.due = Draft.pageDay ?? desk.today
      }
      writes = true
    }
    .sheet(item: $chooses, onDismiss: goesOn) { sheet($0).environment(desk) }
  }

  private func goesOn() { writes = true }

  private func dayWords(_ draft: Draft) -> String {
    guard let due = draft.due else { return "No date" }
    return Words.relative(due, today: desk.today) + (draft.time.map { ", " + Words.time($0) } ?? "")
  }
  private func choose(_ what: Choice) {
    writes = false
    chooses = what
  }
  private func away() {
    writes = false
    Sounds.shared.play(.close)
    desk.composing = nil
  }
  private func add() {
    let draft = draft
    guard desk.add(draft, from: at.middle) else {
      shaken += 1
      return Haptics.shared.play(.error)
    }
    // (what was chosen stays for the next one, but for its note and its time)
    desk.composing?.name = ""
    desk.composing?.note = ""
    desk.composing?.time = nil
    writes = true
  }

  @ViewBuilder private func sheet(_ what: Choice) -> some View {
    switch what {
    case .day:
      DateSheet(
        "Due date", day: draft.due, time: draft.time, today: desk.today,
        weekStart: desk.contents.preferences.weekStart
      ) { day, time in
        desk.composing?.due = day
        desk.composing?.time = time
        desk.composing?.choseDay = true
      }
    case .note: NoteSheet(text: draft.note) { desk.composing?.note = $0 }
    case .list:
      ListChoice(chosen: draft.list) { list in
        desk.composing?.list = list
        if list != nil {
          desk.composing?.due = nil
          desk.composing?.time = nil
          desk.composing?.choseDay = true
        } else if desk.composing?.due == nil {
          desk.composing?.due = desk.today
        }
      }
    }
  }
}

private struct NoteSheet: View {
  let save: @MainActor (String) -> Void
  @State private var text: String
  @Environment(\.dismiss) private var dismiss
  init(text: String, save: @escaping @MainActor (String) -> Void) {
    _text = State(initialValue: text)
    self.save = save
  }
  var body: some View {
    SheetBody("Note") {
      Field(nil, "Add a note", text: $text, lines: true)
      Key("Save", .main) {
        save(text)
        dismiss()
      }
    }
  }
}

/// Which list a task is in.
struct ListChoice: View {
  let chosen: String?
  let choose: @MainActor (String?) -> Void
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    let lists = desk.contents.taskListsInOrder
    SheetBody("Add to a list") {
      Text("Tasks in a list stay out of Today and All, and have no due date.")
        .font(.small).foregroundStyle(Hue.faint)
      VStack(spacing: 0) {
        row(nil, "", "No list")
        ForEach(lists) { row($0.id, $0.emoji, $0.name) }
      }
      if lists.isEmpty {
        Text("Create a list first, in Task lists.").font(.small).foregroundStyle(Hue.faint)
      }
    }
  }
  private func row(_ id: String?, _ emoji: String, _ name: String) -> some View {
    Button {
      Haptics.shared.play(.tick)
      choose(id)
      dismiss()
    } label: {
      HStack(spacing: 12) {
        Text(emoji).font(.system(size: 21)).frame(width: 28)
        Text(name).multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        if id == chosen { Glyph(.check, 19, weight: 2.4).foregroundStyle(Hue.gold) }
      }
      .padding(.horizontal, 6).frame(minHeight: 52).contentShape(.rect)
    }
    .buttonStyle(Lights())
    .accessibilityAddTraits(id == chosen ? .isSelected : [])
  }
}
