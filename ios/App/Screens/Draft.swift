import Core
import Foundation

/// A task that is being written down.
struct Draft: Equatable {
  var name = ""
  var note = ""
  /// A task in a list has neither a day nor a time.
  var due: Day?
  var time: TimeOfDay?
  var list: String?
  /// Nobody chose a day yet: the page's own day counts.
  var choseDay = false

  /// The day a page looks at, where that is another than today: the calendar says so.
  @MainActor static var pageDay: Day?

  init(due: Day? = nil) {
    self.due = due
    choseDay = due != nil
  }
}
