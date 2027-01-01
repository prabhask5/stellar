import Core
import Foundation
import Testing
import Wire

@testable import App

@MainActor @Suite struct DeskTests {
  private func desk(_ place: Place = .universe, account: Account? = Invented.account) -> Desk {
    Desk(
      planner: Planner(
        showing: Invented.contents(), now: Invented.now, account: account,
        facts: ServerFacts(version: "1.6.0", takesProof: true), transport: InventedServer()),
      lock: Lock(in: InventedVault(), rounds: 2), choices: Choices(in: nil), place: place)
  }
  private func moment() async { try? await Task.sleep(for: .milliseconds(380)) }

  @Test func settingsLeadsBackToWhereOneWas() async {
    let it = desk(.goals)
    it.go(.settings(.list))
    await moment()
    it.go(.settings(.general))
    await moment()
    it.back()
    #expect(it.place == .settings(.list))
    await moment()
    it.back()
    #expect(it.place == .goals)
  }

  @Test func theSecondPressOfTheSameThumbGoesNowhere() {
    let it = desk()
    it.go(.tasks)
    it.go(.goals)
    #expect(it.place == .tasks)
  }

  @Test func withoutAnAccountTheAddressIsAskedFor() {
    #expect(desk(account: nil).before == .connect)
    #expect(desk().before == nil)
  }

  @Test func aLinkLeadsToItsPageAndAStrangeOneSaysSo() {
    let it = desk()
    it.openLink(Doorway.focus)
    #expect(it.place == .focus)
    it.openLink(Doorway.newTask)
    #expect(it.composing != nil)
    it.openLink(URL(string: "stellar://nowhere")!)
    #expect(it.place == .gone && it.composing == nil)
  }

  @Test func aQuestionThatAsksAnotherOneLeavesItThere() {
    let it = desk()
    it.ask("One?", "", verb: "Yes") {}
    let first = it.question?.id
    it.stay(first)
    it.ask("Two?", "", verb: "Yes") {}
    it.stay(first)
    #expect(it.question?.title == "Two?")
  }

  @Test func undoStandsStillUnderASheet() {
    let it = desk(.tasks)
    it.sheet = .timerSettings
    it.undo("Done.") {}
    #expect(it.toast.shown?.text == "Done.")
    #expect(it.toast.goesAt == nil)
    it.sheet = nil
    #expect(it.toast.goesAt != nil)
  }

  @Test func whatTheServerDoesNotTakeWithATokenIsNotAskedFor() async {
    let old = Desk(
      planner: Planner(
        showing: Invented.contents(), now: Invented.now, account: Invented.account,
        facts: ServerFacts(version: "1.3.0", takesProof: false), transport: InventedServer()),
      lock: Lock(in: InventedVault(), rounds: 2), choices: Choices(in: nil))
    let done = await old.withPasscode("") { _ in Issue.record("nobody typed a passcode") }
    #expect(!done && old.proof == nil)
    #expect(old.toast.shown?.text == "Your planner has to be updated for this.")
  }

  @Test func theLiveActivityIsReadAsThePlannerSendsIt() throws {
    let sent =
      #"{"status":"running","phase":"focus","round":1,"started_at":1766600400,"ends_at":1766601900,"remaining_ms":null,"total_ms":1500000,"version":7}"#
    let it = try JSONDecoder().decode(
      FocusActivityAttributes.ContentState.self, from: Data(sent.utf8))
    #expect(it.isRunning && it.phaseName == "Focus" && it.version == 7)
    #expect(it.starts == Date(timeIntervalSince1970: 1_766_600_400))
    #expect(String(describing: FocusActivityAttributes.self) == "FocusActivityAttributes")
  }
}
