/** What the database says when it refuses a change, and what that means to somebody who is not one. */
const WORDS: readonly (readonly [RegExp, string])[] = [
  [/_(name|text)_chk/, "Its name is empty or too long."],
  [/_description_chk/, "Its description is too long."],
  [/_author_chk/, "The author’s name is too long."],
  [/_emoji_chk/, "Its emoji can’t be kept."],
  [/_unit_chk/, "Its unit is too long."],
  [
    /_(total|current|amount)_chk|invalid amount|out of range/i,
    "Its number is too small or too large.",
  ],
  [
    /_(dates|list_no_dates|time_needs_date)_chk|date.*(range|format)/i,
    "Its dates don’t go together.",
  ],
  [/_(weekdays|interval|frequency)_chk/, "Its days don’t go together."],
  [/not scheduled on/i, "The routine isn’t planned for that day."],
  [/invalid website/i, "That is not the address of a website."],
  [/list not found|foreign key/i, "The list it belongs to was deleted."],
  [/not found/i, "It was deleted on another device."],
  [/duplicate key/i, "It is there already."],
];

/** Why a change was not taken, in words the owner can do something with. */
export function refusal(said: string): string {
  if (said === "It was deleted on another device.") return said;
  return WORDS.find(([sign]) => sign.test(said))?.[1] ?? "Your server did not take it.";
}
