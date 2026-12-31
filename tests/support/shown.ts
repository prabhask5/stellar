// What the app can show, read from its source: every text somebody can come to see or hear, and every
// movement a style or an event of the sky has. A test plays the journeys and holds them against it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { fromRoot } from "./paths.ts";

/** Where the app's own words are. (The demo's are not the app's.) */
const PLACES = ["apps/web/components", "apps/web/app", "apps/web/lib/client", "apps/web/lib/light"];
const NOT_THE_APPS =
  /\/(demo|api)\/|\/icons(-more)?\.tsx$|\/(demo|demo-data|demo-server|supabase|session)\.tsx?$/;

export interface Text {
  /** As it is in the source, with `…` for what is put in. */
  words: string;
  file: string;
  /** Whether something on the page says it. */
  isIn: (text: string) => boolean;
}

const files = (dir: string): string[] =>
  existsSync(fromRoot(dir))
    ? readdirSync(fromRoot(dir), { recursive: true, withFileTypes: true })
        .filter((each) => each.isFile() && /\.tsx?$/.test(each.name))
        .map((each) => path.join(each.parentPath, each.name))
        .filter((each) => !NOT_THE_APPS.test(each))
    : [];

/** Attributes whose words are read, or heard. */
const READ = /^(title|label|aria-label|about|placeholder|alt|say|name|now|fresh|again)$/;
/** Names in the code that look like words: a style, a key, a header, the shape of a picture. */
const NAMES =
  /^(use client|[a-z]+_[a-z_]+|[.#].*|\(function.*|M[\d-].*|url\(.*|data-.*|\d+px .*|[A-Z]{3,}|bin|find|pen|down|here|copy|passkey|broke|plus|take over|PublicKeyCredential)$/s;
/** Marks of the style: two words of which one says how something looks. */
const STYLES = /^(?=.*(^| )(\S+:)*-?[a-z]+-(\[|\w+)\S*( |$))[\w\s:[\]().,%#/&'*=+!-]+$/;
/** What the code calls things, and what it says to whoever looks into it. */
const CODE =
  /^(<(svg|rect)\b.*|color-mix\(.*|\[\w+\].*|\w+Error|\w+Manager|[a-z]+-[A-Z]\w*|[A-Z]\w*-[A-Z]\w*|[A-Z]+(_[A-Z]+)+|[a-z]+[A-Z]\w*)$/s;
const letters = (text: string) => /\p{L}{2}/u.test(text);

/** Whether a string in the source is something to read, and not a name of something in the code. */
function isRead(node: ts.Node, text: string): boolean {
  if (!letters(text) || NAMES.test(text) || CODE.test(text)) return false;
  if (STYLES.test(text) && isStyle(text)) return false;
  for (let at: ts.Node = node, up = node.parent; up; at = up, up = up.parent) {
    if (ts.isImportDeclaration(up) || ts.isExportDeclaration(up) || ts.isTypeNode(up)) return false;
    if (ts.isJsxAttribute(up)) return READ.test(up.name.getText());
    if (ts.isJsxExpression(up) && !ts.isJsxAttribute(up.parent)) return true;
    if (ts.isBinaryExpression(up) && /^[!=]==?$/.test(up.operatorToken.getText())) return false;
    // (What a message is about is how it is taken back, and is not read.)
    if (
      ts.isPropertyAssignment(up) &&
      up.name.getText() === "about" &&
      /messages\.ts$/.test(node.getSourceFile().fileName)
    )
      return false;
    // (What a command is found by.)
    if (ts.isPropertyAssignment(up) && up.name.getText() === "keywords") return false;
    if (ts.isElementAccessExpression(up) && up.argumentExpression === at) return false;
    if (ts.isCaseClause(up) && up.expression === at) return false;
    if (ts.isCallExpression(up) && up.arguments.includes(at as ts.Expression)) {
      const called = up.expression.getText();
      if (
        /(querySelector|matches|closest|import|getItem|setItem|removeItem|createElement|addEventListener|(?<!set)Error|matchMedia|RegExp|useTransition|classList|getPropertyValue|fetch|call)\b/.test(
          called,
        )
      )
        return false;
    }
    if (ts.isNewExpression(up)) return false;
    if (ts.isStatement(up) || ts.isSourceFile(up)) break;
  }
  // Elsewhere: a sentence, or a word with a capital.
  return /^\p{Lu}/u.test(text) || /\p{L} \p{L}/u.test(text);
}

/** At least half of it says how something looks: `text-fg h-11`, and not "a well-known one". */
function isStyle(text: string): boolean {
  const parts = text.trim().split(/\s+/);
  const marks = parts.filter((each) => /-(\[|\d|[a-z]+(-|$))|:[a-z[-]/.test(each));
  return marks.length * 2 >= parts.length;
}
/** As it is on the page: the source writes some signs by their name. */
const SIGNS: Record<string, string> = { rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", nbsp: " " };
const plain = (text: string) => text.replace(/&(\w+);/g, (all, name: string) => SIGNS[name] ?? all);

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

export function texts(): Text[] {
  const found = new Map<string, Text>();
  for (const file of PLACES.flatMap(files)) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const add = (parts: string[]) => {
      const words = tidy(parts.join("…"));
      if (found.has(words)) return;
      const isIn = (text: string) => {
        let from = 0;
        return parts.every((part) => {
          const at = text.indexOf(part.replace(/\s+/g, " "), from);
          from = at + part.length;
          return at >= 0;
        });
      };
      found.set(words, { words, file: path.relative(fromRoot("."), file), isIn });
    };
    const look = (node: ts.Node): void => {
      if (ts.isJsxText(node)) {
        if (letters(node.text)) add([plain(node.text.trim())]);
      } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (isRead(node, node.text)) add([node.text]);
      } else if (ts.isTemplateExpression(node)) {
        const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
        if (isRead(node, parts.join(" "))) add(parts);
      }
      ts.forEachChild(node, look);
    };
    look(source);
  }
  return [...found.values()];
}

/** Every movement that a style names. */
export const keyframes = (): string[] =>
  ["apps/web/app/globals.css", "apps/web/app/nebula.css"].flatMap((file) =>
    [...readFileSync(fromRoot(file), "utf8").matchAll(/@keyframes ([\w-]+)/g)].map(
      (each) => each[1] as string,
    ),
  );

/** Everything that can happen in the sky. */
export const events = (): string[] => {
  const source = readFileSync(fromRoot("packages/universe/src/bus.ts"), "utf8");
  const list = /COSMIC_EVENT_TYPES[^=]*=\s*\[([^\]]*)\]/.exec(source)?.[1] ?? "";
  return [...list.matchAll(/"(\w+)"/g)].map((each) => each[1] as string);
};
