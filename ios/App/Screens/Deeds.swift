import Core
import SwiftUI

// Whatever a page does to the planner goes through here. The planner says by itself what happens in the sky; `touched`
// is where its spark begins.

extension Desk {
  /// The server's clock, or the one of a picture.
  var now: Moment { clock.map { Moment($0) } ?? planner.now }
  /// The owner's day, in the owner's zone.
  var today: Day { contents.today(now) }
  var contents: Contents { planner.contents }
  /// Minutes after midnight on the owner's clock.
  var minutes: Int { now.wall(in: contents.preferences.zone).minutes }

  /// Does it with a movement, and says it with the way back.
  private func does(
    _ from: CGPoint? = nil, _ movement: Animation = .settle, _ deed: () -> Done?
  ) {
    touched = from
    var done: Done?
    withAnimation(Moves.by(movement)) { done = deed() }
    guard let done, !done.words.isEmpty else { return }
    guard let back = done.undo else { return say(done.words) }
    undo(done.words) { withAnimation(Moves.by(.settle)) { back() } }
  }

  // MARK: Tasks

  func tick(_ todo: Todo, from: CGPoint? = nil) {
    if todo.isDone {
      // (*Done.* goes as soon as it is taken back at its circle)
      toast.take(back: "did")
      Lingers.shared.drop(todo.id)
      does(from) {
        _ = planner.setDone(todo: todo.id, false)
        return nil
      }
    } else {
      Lingers.shared.stays(todo.id)
      does(from) { planner.setDone(todo: todo.id, true) }
    }
  }
  func delete(_ todo: Todo, from: CGPoint? = nil) { does(from) { planner.deleteTodo(todo.id) } }
  func save(_ todo: Todo) {
    guard contents.todos[todo.id] != todo else { return }
    does { planner.save(todo) }
  }
  func reschedule(_ todo: Todo, _ day: Day?, _ time: TimeOfDay?) {
    var new = contents.todos[todo.id] ?? todo
    new.due = day
    new.time = day == nil ? nil : time
    save(new)
  }
  func moveOverdue(from: CGPoint? = nil) { does(from) { planner.moveOverdue() } }
  /// False: there is nothing to add.
  @discardableResult func add(_ draft: Draft, from: CGPoint? = nil) -> Bool {
    let name = draft.name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty else { return false }
    let note = draft.note.trimmingCharacters(in: .whitespacesAndNewlines)
    let inList = draft.list != nil
    does(from) {
      planner.add(
        Todo(
          name: name, note: note.isEmpty ? nil : note, due: inList ? nil : draft.due,
          time: inList || draft.due == nil ? nil : draft.time, list: draft.list))
    }
    return true
  }

  // MARK: Lists

  func save(_ list: ItemList) { does { planner.save(list) } }
  func askToDelete(_ list: ItemList) {
    let count =
      list.kind == .tasks
      ? contents.count(in: list.id).all : contents.progress(of: list.id).count
    let what = list.kind == .tasks ? "task" : "goal"
    ask(
      "Delete the list “\(list.name)”?",
      count == 0
        ? "There is nothing in it."
        : count == 1 ? "Its \(what) goes with it." : "Its \(count) \(what)s go with it.",
      verb: "Delete the list"
    ) { [self] in
      sheet = nil
      does { planner.deleteList(list) }
    }
  }

  // MARK: Goals

  func tick(_ goal: Goal, from: CGPoint? = nil) {
    does(from, .slide) { planner.setDone(goal: goal.id, !goal.isDone) }
    after(goal)
  }
  func step(_ goal: Goal, by: Double) {
    Haptics.shared.play(.tap)
    does(nil, .slide) { planner.step(goal: goal.id, by: by) }
    after(goal)
  }
  func set(_ goal: Goal, to amount: Double) {
    does(nil, .slide) { planner.setAmount(goal: goal.id, amount) }
    after(goal)
  }
  /// For a goal that is reached the page steps aside, and so does what lies over it.
  private func after(_ old: Goal) {
    guard !old.isReached, contents.goals[old.id]?.isReached == true, contents.preferences.skyAside
    else { return }
    Task {
      if !Moves.isStill { try? await Task.sleep(for: .milliseconds(450)) }
      sheet = nil
    }
  }
  func save(_ goal: Goal) { does { planner.save(goal) } }
  func delete(_ goal: Goal) { does { planner.deleteGoal(goal.id) } }

