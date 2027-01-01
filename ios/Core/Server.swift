import Foundation
import Wire

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// What a planner says it is (`GET /api/v1/instance`).
public struct ServerFacts: Codable, Hashable, Sendable {
  public var version: String
  /// How many digits its passcode has: the last one sends it.
  public var passcodeLength: Int
  /// It takes a token with the passcode, for what a token alone may not. An older one has to be updated for it.
  public var takesProof: Bool
  /// Its own key for notifications. Nil: it can't send any yet.
  public var pushKey: String?
  /// Which planner it is, so that a new address of the same one is known.
  var planner: String?

  public init(
    version: String = "", passcodeLength: Int = 6, takesProof: Bool = true, pushKey: String? = nil
  ) {
    self.version = version
    self.passcodeLength = passcodeLength
    self.takesProof = takesProof
    self.pushKey = pushKey
  }
  init(_ it: JSON) {
    self.init(
      version: it["version"]?.text ?? "",
      passcodeLength: it["passcode_length"]?.int.map { Int($0) } ?? 6,
      takesProof: it["proof"]?.list?.contains("passcode") == true, pushKey: it["push_key"]?.text)
    planner = it["supabaseUrl"]?.text
  }
}

public struct Passkey: Identifiable, Hashable, Sendable {
  public let id: String
  public let name: String
  /// The address it was made at: it works nowhere else.
  public let host: String
  public let createdAt: Moment?
  public let usedAt: Moment?
}

public struct APIToken: Identifiable, Hashable, Sendable {
  public let id: String
  public let name: String
  /// Its first letters.
  public let hint: String
  public let createdAt: Moment?
  public let usedAt: Moment?
  /// The one this app has.
  public let isThis: Bool
  /// The token itself: only in the answer that made it, this once.
  public let whole: String?
}

/// Where the data is (`GET /api/setup/connection`).
public struct Database: Hashable, Sendable {
  public let address: String
  public let isReachable: Bool
  /// Of its tables. Nil: none are there.
  public let tables: Int?
  public let latest: Int
  public let isCurrent: Bool
  /// The server can update them. Else it is done by hand.
  public let updatesItself: Bool
  /// Without it devices can only be signed out all together.
  public let hasAddress: Bool
  /// `RESET_PASSCODE` is still set.
  public let resetsPasscode: Bool
  public let publicAddress: String?
  /// Where the server has the key its configuration is locked with: `env`, or a file of its own.
  public let keySource: String?
  public let version: String
}

/// One line of *Test it*.
public struct Check: Identifiable, Hashable, Sendable {
  public let id: String
  public let label: String
  public let isFine: Bool
  public let message: String
  public let hint: String?
}

/// Everything that the server alone can answer. Each of these ends within 20 seconds and is sent once: where no answer
/// came, read the list again and show what is there.
///
/// What needs the planner's passcode throws `refused` with the code `wrong_passcode` or `needs_proof`, and `wait` with
/// the seconds. The passcode goes with that one request, in its body, and is kept nowhere.
public struct Server: Sendable {
  public let account: Account
  let transport: any Transport
  var limit = Duration.seconds(20)

  init(_ account: Account, _ transport: any Transport) {
    self.account = account
    self.transport = transport
  }

  // MARK: How it asks

  /// `path` is below `/api`.
  static func request(
    _ origin: URL, _ token: String?, _ method: String, _ path: String, _ query: [String: String],
    _ body: Data?
  ) -> URLRequest {
    var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false) ?? URLComponents()
    parts.percentEncodedPath = "/api/" + path
    if !query.isEmpty {
      parts.percentEncodedQuery = query.sorted { $0.key < $1.key }
        .map { Address.part($0.key) + "=" + Address.part($0.value) }.joined(separator: "&")
    }
    var request = URLRequest(url: parts.url ?? origin)
    request.httpMethod = method
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    if let body {
      request.httpBody = body
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    return request
  }

  /// Whatever it answers. Throws only where there is no answer.
  func reply(
    _ method: String, _ path: String, _ query: [String: String] = [:], _ body: Data? = nil
  ) async throws(Trouble) -> Reply {
    let request = Self.request(
      account.address.origin, account.token, method, path, query, body)
    // (called off before it left: then it never does)
    guard !Task.isCancelled else { throw .notAnswering }
    do {
      return try await Self.within(limit) { [transport] in try await transport.answer(request) }
    } catch {
      throw Self.trouble(error, changes: method != "GET")
    }
  }
  func ask(
    _ method: String, _ path: String, _ query: [String: String] = [:], _ body: Data? = nil
  ) async throws(Trouble) -> Data {
    let reply = try await reply(method, path, query, body)
    if let trouble = Self.trouble(reply) { throw trouble }
    return reply.body
  }
  /// With the passcode, where there is one.
  func tell(
    _ method: String, _ path: String, _ body: [String: JSON] = [:], passcode: String? = nil
  ) async throws(Trouble) -> JSON {
    var body = body
    if let passcode { body["proof"] = ["passcode": .text(passcode)] }
    guard let it = JSON(parsing: try await ask(method, path, [:], JSON.object(body).data)) else {
      throw .notUnderstood
    }
    return it
  }
  private func read(_ path: String) async throws(Trouble) -> JSON {
    guard let it = JSON(parsing: try await ask("GET", path)) else { throw .notUnderstood }
    return it
  }

