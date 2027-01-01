import SwiftUI

/// Every emoji iOS can draw in one sign, with the name Unicode gives it.
nonisolated enum Emojis {
  struct One: Identifiable, Sendable {
    let sign: String
    let name: String
    var id: String { sign }
  }
  /// Worked out once, when it is asked for the first time.
  static let all: [One] = {
    let blocks: [ClosedRange<UInt32>] = [
      0x1F600...0x1F64F, 0x1F900...0x1F9FF, 0x1F400...0x1F4FF, 0x1F300...0x1F3FF,
      0x1F680...0x1F6FF, 0x1F500...0x1F5FF, 0x1FA70...0x1FAFF, 0x2600...0x27BF, 0x2B00...0x2BFF,
    ]
    return blocks.joined().compactMap { code in
      guard let scalar = Unicode.Scalar(code) else { return nil }
      let about = scalar.properties
      guard about.isEmoji, !about.isEmojiModifier, let name = about.name else { return nil }
      return One(
        sign: about.isEmojiPresentation ? String(scalar) : "\(scalar)\u{FE0F}",
        name: name.lowercased())
    }
  }()
  /// What people call it where Unicode says something else.
  private static let known: [String: String] = [
    "run": "runner", "gym": "flexed", "muscle": "flexed", "groceries": "shopping trolley",
    "shop": "shopping", "study": "books", "trip": "airplane", "flight": "airplane",
    "travel": "airplane", "home": "house", "work": "briefcase", "water": "droplet",
    "coffee": "hot beverage", "goal": "direct hit", "target": "direct hit", "meditate": "lotus",
    "yoga": "lotus", "birthday": "birthday cake", "sleep": "sleeping", "love": "heart",
    "party": "party", "money": "money", "music": "musical", "phone": "telephone",
  ]
  static func named(_ words: String) -> [One] {
    let asked = words.lowercased().trimmingCharacters(in: .whitespaces)
    guard !asked.isEmpty else { return all }
    let other = known[asked]
    return all.filter { one in
      one.sign == asked || one.name.contains(asked)
        || (other.map { one.name.contains($0) } ?? false)
    }
  }

  private static let key = "emojis.lately"
  static var lately: [String] { UserDefaults.standard.stringArray(forKey: key) ?? [] }
  static func used(_ sign: String) {
    UserDefaults.standard.set(
      Array(([sign] + lately.filter { $0 != sign }).prefix(14)), forKey: key)
  }
}

struct EmojiSheet: View {
  let choose: @MainActor (String) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var asked = ""
  @State private var lately = Emojis.lately

  var body: some View {
    let found = Emojis.named(asked)
    SheetBody("Choose an emoji") {
      Field(nil, "Search emoji", text: $asked).padding(.bottom, 12)
      if found.isEmpty {
        EmptyCard("Nothing by that name", "Try another word.")
      } else {
        if asked.isEmpty, !lately.isEmpty {
          name("Used lately")
          grid(lately.map { .init(sign: $0, name: $0) })
        }
        if asked.isEmpty { name("All") }
        grid(found)
      }
    }
  }
  private func name(_ text: String) -> some View {
    Text(text).font(.small).foregroundStyle(Hue.faint).padding(.leading, 4).padding(.top, 6)
  }
  private func grid(_ all: [Emojis.One]) -> some View {
    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 0) {
      ForEach(all) { one in
        Button {
          Emojis.used(one.sign)
          choose(one.sign)
          dismiss()
        } label: {
          Text(one.sign).font(.system(size: 27)).frame(maxWidth: .infinity, minHeight: 46)
            .contentShape(.rect)
        }
        .buttonStyle(Gives())
        .accessibilityLabel(one.name)
      }
    }
  }
}
