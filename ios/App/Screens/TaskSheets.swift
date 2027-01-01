import Core
import SwiftUI

/// A task: what is changed is saved 0.6 s after the last letter, and when the sheet or the app goes away.
struct TaskSheet: View {
  let id: String
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var phase
  @State private var name: String?
  @State private var note: String?
  @State private var chooses: ComposeBar.Choice?
  @State private var isGone = false

  var body: some View {
    if let it = desk.contents.todos[id] {
      sheet(it)
        .task(id: [name, note]) {
          try? await Task.sleep(for: .milliseconds(600))
          if !Task.isCancelled { save() }
        }
        .onChange(of: phase) { if phase != .active { save() } }
        .onDisappear { save() }
    } else {
      GoneSheet()
    }
  }

  private func sheet(_ it: Todo) -> some View {
    let list = it.list.flatMap { desk.contents.taskLists[$0] }
    return SheetBody("Task") {
      Field(
        "Name", "What is to be done?", text: Binding(get: { name ?? it.name }, set: { name = $0 }),
        wrong: name?.trimmingCharacters(in: .whitespaces).isEmpty == true
          ? "Give the task a name." : nil)
      Field(
        "Description (optional)", "Add a note",
        text: Binding(get: { note ?? it.note ?? "" }, set: { note = $0 }), lines: true)
      line("Due") {
        if it.list != nil {
          Text("Tasks in a list don’t have due dates.").font(.small).foregroundStyle(Hue.faint)
        } else {
          Chip(dueWords(it), sign: .calendar, isOn: it.due != nil) { chooses = .day }
        }
      }
      line("List") {
        Chip(list.map { "\($0.emoji) \($0.name)" } ?? "No list") { chooses = .list }
      }
      if it.list == nil {
        Text(
          "Moving a task into a list clears its due date and takes it out of Today, All and Calendar."
        )
        .font(.small).foregroundStyle(Hue.faint)
      }
      HStack(spacing: 10) {
        Button {
          isGone = true
          dismiss()
          desk.delete(it)
        } label: {
          Glyph(.trash, 20).foregroundStyle(.white).frame(width: 54, height: 50)
            .background(Hue.dangerKey, in: .capsule)
        }
        .buttonStyle(Gives())
        .accessibilityLabel("Delete")
        Key(it.isDone ? "Not done" : "Complete") {
          save()
          dismiss()
          if let now = desk.contents.todos[id] { desk.tick(now) }
        }
        Key("Save", .main) { dismiss() }
      }
      .padding(.top, 4)
    }
    .sheet(item: $chooses) { what in
      Group {
        if what == .list {
          ListChoice(chosen: it.list) { into($0) }
        } else {
          DateSheet(
            "Due date", day: it.due, time: it.time, today: desk.today,
            weekStart: desk.contents.preferences.weekStart
          ) { desk.reschedule(it, $0, $1) }
        }
      }
      .environment(desk)
    }
  }
  private func line<End: View>(_ name: String, @ViewBuilder _ end: () -> End) -> some View {
    HStack {
      Text(name).foregroundStyle(Hue.faint)
      Spacer()
      end()
    }
    .frame(minHeight: 46)
  }
  private func dueWords(_ it: Todo) -> String {
    guard let due = it.due else { return "Due date" }
    return Words.relative(due, today: desk.today) + (it.time.map { ", " + Words.time($0) } ?? "")
  }
  private func into(_ list: String?) {
    guard var new = desk.contents.todos[id], new.list != list else { return }
    new.list = list
    if list != nil {
      new.due = nil
      new.time = nil
    } else if new.due == nil {
      new.due = desk.today
    }
    desk.save(new)
  }
  private func save() {
    guard !isGone, var new = desk.contents.todos[id] else { return }
    if let name = name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
      new.name = name
    }
    if let note = note?.trimmingCharacters(in: .whitespacesAndNewlines) {
      new.note = note.isEmpty ? nil : note
    }
    desk.save(new)
  }
}

/// A list of tasks without dates.
struct ListSheet: View {
  let id: String
  @Environment(Desk.self) private var desk
  @Environment(\.opensOver) private var opensOver
  @State private var new = ""
  @State private var all = false
  @State private var shaken = 0
  @State private var open = OpenRow()
  @State private var at = Whereabout()
  @FocusState private var writes: Bool