  /// What an answer that is none of 2xx means. Only the server's own word is final.
  static func trouble(_ reply: Reply) -> Trouble? {
    let isPage = reply.headers["content-type"]?.lowercased().hasPrefix("text/html") == true
    if (200..<300).contains(reply.status) { return isPage ? .gate : nil }
    let said = JSON(parsing: reply.body)?["error"]
    let code = said?["code"]?.text
    let no = Trouble.Refusal(
      status: reply.status, code: code ?? "", message: said?["message"]?.text ?? "")
    let after =
      reply.headers["retry-after"].flatMap(Double.init) ?? said?["retry_after_seconds"]?.number
    if reply.status == 429 { return .wait(seconds: min(max(after ?? 5, 0), 3600), no) }
    if reply.status == 503, let after { return .wait(seconds: min(max(after, 0), 3600), no) }
    if code != nil { return reply.status == 401 ? .signedOut : .refused(no) }
    if (300..<400).contains(reply.status) || [401, 403].contains(reply.status)
      || isPage && reply.status < 500
    {
      return .gate
    }
    return .notUnderstood
  }
  static func trouble(_ error: any Error, changes: Bool) -> Trouble {
    if let it = error as? Trouble { return it }
    switch (error as? URLError)?.code {
    case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff, .callIsActive:
      return .noSignal
    case .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed, .secureConnectionFailed,
      .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateNotYetValid,
      .serverCertificateHasUnknownRoot, .appTransportSecurityRequiresSecureConnection:
      return .notAnswering
    default: return changes ? .unanswered : .notAnswering
    }
  }
  private struct TooLong: Error {}
  static func within<Value: Sendable>(
    _ limit: Duration, _ work: @escaping @Sendable () async throws -> Value
  ) async throws -> Value {
    try await withThrowingTaskGroup(of: Value.self) { group in
      defer { group.cancelAll() }
      group.addTask { try await work() }
      group.addTask {
        try await Task.sleep(for: limit)
        throw TooLong()
      }
      guard let it = try await group.next() else { throw TooLong() }
      return it
    }
  }

  // MARK: What a token alone may

  public func facts() async throws(Trouble) -> ServerFacts {
    ServerFacts(try await read("v1/instance"))
  }

  /// Makes this iPhone a device with a star of its own, or gives it its name again.
  func register(_ name: String) async throws(Trouble) -> Device {
    let it = try await tell("POST", "v1/devices", ["name": .text(String(name.prefix(120)))])
    guard let id = it["id"]?.text, let row = it.object, let device = Device(id: id, row: row) else {
      throw .notUnderstood
    }
    return device
  }
  public func devices() async throws(Trouble) -> [Device] {
    guard let all = try await read("v1/devices")["data"]?.list else { throw .notUnderstood }
    return all.compactMap { one in
      guard let row = one.object, let id = one["id"]?.text, one["revoked_at"]?.text == nil else {
        return nil
      }
      return Device(id: id, row: row)
    }
  }

  public func connection() async throws(Trouble) -> Database {
    let it = try await read("setup/connection")
    guard let address = it["supabaseUrl"]?.text else { throw .notUnderstood }
    return Database(
      address: address, isReachable: it["reachable"]?.bool ?? false,
      tables: it["schemaVersion"]?.int.map { Int($0) },
      latest: Int(it["latestSchemaVersion"]?.int ?? 0), isCurrent: it["upToDate"]?.bool ?? false,
      updatesItself: it["updates"]?.text == "itself",
      hasAddress: it["hasDatabaseUrl"]?.bool ?? false,
      resetsPasscode: it["resetPasscodeEnv"]?.bool ?? false,
      publicAddress: it["publicAppUrl"]?.text, keySource: it["appSecretSource"]?.text,
      version: it["version"]?.text ?? "")
  }
  /// *Test it*.
  public func testConnection() async throws(Trouble) -> [Check] {
    guard let all = try await tell("POST", "setup/connect", ["dryRun": true])["checks"]?.list
    else { throw .notUnderstood }
    return all.compactMap { one in
      guard let id = one["id"]?.text else { return nil }
      return Check(
        id: id, label: one["label"]?.text ?? id, isFine: one["ok"]?.bool ?? false,
        message: one["message"]?.text ?? "", hint: one["hint"]?.text)
    }
  }
  /// *Update the tables*. Nil: done; else the server's sentence.
  public func updateTables() async throws(Trouble) -> String? {
    var slow = self
    slow.limit = .seconds(120)
    let body = try await slow.ask("POST", "setup/migrate", [:], JSON.object([:]).data)
    let lines = body.split(separator: 0x0A).compactMap { JSON(parsing: Data($0)) }
    guard let last = lines.last(where: { $0["type"]?.text == "result" }) else {
      throw .notUnderstood
    }
    if last["ok"]?.bool == true { return nil }
    return last["message"]?.text ?? last["error"]?["message"]?.text ?? last["error"]?.text
      ?? "The tables could not be updated."
  }

