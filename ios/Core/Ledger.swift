import Foundation
import Synchronization
import Wire

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// One request that went over the wire.
public struct Crossing: Identifiable, Hashable, Sendable {
  public enum End: Hashable, Sendable {
    case answered(Int)
    /// No answer came.
    case none
  }
  public let id: Int
  public let at: Date
  /// `GET`, `POST` …
  public let method: String
  /// Below `/api/v1`, without what was asked in it: `goals/…/increment`.
  public let path: String
  public let end: End
  public let milliseconds: Int
  public let sent: Int
  public let received: Int
  /// It did what it was to do.
  public var isFine: Bool { if case .answered(let status) = end { status < 400 } else { false } }

  public init(
    id: Int, at: Date, method: String, path: String, end: End, milliseconds: Int, sent: Int = 0,
    received: Int = 0
  ) {
    self.id = id
    self.at = at
    self.method = method
    self.path = path
    self.end = end
    self.milliseconds = milliseconds
    self.sent = sent
    self.received = received
  }
}

/// What went between the phone and its server since the app began. Nothing of a task or a key is in it.
public struct Ledger: Sendable {
  /// The last 40, the oldest first.
  public var crossings: [Crossing] = []
  public var requests = 0
  public var failed = 0
  /// In bytes.
  public var sent = 0
  public var received = 0
  /// How many changes the server took, and when the last of them.
  public var taken = 0
  public var takenAt: Date?
  /// How often it told of something, and when last.
  public var heard = 0
  public var heardAt: Date?
  /// The live line is open.
  public var isLive = false
  /// How far the server's clock is ahead of the phone's, in seconds. Nil until it answered.
  public var clock: Int?
  public init() {}

  /// Of those that were answered.
  public var times: [Int] { crossings.filter { $0.end != .none }.map(\.milliseconds) }
  /// The usual time of the last ones.
  public var usual: Int? {
    let all = times.sorted()
    return all.isEmpty ? nil : all[all.count / 2]
  }

  mutating func add(_ one: Crossing) {
    crossings.append(one)
    if crossings.count > 40 { crossings.removeFirst() }
    requests += 1
    if !one.isFine { failed += 1 }
    sent += one.sent
    received += one.received
  }
}

/// The way out of the app, with everything that goes over it written down.
final class Counted: Transport {
  private let under: any Transport
  private let ledger = Mutex(Ledger())

  init(_ under: any Transport) { self.under = under }

  var now: Ledger { ledger.withLock { $0 } }
  func write(_ change: (inout Ledger) -> Void) { ledger.withLock { change(&$0) } }

  func answer(_ request: URLRequest) async throws -> Reply {
    let (at, began) = (Date(), ContinuousClock.now)
    do {
      let reply = try await under.answer(request)
      end(request, at, began, .answered(reply.status), reply.body.count, reply.headers["date"])
      return reply
    } catch {
      // (Called off by the app itself: that says nothing of the server.)
      if !(error is CancellationError), (error as? URLError)?.code != .cancelled {
        end(request, at, began, .none, 0, nil)
      }
      throw error
    }
  }
  func pour(_ request: URLRequest) async throws -> Pouring {
    let (at, began) = (Date(), ContinuousClock.now)
    do {
      let pouring = try await under.pour(request)
      end(request, at, began, .answered(pouring.head.status), 0, pouring.head.headers["date"])
      return pouring
    } catch {
      if !(error is CancellationError), (error as? URLError)?.code != .cancelled {
        end(request, at, began, .none, 0, nil)
      }
      throw error
    }
  }

  private func end(
    _ request: URLRequest, _ at: Date, _ began: ContinuousClock.Instant, _ end: Crossing.End,
    _ received: Int, _ date: String?
  ) {
    let took = began.duration(to: .now)
    let path = (request.url?.path ?? "").replacingOccurrences(of: "/api/v1/", with: "")
    // An id in it says nothing to anybody.
    let plain = path.split(separator: "/").map { $0.utf8.count > 24 ? "…" : String($0) }
    ledger.withLock { it in
      it.add(
        Crossing(
          id: it.requests, at: at, method: request.httpMethod ?? "GET",
          path: plain.joined(separator: "/"), end: end,
          milliseconds: Int(took / .milliseconds(1)), sent: request.httpBody?.count ?? 0,
          received: received))
      if let date, let there = Self.date(date) {
        it.clock = Int(there.timeIntervalSince(Date()).rounded())
      }
    }
  }

  /// `Thu, 31 Dec 2026 19:12:00 GMT`. By hand: a formatter for each answer would take longer than the rest.
  static func date(_ text: String) -> Date? {
    let parts = text.split(whereSeparator: { $0 == " " || $0 == ":" })
    guard parts.count == 8, let day = Int(parts[1]), let year = Int(parts[3]),
      let month = Words.months.firstIndex(where: { $0.hasPrefix(parts[2]) }),
      let hour = Int(parts[4]), let minute = Int(parts[5]), let second = Int(parts[6])
    else { return nil }
    let days = Day(year: year, month: month + 1, day: day).number
    return Date(
      timeIntervalSince1970: Double(days * 86_400 + hour * 3600 + minute * 60 + second))
  }
}
