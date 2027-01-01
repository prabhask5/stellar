import CryptoKit
import Foundation
import Testing

@testable import App

/// What comes sealed is opened with the app's own key (RFC 8291, its own example), and nothing else is.
@Suite struct SealedTests {
  private let key = Data(url64: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94")!
  private let auth = Data(url64: "BTBZMqHH6r4Tts7J_aSIgg")!
  private let sealed = Data(
    url64:
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  )!

  @Test func theExampleOfTheStandardIsOpened() throws {
    let open = try Sealed.open(sealed, key: key, auth: auth)
    #expect(String(decoding: open, as: UTF8.self) == "When I grow up, I want to be a watermelon")
  }
  @Test func anotherKeyOpensNothing() {
    let other = P256.KeyAgreement.PrivateKey().rawRepresentation
    #expect(throws: (any Error).self) { try Sealed.open(sealed, key: other, auth: auth) }
  }
}