  /// The whole planner as a file.
  public func export() async throws(Trouble) -> Data {
    var slow = self
    slow.limit = .seconds(120)
    let body = try await slow.ask("GET", "v1/export")
    guard JSON(parsing: body)?["format"]?.text == "stellar-planner-export" else {
      throw .notUnderstood
    }
    return body
  }
  /// How many things came in.
  func bringIn(_ file: Data) async throws(Trouble) -> Int {
    guard JSON(parsing: file)?["format"]?.text == "stellar-planner-export" else {
      throw .refused(
        .init(status: 400, code: "bad_request", message: "That file is not a Stellar export."))
    }
    var slow = self
    slow.limit = .seconds(120)
    return Self.sum(JSON(parsing: try await slow.ask("POST", "v1/import", [:], file)) ?? .null)
  }
  private static func sum(_ it: JSON) -> Int {
    switch it {
    case .int(let n): Int(n)
    case .object(let all): all.values.reduce(0) { $0 + sum($1) }
    default: 0
    }
  }

  // MARK: With the planner's passcode

  public func passkeys(passcode: String) async throws(Trouble) -> [Passkey] {
    let it = try await tell("POST", "v1/auth/passkeys/read", passcode: passcode)
    guard let all = it["data"]?.list else { throw .notUnderstood }
    return all.compactMap { one in
      guard let id = one["id"]?.text else { return nil }
      return Passkey(
        id: id, name: one["name"]?.text ?? "Passkey", host: one["host"]?.text ?? "",
        createdAt: one["created_at"]?.text.flatMap { Moment($0) },
        usedAt: one["last_used_at"]?.text.flatMap { Moment($0) })
    }
  }
  public func removePasskey(_ id: String, passcode: String) async throws(Trouble) {
    _ = try await tell("DELETE", "v1/auth/passkeys/\(Address.part(id))", passcode: passcode)
  }

  public func tokens(passcode: String) async throws(Trouble) -> [APIToken] {
    let it = try await tell("POST", "v1/tokens/read", passcode: passcode)
    guard let all = it["data"]?.list else { throw .notUnderstood }
    return all.compactMap(token)
  }
  /// Its `whole` is the token, to be shown this once.
  public func makeToken(name: String, passcode: String) async throws(Trouble) -> APIToken {
    let it = try await tell("POST", "v1/tokens", ["name": .text(name)], passcode: passcode)
    guard let token = token(it), token.whole != nil else { throw .notUnderstood }
    return token
  }
  public func stopToken(_ id: String, passcode: String) async throws(Trouble) {
    _ = try await tell("DELETE", "v1/tokens/\(Address.part(id))", passcode: passcode)
  }
  private func token(_ it: JSON) -> APIToken? {
    guard let id = it["id"]?.text else { return nil }
    return APIToken(
      id: id, name: it["name"]?.text ?? "", hint: it["hint"]?.text ?? "",
      createdAt: it["created_at"]?.text.flatMap { Moment($0) },
      usedAt: it["last_used_at"]?.text.flatMap { Moment($0) },
      isThis: it["current"]?.bool ?? false, whole: it["token"]?.text)
  }

  public func signOut(device id: String, passcode: String) async throws(Trouble) {
    _ = try await tell("DELETE", "v1/devices/\(Address.part(id))", passcode: passcode)
  }
  /// Every device that is signed in. Tokens go on working, this app's too.
  public func signOutEverywhere(passcode: String) async throws(Trouble) {
    _ = try await tell("POST", "v1/auth/logout-everywhere", passcode: passcode)
  }
  public func changePasscode(to new: String, passcode: String) async throws(Trouble) {
    _ = try await tell(
      "POST", "v1/auth/passcode/change", ["new_passcode": .text(new)], passcode: passcode)
  }
  /// The tables as a script, to be run by hand.
  public func sql(passcode: String) async throws(Trouble) -> String {
    let body = JSON.object(["proof": ["passcode": .text(passcode)]]).data
    return String(decoding: try await ask("POST", "setup/sql/read", [:], body), as: UTF8.self)
  }
  /// Whether the tables are there.
  public func verifyTables(passcode: String) async throws(Trouble) -> Bool {
    try await tell("POST", "setup/verify", passcode: passcode)["ok"]?.bool ?? false
  }
}

extension Trouble {
  /// "Not that one."
  public var isWrongPasscode: Bool {
    if case .refused(let no) = self { no.code == "wrong_passcode" } else { false }
  }
}
