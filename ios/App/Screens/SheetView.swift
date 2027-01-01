import Core
import SwiftUI

/// What lies over a page, and over it what was opened in it.
struct SheetView: View {
  let sheet: Sheet
  @Environment(Desk.self) private var desk
  @State private var over = Opener()

  var body: some View {
    content
      .environment(\.opensOver, over)
      .sheet(item: $over.sheet) { SheetView(sheet: $0).environment(desk) }
  }

  @ViewBuilder private var content: some View {
    switch sheet {
    case .task(let id): TaskSheet(id: id)
    case .reschedule(let id):
      if let todo = desk.contents.todos[id] {
        DateSheet(
          "Reschedule", day: todo.due, time: todo.time, today: desk.today,
          weekStart: desk.contents.preferences.weekStart
        ) { desk.reschedule(todo, $0, $1) }
      } else {
        GoneSheet()
      }
    case .list(let id): ListSheet(id: id)
    case .listForm(let id): ListForm(id: id, kind: .tasks)
    case .goals(let id): GoalsSheet(id: id)
    case .goalListForm(let id): ListForm(id: id, kind: .goals)
    case .goal(let list, let id): GoalForm(list: list, id: id)
    case .goalAmount(let id): GoalAmount(id: id)
    case .event(let id): EventForm(id: id)
    case .routine(let id): RoutineForm(id: id)
    case .day(let day): DaySheet(day: day)
    case .amount(let routine, let day): RoutineAmount(routine: routine, day: day)
    case .sites(let list): SitesSheet(list: list)
    case .timerSettings: TimerSettings()
    case .timeZone: ZoneSheet()
    case .birthdate: BirthdateSheet()
    case .quote: QuoteForm()
    case .sql(let text): SQLSheet(text: text)
    }
  }
}

/// What it was about was deleted meanwhile.
struct GoneSheet: View {
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    SheetBody("It is gone") {
      Text("It was deleted meanwhile.").foregroundStyle(Hue.faint)
      Key("Close") { dismiss() }
    }
  }
}

/// An emoji and a name beside each other, as most things have them.
struct EmojiAndName: View {
  @Binding var emoji: String
  @Binding var name: String
  let hint: String
  let wrong: String?
  @State private var chooses = false
  var body: some View {
    HStack(alignment: .top, spacing: 12) {
      Button {
        chooses = true
      } label: {
        EmojiTile(emoji: emoji, size: 50)
      }
      .buttonStyle(Gives())
      .padding(.top, 25)
      .accessibilityLabel("Emoji")
      .accessibilityValue(emoji)
      Field("Name", hint, text: $name, wrong: wrong)
    }
    .sheet(isPresented: $chooses) { EmojiSheet { emoji = $0 } }
  }
}

/// The keys at the end of a form: the one that deletes, where there is something to delete, and the one that saves.
struct FormKeys: View {
  let verb: String
  let delete: (@MainActor () -> Void)?
  let save: @MainActor () -> Void
  init(
    _ verb: String, delete: (@MainActor () -> Void)? = nil, save: @escaping @MainActor () -> Void
  ) {
    self.verb = verb
    self.delete = delete
    self.save = save
  }
  var body: some View {
    HStack(spacing: 10) {
      if let delete { Key("Delete", .red, action: delete).frame(maxWidth: 130) }
      Key(verb, .main, action: save).accessibilityIdentifier("save")
    }
  }
}
