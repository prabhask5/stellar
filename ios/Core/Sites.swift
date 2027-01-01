import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// What counts as a website (packages/shared/src/normalize.ts).
public enum Sites {
  public enum Read: Equatable, Sendable {
    case site(String)
    case wrong(String)
  }

  /// "https://www.YouTube.com/watch?v=1" is "youtube.com".
  public static func read(_ typed: String) -> Read {
    let nothing = Read.wrong("Enter a website, like youtube.com.")
    var it = typed.trimmed.lowercased()
    if let scheme = it.range(of: "://"),
      it[..<scheme.lowerBound].wholeMatch(of: /[a-z][a-z0-9+.\-]*/) != nil
    {
      it = String(it[scheme.upperBound...])
    }
    if let who = it.prefixMatch(of: /[^\/?#]*@/) { it.removeSubrange(who.range) }
    it = String(it.prefix { !"/?#".contains($0) })
    if let port = it.range(of: ":[0-9]+$", options: .regularExpression) { it.removeSubrange(port) }
    if it.hasPrefix("*.") { it.removeFirst(2) }
    if it.hasPrefix("www.") { it.removeFirst(4) }
    if it.hasSuffix(".") { it.removeLast() }
    if it.contains(where: { !$0.isASCII }), let host = ascii(it) { it = host }
    guard !it.isEmpty else { return nothing }
    if it.contains(where: \.isWhitespace) { return .wrong("A website can't contain spaces.") }
    if it.count > 253 { return .wrong("That address is too long.") }
    let labels = it.split(separator: ".", omittingEmptySubsequences: false)
    guard labels.count >= 2 else {
      return .wrong("\"\(it)\" needs a domain ending, like \(it).com.")
    }
    guard labels.allSatisfy({ $0.wholeMatch(of: /[a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?/) != nil })
    else { return .wrong("\"\(it)\" isn't a valid website address.") }
    if labels.last?.allSatisfy(\.isNumber) == true {
      return .wrong("IP addresses can't be blocked. Use a domain.")
    }
    return .site(it)
  }

  /// As browsers send it: "müller.de" is "xn--mller-kva.de".
  private static func ascii(_ host: String) -> String? {
    host.split(separator: ".", omittingEmptySubsequences: false).map { part in
      part.allSatisfy(\.isASCII)
        ? String(part) : "xn--" + Punycode.of(part.precomposedStringWithCanonicalMapping)
    }.joined(separator: ".")
  }

  /// What became of what was typed or pasted into a list: several at once, apart by commas, spaces, semicolons or lines.
  public struct Added: Equatable, Sendable {
    public var new: [String] = []
    public var there: [String] = []
    /// What is no website stays in the field.
    public var wrong: [String] = []
    /// The sentence for under the field, or nil.
    public var words: String?
  }

  static func sort(_ text: String, into there: Set<String>, planner: String?) -> Added {
    var out = Added()
    var why: [String] = []
    var own = false
    for part in text.split(whereSeparator: { $0.isWhitespace || $0 == "," || $0 == ";" }) {
      switch read(String(part)) {
      case .wrong(let words):
        out.wrong.append(String(part))
        why.append(words)
      case .site(let site):
        if let planner, planner == site || planner.hasSuffix("." + site) {
          own = true
          out.wrong.append(String(part))
        } else if there.contains(site) {
          if !out.there.contains(site) { out.there.append(site) }
        } else if !out.new.contains(site) {
          out.new.append(site)
        }
      }
    }
    if own {
      out.words = "That would close your planner too. Its own address stays open."
    } else if out.wrong.count > 1 {
      out.words =
        "\(out.wrong.count) entries are not valid websites: \(out.wrong.joined(separator: ", "))."
    } else if let only = why.first {
      out.words = only
    } else if out.there.count == 1, out.new.isEmpty {
      out.words = "\(out.there[0]) is already in this list."
    } else if !out.there.isEmpty {
      out.words =
        "\(out.there.count) \(out.there.count == 1 ? "was" : "were") already in this list."
    } else if out.new.isEmpty {
      out.words = "Enter a website, like youtube.com."
    }
    return out
  }
}

/// RFC 3492, one way.
enum Punycode {
  static func of(_ text: String) -> String {
    let all = text.unicodeScalars.map { Int($0.value) }
    var out = all.filter { $0 < 128 }.map { Character(Unicode.Scalar(UInt8($0))) }
    let basic = out.count
    if basic > 0 { out.append("-") }
    var (n, delta, bias, done) = (128, 0, 72, basic)
    func digit(_ d: Int) -> Character {
      Character(Unicode.Scalar(UInt8(d < 26 ? d + 97 : d + 22)))
    }
    while done < all.count {
      guard let next = all.filter({ $0 >= n }).min() else { break }
      delta += (next - n) * (done + 1)
      n = next
      for c in all {
        if c < n { delta += 1 }
        guard c == n else { continue }
        var q = delta
        var k = 36
        while true {
          let t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias
          if q < t { break }
          out.append(digit(t + (q - t) % (36 - t)))
          q = (q - t) / (36 - t)
          k += 36
        }
        out.append(digit(q))
        var d = done == basic ? delta / 700 : delta / 2
        d += d / (done + 1)
        var shift = 0
        while d > 455 {
          d /= 35
          shift += 36
        }
        bias = shift + 36 * d / (d + 38)
        delta = 0
        done += 1
      }
      delta += 1
      n += 1
    }
    return String(out)
  }
}
