import XCTest

/// A finger walks through the app, on an invented planner.
final class ScreensTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor private func open(_ step: String, still: Bool = true) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-demo", step] + (still ? ["-still"] : [])
    app.launch()
    return app
  }
  @MainActor private func sees(_ it: XCUIElement, _ seconds: Double = 20, line: UInt = #line) {
    guard !it.waitForExistence(timeout: seconds) else { return }
    XCTFail("\(it) is not there. What is: \(XCUIApplication().debugDescription)", line: line)
  }
  @MainActor private func any(_ app: XCUIApplication, _ beginning: String) -> XCUIElement {
    app.descendants(matching: .any).matching(
      NSPredicate(format: "label BEGINSWITH %@", beginning)
    ).firstMatch
  }

  @MainActor func testTheBarLeadsToEveryPage() {
    let app = open("universe")
    for tab in ["tasks", "goals", "routines", "focus", "universe"] {
      let key = app.buttons["tab-\(tab)"]
      sees(key)
      key.tap()
      let isThere = key.wait(for: \.isSelected, toEqual: true, timeout: 5)
      XCTAssertTrue(isThere, tab)
    }
  }

  @MainActor func testATaskIsDoneAndTakenBack() {
    let app = open("tasks", still: false)
    let circle = app.buttons["Complete: Call the dentist"]
    sees(circle)
    circle.tap()
    sees(app.staticTexts["said"])
    XCTAssertEqual(app.staticTexts["said"].label, "Done.")
    app.buttons["Undo"].tap()
    sees(circle)
  }

  @MainActor func testATaskIsWrittenDown() {
    let app = open("tasks", still: false)
    sees(app.buttons["plus"])
    app.buttons["plus"].tap()
    let field = app.descendants(matching: .any)["compose"].firstMatch
    sees(field)
    field.typeText("Post the letter\n")
    XCTAssertFalse(
      app.buttons["Complete: Call the dentist"].exists, "covered, and read all the same")
    app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
    sees(app.buttons["Complete: Post the letter"])
  }

  @MainActor func testSettingsAndBack() {
    let app = open("universe")
    sees(app.buttons["Settings"])
    app.buttons["Settings"].tap()
    sees(any(app, "General"))
    any(app, "General").tap()
    sees(app.buttons["back"].firstMatch)
    app.buttons["back"].firstMatch.tap()
    sees(any(app, "General"))
  }

  @MainActor func testALockAsksAndOpens() {
    let app = open("lock")
    sees(app.buttons["1"])
    for digit in ["1", "2", "3", "4", "5", "7"] { app.buttons[digit].tap() }
    sees(app.staticTexts["Not that one."])
    for digit in ["1", "2", "3", "4", "5", "6"] { app.buttons[digit].tap() }
    sees(app.buttons["tab-tasks"])
    app.buttons["tab-tasks"].tap()
    XCTAssertTrue(app.buttons["tab-tasks"].wait(for: \.isSelected, toEqual: true, timeout: 5))
  }

  /// As it is installed: no step, its own store, the keychain.
  @MainActor func testTheAppItselfBeginsWithTheAddress() {
    let app = XCUIApplication()
    app.launchArguments = []
    app.launch()
    let address = app.textFields["Address"]
    sees(address, 40)
    address.tap()
    address.typeText("localhost:9\n")
    sees(app.staticTexts["address-said"], 30)
  }

  @MainActor func testAQuestionIsAnsweredWithStay() {
    let app = open("question")
    sees(app.buttons["Stay"])
    app.buttons["Stay"].tap()
    XCTAssertTrue(app.buttons["Stay"].waitForNonExistence(timeout: 5))
  }

  @MainActor func testThePlannersPasscodeIsAskedForAndAWrongOneIsSaid() {
    let app = open("passcode")
    sees(app.buttons["1"])
    for _ in 0..<6 { app.buttons["1"].tap() }
    sees(app.staticTexts["Not that one."])
  }

  @MainActor func testWhatArrivesIsPressedInTheIsland() {
    let app = open("says-refused")
    let look = app.buttons["Look"]
    sees(look)
    look.tap()
    sees(app.staticTexts["Kept here"])
  }

  @MainActor func testAnAddressIsLookedAtAndTheTokenIsNext() {
    let app = open("connect")
    let address = app.textFields["Address"]
    sees(address)
    address.tap()
    address.typeText("planner.example.com\n")
    let token = app.secureTextFields["Token"]
    sees(token)
    XCTAssertTrue(token.wait(for: \.hasFocus, toEqual: true, timeout: 8) || token.isHittable)
  }

  /// Every step can be opened, and none of them ends the app.
  @MainActor func testEveryStepOpens() {
    let app = open("universe")
    app.terminate()
    for step in [
      "universe-everything", "tasks-writing", "task-list", "goal-list", "goal-edit", "event-new",
      "routines-day", "routine-edit", "focus-alone", "focus-sites", "settings-connection",
      "settings-kept", "arriving", "says-phase", "gone",
    ] {
      app.launchArguments = ["-demo", step, "-still"]
      app.launch()
      XCTAssertEqual(app.state, .runningForeground, step)
      app.terminate()
    }
  }
}