  // MARK: Dates

  func save(_ event: DateEvent) { does { planner.save(event) } }
  func delete(_ event: DateEvent) { does { planner.deleteEvent(event.id) } }

  func save(_ quote: Quote) { does { planner.save(quote) } }
  func delete(_ quote: Quote) { does { planner.deleteQuote(quote.id) } }

  // MARK: Routines

  func tick(_ it: RoutineOnDay, from: CGPoint? = nil) {
    does(from, .slide) { planner.log(routine: it.id, it.day, done: !it.isDone) }
  }
  func set(_ it: RoutineOnDay, to amount: Double) {
    Haptics.shared.play(.tap)
    does(nil, .slide) { planner.log(routine: it.id, it.day, amount: max(0, amount)) }
  }
  func save(_ routine: Routine) { does { planner.save(routine) } }
  func askToDelete(_ routine: Routine) {
    ask(
      "Delete the routine “\(routine.name)”?",
      "All of its history goes with it. This can’t be undone.", verb: "Delete the routine"
    ) { [self] in
      sheet = nil
      does { planner.deleteRoutine(routine.id) }
    }
  }

  // MARK: Focus and settings

  func press(_ action: FocusTimer.Action, from: CGPoint? = nil) {
    does(from) {
      planner.timer(action)
      return nil
    }
  }
  func changeFocus(_ with: (inout FocusSettings) -> Void) {
    var new = contents.focus
    with(&new)
    guard new != contents.focus else { return }
    does(nil, .slide) { planner.save(new) }
  }
  func changePreferences(_ with: (inout Preferences) -> Void) {
    var new = contents.preferences
    with(&new)
    guard new != contents.preferences else { return }
    does(nil, .slide) { planner.save(new) }
  }
}

/// Tasks that were done a moment ago stay where they were for 0.62 s, and go to *Done* then.
@MainActor @Observable final class Lingers {
  static let shared = Lingers()
  private(set) var ids: Set<String> = []

  func stays(_ id: String) {
    guard !Moves.isStill else { return }
    ids.insert(id)
    Task {
      try? await Task.sleep(for: .milliseconds(620))
      withAnimation(Moves.by(.settle)) { _ = ids.remove(id) }
    }
  }
  func drop(_ id: String) { ids.remove(id) }

  /// The contents as the groups of a page see them.
  func seen(_ contents: Contents) -> Contents {
    guard !ids.isEmpty else { return contents }
    var it = contents
    for id in ids { it.todos[id]?.isDone = false }
    return it
  }
}

extension EnvironmentValues {
  /// How what is in a sheet opens another one over it. Nil: it lies on a page.
  @Entry var opensOver: Opener?
}
/// What was opened out of a sheet: `opensOver?(.goal(…))`.
@MainActor @Observable final class Opener {
  var sheet: Sheet?
  func callAsFunction(_ sheet: Sheet) { self.sheet = sheet }
}

/// Where something stands on the screen, asked at the moment it is pressed and never while it scrolls.
@MainActor final class Whereabout {
  private var proxy: GeometryProxy?
  func stands(_ proxy: GeometryProxy) { self.proxy = proxy }
  var middle: CGPoint? {
    proxy.map {
      let it = $0.frame(in: .global)
      return CGPoint(x: it.midX, y: it.midY)
    }
  }
  /// The circle at the beginning of a row.
  var circle: CGPoint? {
    proxy.map {
      let it = $0.frame(in: .global)
      return CGPoint(x: it.minX + 30, y: it.midY)
    }
  }
}
extension View {
  func standing(_ at: Whereabout) -> some View {
    background {
      GeometryReader { proxy in
        let _ = at.stands(proxy)
        Color.clear
      }
      .accessibilityHidden(true)
    }
  }
}