  var body: some View {
    if let list = desk.contents.taskLists[id] {
      let count = desk.contents.count(in: id)
      let todos = Lingers.shared.seen(desk.contents).todos(in: id, done: all)
      let left = todos.filter { !$0.isDone || Lingers.shared.ids.contains($0.id) }
      let done = todos.filter { $0.isDone && !Lingers.shared.ids.contains($0.id) }
      SheetBody(
        "\(list.emoji) \(list.name)",
        accessory: { SheetKey(.edit, "Edit list") { opensOver?(.listForm(id)) } }
      ) {
        HStack(spacing: 8) {
          TextField(
            "Add an item", text: $new, prompt: Text("Add an item…").foregroundStyle(Hue.hint)
          )
          .tint(Hue.gold).focused($writes).submitLabel(.done).onSubmit { add() }
          .accessibilityIdentifier("add-item")
          Key("Add", .small) { add() }.standing(at)
        }
        .padding(.leading, 16).padding(.trailing, 6).frame(minHeight: 50)
        .background(Hue.well, in: .rect(cornerRadius: Round.field))
        .overlay {
          RoundedRectangle(cornerRadius: Round.field)
            .strokeBorder(writes ? Hue.gold : .white.opacity(0.13))
        }
        .shakes(shaken)
        if count.all == 0 {
          EmptyCard("Nothing here yet", "Add the first item above.")
        } else {
          LazyVStack(spacing: 0) {
            ForEach(left + done) { todo in
              TaskRow(todo: todo, place: .today)
                .reorders(todo.id, among: left.map(\.id)) {
                  desk.planner.moveTodo($0, before: $1)
                }
            }
          }
          .padding(.horizontal, -14)
          if count.left < count.all {
            Toggle("Show completed", isOn: $all.animation(Moves.by(.settle)))
              .tint(Hue.gold).foregroundStyle(Hue.faint).padding(.leading, 4)
          }
        }
      }
      .environment(open)
    } else {
      GoneSheet()
    }
  }
  private func add() {
    var draft = Draft()
    draft.name = new
    draft.list = id
    guard desk.add(draft, from: at.middle) else {
      shaken += 1
      return Haptics.shared.play(.error)
    }
    new = ""
    writes = true
  }
}

/// A key in the head of a sheet, beside the way out.
struct SheetKey: View {
  let sign: Sign
  let name: String
  let act: @MainActor () -> Void
  init(_ sign: Sign, _ name: String, act: @escaping @MainActor () -> Void) {
    self.sign = sign
    self.name = name
    self.act = act
  }
  var body: some View {
    Button(action: act) {
      Glyph(sign, 18).frame(width: 36, height: 36).background(Hue.fill, in: .circle).padding(4)
    }
    .buttonStyle(Gives())
    .accessibilityLabel(name)
  }
}

/// A new list of tasks or of goals, or its name and emoji.
struct ListForm: View {
  let id: String?
  let kind: ItemList.Kind
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @State private var name: String?
  @State private var emoji: String?
  @State private var wrong: String?

  private var old: ItemList? {
    id.flatMap { kind == .tasks ? desk.contents.taskLists[$0] : desk.contents.goalLists[$0] }
  }
  var body: some View {
    let old = old
    let tasks = kind == .tasks
    SheetBody(
      old != nil
        ? tasks ? "Edit list" : "Edit goal list" : tasks ? "New list" : "New goal list"
    ) {
      EmojiAndName(
        emoji: Binding(
          get: { emoji ?? old?.emoji ?? (tasks ? "📋" : "🎯") }, set: { emoji = $0 }),
        name: Binding(
          get: { name ?? old?.name ?? "" },
          set: {
            name = $0
            wrong = nil
          }),
        hint: tasks ? "Name this list" : "Name this goal list", wrong: wrong)
      FormKeys(
        old != nil ? "Save" : tasks ? "Add list" : "Add goal list",
        delete: old.map { list -> @MainActor () -> Void in { desk.askToDelete(list) } }, save: save
      )
      .padding(.top, 6)
    }
  }
  private func save() {
    let name = (name ?? old?.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty else {
      wrong = "Give it a name."
      return Haptics.shared.play(.error)
    }
    let all = kind == .tasks ? desk.contents.taskLists : desk.contents.goalLists
    var list =
      old
      ?? ItemList(
        kind: kind, name: name, emoji: kind == .tasks ? "📋" : "🎯",
        order: Rank.atEnd(all.values.map(\.order)))
    list.name = name
    if let emoji { list.emoji = emoji }
    if list != old { desk.save(list) }
    dismiss()
  }
}
