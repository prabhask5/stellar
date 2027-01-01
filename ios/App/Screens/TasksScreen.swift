import Core
import SwiftUI

/// Tasks: today, all of them, by the calendar, and in lists.
struct TasksScreen: View {
  enum Look: String { case today, all, calendar, lists }
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size
  @SceneStorage("tasks.look") private var look = Look.today
  @AppStorage("tasks.showsDone") private var showsDone = true
  @State private var open = OpenRow()
  @State private var grid: MonthGrid?
  @State private var chosen: Day?
  @State private var isOpen = false
  @State private var moveAt = Whereabout()

  var body: some View {
    TimelineView(.everyMinute) { _ in
      let today = desk.today
      Page("Tasks", over: Words.long(today)) {
        Button {
          opens(true)
        } label: {
          Color.clear
            .frame(height: look == .today && !size.isAccessibilitySize ? 104 : 26)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open the day")
        .disabled(look != .today)
        Segments(
          "Task view",
          [(.today, "Today"), (.all, "All"), (.calendar, "Calendar"), (.lists, "Lists")],
          chosen: $look.animation(Moves.by(.settle))
        )
        .arrives(1, in: desk.sky)
        if look != .lists { quickAdd(today).arrives(2, in: desk.sky) }
        Group {
          if desk.planner.isWhole {
            switch look {
            case .today: todayView(today)
            case .all: allView(today)
            case .calendar: calendar(today)
            case .lists: TaskLists()
            }
          } else {
            GroupLabel(" ").hidden()
            Card { DustRows(4) }
          }
        }
        .arrives(3, in: desk.sky)
      }
      .opacity(isOpen ? 0 : 1)
      .allowsHitTesting(!isOpen)
      .accessibilityHidden(isOpen)
      .overlay { if isOpen { OpenDay { opens(false) } } }
    }
    .environment(open)
    .onScrollPhaseChange { _, phase in if phase == .interacting { open.id = nil } }
    .onChange(of: look) { open.id = nil }
    .onChange(of: desk.composing == nil) {
      // The plus beside the bar begins with the day that is looked at, too.
      if let draft = desk.composing, !draft.choseDay, draft.due == nil, draft.list == nil {
        desk.composing?.due = pageDay
      }
    }
    .onDisappear { if isOpen { opens(false) } }
  }

  private var pageDay: Day { look == .calendar ? chosen ?? desk.today : desk.today }

  private func opens(_ now: Bool) {
    guard now != isOpen else { return }
    Haptics.shared.play(.tap)
    Sounds.shared.play(.travel)
    withAnimation(Moves.by(.settle)) {
      isOpen = now
      desk.isAlone = now
    }
    if desk.place == .tasks { desk.sky.go(now ? .open : .tasks) }
  }

  private func quickAdd(_ today: Day) -> some View {
    Button {
      desk.compose(Draft(due: pageDay))
    } label: {
      HStack(spacing: 10) {
        Glyph(.plus, 20, weight: 2)
        Text("Add a task…")
        Spacer(minLength: 0)
      }
      .foregroundStyle(Hue.label)
      .padding(.horizontal, 18).frame(minHeight: 50)
      .glassy(in: .capsule)
    }
    .buttonStyle(Gives())
    .padding(.top, 12)
    .accessibilityLabel("Add a task")
    .accessibilityIdentifier("quick-add")
  }

  // MARK: Today

  @ViewBuilder private func todayView(_ today: Day) -> some View {
    let it = Lingers.shared.seen(desk.contents).todayTodos(today)
    if !it.overdue.isEmpty {
      HStack {
        GroupLabel("Overdue", it.overdue.count, warm: true)
        Spacer()
        Chip("Move all to today", isOn: true) { desk.moveOverdue(from: moveAt.middle) }
          .standing(moveAt)
      }
      .padding(.top, 14)
      TaskRows(todos: it.overdue, place: .today, warm: true)
    }
    if !it.due.isEmpty {
      GroupLabel("Today", it.due.count).padding(.top, 14).padding(.bottom, 4)
      TaskRows(todos: it.due, place: .today)
    }
    if it.isClear {
      Card { EmptyCard("Clear skies", "Nothing left in orbit today.") }.padding(.top, 22)
        .transition(.scale(scale: 0.9).combined(with: .opacity))
    }
    if !it.done.isEmpty {
      Button {
        Haptics.shared.play(.tick)
        withAnimation(Moves.by(.settle)) { showsDone.toggle() }
      } label: {
        HStack(spacing: 0) {
          GroupLabel("Done", it.done.count)
          Glyph(.down, 14).rotationEffect(.degrees(showsDone ? 0 : -90))
        }
        .frame(minHeight: 44).contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(showsDone ? "Open" : "Folded away")
      .padding(.top, 8)
      if showsDone { TaskRows(todos: it.done, place: .today) }
    }
  }

  // MARK: All

  private var showsCompleted: some View {
    HStack {
      Text("Show completed").foregroundStyle(Hue.label)
      Spacer()
      Toggle(
        "Show completed",
        isOn: Binding(
          get: { desk.contents.preferences.showsCompleted },
          set: { new in desk.change { (it: inout Preferences) in it.showsCompleted = new } })
      )
      .labelsHidden().tint(Hue.gold)
    }
    .skyShade()
    .padding(.horizontal, 10).padding(.top, 22)
  }

  @ViewBuilder private func allView(_ today: Day) -> some View {
    let done = desk.contents.preferences.showsCompleted
    let groups = Lingers.shared.seen(desk.contents).allTodos(today, done: done)
    LazyVStack(alignment: .leading, spacing: 4) {
      ForEach(groups) { group in
        GroupLabel(group.title, group.todos.count, warm: group.kind == .overdue)
          .padding(.top, 10)
        TaskRows(
          todos: group.todos, place: group.kind == .overdue ? .today : .all,
          warm: group.kind == .overdue)
      }
    }
    if groups.isEmpty {
      Card { EmptyCard("An open sky", "Add a task and it will appear here.") }.padding(.top, 22)
    }
    showsCompleted
  }

  // MARK: Calendar

  @ViewBuilder private func calendar(_ today: Day) -> some View {
    let contents = Lingers.shared.seen(desk.contents)
    let done = contents.preferences.showsCompleted
    let grid =
      grid ?? MonthGrid(chosen ?? today, weekStart: contents.preferences.weekStart)
    let day = chosen ?? today
    let all = contents.todos(from: grid.cells[0], to: grid.cells.last ?? grid.last, done: done)
    let those = contents.todos(on: day, done: done)
    HStack(spacing: 7) {
      Text(grid.name).font(.cardTitle).accessibilityAddTraits(.isHeader)
        .frame(maxWidth: .infinity, alignment: .leading).skyShade()
      Button("Today") { month(nil, today) }
        .font(.system(.subheadline, weight: .medium))
        .padding(.horizontal, 14).frame(minHeight: 40).glassy(in: .capsule)
        .buttonStyle(Gives())
      RoundKey(.left, "Previous month") { month(grid.moved(by: -1), nil) }
      RoundKey(.right, "Next month") { month(grid.moved(by: 1), nil) }
    }
    .padding(.top, 18).padding(.bottom, 10)
    Card {
      MonthDays(grid: grid, today: today, chosen: day, dots: { all[$0]?.count ?? 0 }) { new in
        withAnimation(Moves.by(.slide)) {
          chosen = new
          if !grid.contains(new) { self.grid = MonthGrid(new, weekStart: grid.weekStart) }
        }
      }
      .padding(.horizontal, 8).padding(.bottom, 8)
      .id(grid).transition(.opacity)
    }
    GroupLabel(Words.long(day), those.count).padding(.top, 14).padding(.bottom, 4)
    if those.isEmpty {
      Card { EmptyCard("Nothing due", "Add a task and it lands on this day.") }
    } else {
      TaskRows(todos: those, place: .all)
    }
    showsCompleted
  }
  private func month(_ new: MonthGrid?, _ day: Day?) {
    Haptics.shared.play(.tick)
    withAnimation(Moves.by(.slide)) {
      grid = new
      if let day { chosen = day }
    }
  }
}

/// The day in the open: the page is away, and a planet can be touched.
private struct OpenDay: View {
  let away: @MainActor () -> Void
  @Environment(Desk.self) private var desk
  @State private var touched: Todo?
  @State private var at = CGPoint.zero

  var body: some View {
    GeometryReader { room in
      Color.clear.contentShape(.rect)
        .onTapGesture(coordinateSpace: .global) { touch($0) }
        .accessibilityElement().accessibilityLabel("Back to the list")
        .accessibilityAddTraits(.isButton).accessibilityAction { away() }
      if let touched {
        menu(touched)
          .frame(width: 236)
          .position(
            x: min(max(at.x, 134), room.size.width - 134),
            y: min(max(at.y + 120, 200), room.size.height - 160)
          )
          .transition(.scale(scale: 0.2, anchor: .top).combined(with: .opacity))
          .id(touched.id)
      } else {
        Text("Tap a planet").font(.subheadline).foregroundStyle(Hue.label).skyShade()
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
          .padding(.bottom, 60)
          .allowsHitTesting(false)
      }
    }
  }
  private func touch(_ point: CGPoint) {
    if touched != nil { return withAnimation(Moves.by(.slide)) { touched = nil } }
    guard let id = desk.sky.planet(at: point), let todo = desk.contents.todos[id] else {
      return away()
    }
    at = point
    Haptics.shared.play(.tap)
    withAnimation(Moves.by(.slide)) { touched = todo }
  }
  private func menu(_ todo: Todo) -> some View {
    Card(Hue.sheet.opacity(0.75), corner: 30) {
      Text(todo.name).font(.small).foregroundStyle(Hue.faint)
        .padding(.horizontal, 18).padding(.top, 14)
      line("Complete", .check) { desk.tick(todo, from: at) }
      line("Edit", .edit) { desk.sheet = .task(todo.id) }
      line("Reschedule", .calendar) { desk.sheet = .reschedule(todo.id) }
        .padding(.bottom, 6)
    }
  }
  private func line(_ name: String, _ sign: Sign, _ act: @escaping @MainActor () -> Void)
    -> some View
  {
    Button {
      withAnimation(Moves.by(.slide)) { touched = nil }
      act()
    } label: {
      HStack(spacing: 12) {
        Glyph(sign, 20)
        Text(name)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, 18).frame(minHeight: 46).contentShape(.rect)
    }
    .buttonStyle(Lights())
  }
}

/// The lists, as tiles.
private struct TaskLists: View {
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    let lists = desk.contents.taskListsInOrder
    SectionHead("Task lists", add: "New task list") { desk.sheet = .listForm(nil) }
    if lists.isEmpty {
      Card {
        EmptyCard(
          "No lists yet", "Lists hold tasks without dates: groceries, ideas, a packing list.")
      }
    } else {
      LazyVGrid(columns: Tiles.columns(size), spacing: 12) {
        ForEach(lists) { list in tile(list, lists.map(\.id)) }
      }
    }
  }
  private func tile(_ list: ItemList, _ ids: [String]) -> some View {
    let count = desk.contents.count(in: list.id)
    return Button {
      desk.sheet = .list(list.id)
    } label: {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .top) {
          Text(list.emoji).font(.system(size: 28))
          Spacer()
          if count.all > 0 { OrbitMark(total: count.all, done: count.all - count.left) }
        }
        Spacer(minLength: 12)
        Text(list.name).font(.system(.body, weight: .semibold)).lineLimit(2)
          .multilineTextAlignment(.leading)
        Text(count.left > 0 ? "\(count.left) left" : count.all > 0 ? "All done" : "Empty")
          .font(.small).foregroundStyle(Hue.faint).padding(.top, 2)
      }
      .padding(16)
      .frame(maxWidth: .infinity, minHeight: 124, alignment: .leading)
      .plate()
    }
    .buttonStyle(Gives())
    .contextMenu {
      Section(list.name) {
        Button("Open", systemImage: "list.bullet") { desk.sheet = .list(list.id) }
        Button("Edit", systemImage: "pencil") { desk.sheet = .listForm(list.id) }
        Button("Delete", systemImage: "trash", role: .destructive) { desk.askToDelete(list) }
      }
    }
    .reorders(list.id, among: ids) { desk.planner.moveList($0, before: $1) }
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
  }
}

enum Tiles {
  static func columns(_ size: DynamicTypeSize) -> [GridItem] {
    Array(repeating: GridItem(.flexible(), spacing: 12), count: size.isAccessibilitySize ? 1 : 2)
  }
}

/// The name of a part of a page, with the key that adds to it.
struct SectionHead: View {
  let title: String
  let add: String
  let act: @MainActor () -> Void
  init(_ title: String, add: String, act: @escaping @MainActor () -> Void) {
    self.title = title
    self.add = add
    self.act = act
  }
  var body: some View {
    HStack {
      Text(title).font(.cardTitle).accessibilityAddTraits(.isHeader).skyShade()
      Spacer()
      RoundKey(.plus, add, action: act)
    }
    .padding(.leading, 6).padding(.top, 22).padding(.bottom, 10)
  }
}
