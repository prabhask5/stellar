import Core
import SwiftUI

/// A task in a list: its circle, its name, what is written in it, and when it is due.
struct TaskRow: View {
  let todo: Todo
  let place: Todo.Place
  /// On Universe: one line.
  var isShort = false
  @Environment(Desk.self) private var desk
  @Environment(\.opensOver) private var opensOver
  @Environment(\.dynamicTypeSize) private var size
  @State private var at = Whereabout()

  var body: some View {
    // As it is now: a page may show it a moment longer where it was.
    let it = desk.contents.todos[todo.id] ?? todo
    SwipeRow(
      id: todo.id, isDone: it.isDone, move: it.list == nil ? { open(.reschedule(it.id)) } : nil,
      done: { desk.tick(it, from: at.circle) }, delete: { desk.delete(it, from: at.middle) }
    ) {
      HStack(spacing: 4) {
        Tick(it.name, isOn: it.isDone) { desk.tick(it, from: at.circle) }
        Button {
          open(.task(it.id))
        } label: {
          words(it)
        }
        .buttonStyle(.plain)
      }
      .padding(.leading, 8).padding(.trailing, 18)
      .frame(minHeight: 60)
      .standing(at)
    }
    .contextMenu {
      Section(it.name) {
        Button(it.isDone ? "Not done" : "Complete", systemImage: "checkmark.circle") {
          desk.tick(it, from: at.circle)
        }
        Button("Edit", systemImage: "pencil") { open(.task(it.id)) }
        if it.list == nil {
          Button("Reschedule", systemImage: "calendar") { open(.reschedule(it.id)) }
        }
        Button("Delete", systemImage: "trash", role: .destructive) {
          desk.delete(it, from: at.middle)
        }
      }
    }
    .accessibilityIdentifier("task")
  }

  private func words(_ it: Todo) -> some View {
    let layout =
      size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
      : AnyLayout(HStackLayout(spacing: 12))
    return layout {
      VStack(alignment: .leading, spacing: 1) {
        Text(it.name).font(.row)
          .lineLimit(size.isAccessibilitySize ? 4 : 1)
          .foregroundStyle(it.isDone ? Hue.hint : Hue.text)
          .overlay(alignment: .leading) {
            Capsule().fill(Hue.hint).frame(height: 1.4)
              .scaleEffect(x: it.isDone ? 1 : 0, anchor: .leading)
              .animation(
                Moves.by(.timingCurve(0.2, 0.85, 0.25, 1, duration: 0.42)), value: it.isDone
              )
              .opacity(size.isAccessibilitySize ? 0 : 1)
          }
        if !isShort, let note = it.note, !note.isEmpty {
          Text(note).font(.small).foregroundStyle(Hue.faint).lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      HStack(spacing: 8) {
        if let due = it.dueWords(desk.today, at: place), !(due.text == "Today" && place == .all) {
          Text(due.text).font(.small).monospacedDigit().lineLimit(1)
            .foregroundStyle(due.isLate ? Hue.peach : Hue.faint)
            .fixedSize()
        }
        if desk.planner.isQueued(it.id) {
          Circle().strokeBorder(Hue.hint, style: .init(lineWidth: 1.5, dash: [3, 2.2]))
            .frame(width: 11, height: 11)
            .accessibilityLabel("Waiting to be sent")
        }
      }
    }
    .padding(.vertical, 8)
    .frame(minHeight: 44)
    .contentShape(.rect)
  }
  private func open(_ sheet: Sheet) {
    if let opensOver { opensOver(sheet) } else { desk.sheet = sheet }
  }
}

/// Tasks that belong together, on one plate. It makes its rows as they come into view.
struct TaskRows: View {
  let todos: [Todo]
  let place: Todo.Place
  var warm = false
  var body: some View {
    LazyVStack(spacing: 0) {
      ForEach(todos) { TaskRow(todo: $0, place: place) }
    }
    .padding(.vertical, 2)
    .clipShape(.rect(cornerRadius: Round.card))
    .plate(warm ? Hue.warm : Hue.glass)
  }
}
