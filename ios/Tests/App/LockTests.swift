import Core
import Foundation
import Testing
import Wire

@testable import App

@MainActor @Suite struct LockTests {
  private struct Who: Biometry {
    var isThere = true
    var knows = true
    func looks(_ why: String) async -> Lock.Looking { knows ? .knew : .failed }
  }
  private func lock(_ vault: InventedVault = .init(), _ who: Who = .init()) -> Lock {
    Lock(in: vault, rounds: 2, biometry: who)
  }

  @Test func offUntilAPasscodeIsChosenAndLockedAtTheNextStart() async {
    let vault = InventedVault()
    let first = lock(vault)
    #expect(!first.isOn && !first.isLocked)
    #expect(await first.choose("123456"))
    #expect(first.isOn && !first.isLocked)
    let next = lock(vault)
    #expect(next.isLocked && next.digits == 6)
    #expect(await next.enter("123457") == .wrong)
    #expect(next.isLocked)
    #expect(await next.enter("123456") == .right)
    #expect(next.isLocked, "its picture has an ending first")
    next.opened()
    #expect(!next.isLocked)
  }

  @Test func whatIsKeptIsNotThePasscode() async throws {
    let vault = InventedVault()
    #expect(await lock(vault).choose("918273"))
    let kept = try #require(vault.data(for: "lock"))
    #expect(!String(decoding: kept, as: UTF8.self).contains("918273"))
  }

  @Test(arguments: ["12345", "1234567890123", "12345a", ""])
  func aPasscodeHasSixToTwelveDigits(_ code: String) async {
    #expect(await lock().choose(code) == false)
  }

  @Test func fourWrongOnesAreFreeAndTheFifthRestsAlsoAfterANewStart() async {
    let vault = InventedVault()
    let it = lock(vault)
    _ = await it.choose("123456")
    for _ in 0..<4 { #expect(await it.enter("000000") == .wrong) }
    #expect(await it.enter("000000") == .rests)
    #expect(await it.enter("123456") == .rests, "not looked at while it rests")
    let next = lock(vault)
    #expect(next.rests != nil)
  }

  @Test func eachWrongOneAfterItCostsTwiceAsLongAndAnHourAtMost() {
    #expect(Lock.rest(after: 4) == 0)
    #expect(Lock.rest(after: 5) == 30)
    #expect(Lock.rest(after: 6) == 60)
    #expect(Lock.rest(after: 40) == 3600)
  }

  @Test func faceIDOpensAndForgivesAndAStrangerGetsTheKeys() async {
    let vault = InventedVault()
    let it = lock(vault)
    _ = await it.choose("123456")
    #expect(await it.useFace(true, why: ""))
    for _ in 0..<5 { _ = await it.enter("000000") }
    let next = lock(vault)
    await next.look("")
    #expect(next.face == .knew && next.rests == nil)
    let stranger = lock(vault, Who(knows: false))
    await stranger.look("")
    #expect(stranger.face == .failed && stranger.isLocked)
  }

  @Test func itAsksAfterTheTimeThatWasChosen() async {
    let it = lock()
    _ = await it.choose("123456")
    it.ask(.fiveMinutes)
    it.goesAway()
    it.comesBack()
    #expect(!it.isLocked)
    it.ask(.atOnce)
    it.goesAway()
    it.comesBack()
    #expect(it.isLocked)
  }

  @Test func switchedOffNothingIsLeft() async {
    let vault = InventedVault()
    let it = lock(vault)
    _ = await it.choose("123456")
    it.switchOff()
    #expect(vault.data(for: "lock") == nil)
    #expect(!lock(vault).isLocked)
  }

  @Test(arguments: [
    (24.0, "24 seconds"), (1, "a second"), (61, "2 minutes"), (60, "a minute"), (3600, "an hour"),
  ])
  func aRestIsSaidInWords(_ seconds: Double, _ words: String) {
    #expect(Lock.spoken(seconds) == words)
  }
}

/// What the lock has to hold where the keychain or whoever holds the iPhone does something else.
@MainActor @Suite struct LockHoldsTests {
  @Test func aKeychainThatDoesNotAnswerOpensNothing() async throws {
    let memory = try #require(UserDefaults(suiteName: "stellar-tests-\(UUID().uuidString)"))
    let vault = InventedVault()
    _ = vault.set(Data("{}".utf8), for: Account.key)
    let first = Lock(in: vault, rounds: 2, biometry: InventedFace(who: .none), memory: memory)
    #expect(await first.choose("123456"))
    let kept = try #require(vault.data(for: "lock"))
    _ = vault.set(nil, for: "lock")
    let next = Lock(in: vault, rounds: 2, biometry: InventedFace(who: .none), memory: memory)
    #expect(next.isLocked && next.isUnread)
    #expect(await next.enter("123456") == .rests)
    _ = vault.set(kept, for: "lock")
    next.readsAgain()
    #expect(await next.enter("123456") == .right)
  }
  @Test func aPhoneMadeOutOfABackupIsNotLockedForEver() throws {
    let memory = try #require(UserDefaults(suiteName: "stellar-tests-\(UUID().uuidString)"))
    memory.set(true, forKey: "lock")
    let it = Lock(
      in: InventedVault(), rounds: 2, biometry: InventedFace(who: .none), memory: memory)
    #expect(!it.isLocked)
  }
  @Test func aLinkThatComesWhileItIsLockedWaits() async {
    let lock = Lock(in: InventedVault(), rounds: 2, biometry: InventedFace(who: .none))
    _ = await lock.choose("123456")
    lock.close()
    let desk = Desk(
      planner: Planner(
        showing: Invented.contents(), now: Invented.now, account: Invented.account,
        transport: InventedServer()), lock: lock, choices: Choices(in: nil))
    desk.openLink(Doorway.newTask)
    #expect(desk.composing == nil, "no keyboard over the lock")
    desk.unlocks()
    for _ in 0..<40 where desk.composing == nil { try? await Task.sleep(for: .milliseconds(50)) }
    #expect(desk.composing != nil)
  }
}
