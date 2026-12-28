// Debug.log is the only way an Elm program prints, and it can't learn its line.
// This script rewrites each Debug.log in the build's copy of Main.elm on line 7 into (worldsStdoutLogAt 7),
// and adds worldsStdoutLogAt at the end of the file, so no line moves.
// Its arguments' names start with "worlds", because Elm refuses a name that hides one of the student's.
// worldsStdoutLogAt prints the line in front of the text, and bin/run-program.js sends it as @stdout_written.
// Usage: node stdout-per-line.js <path to Main.elm>
const fs = require("fs");

const file = process.argv[2];
const source = fs.readFileSync(file, "utf8");

const helper = `


worldsStdoutLogAt : Int -> String -> a -> a
worldsStdoutLogAt worldsLine worldsTag worldsValue =
    Debug.log ("\\u{0001}S" ++ String.fromInt worldsLine ++ "\\t" ++ worldsTag) worldsValue
`;

// Splits the code into tokens that join back into the same text.
// Comments and strings count as space, so nothing inside them is rewritten.
function tokens(text) {
  const pattern =
    /(--[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'|\s+)|([A-Za-z_][A-Za-z0-9_]*)|(\{-)|([\s\S])/g;
  const found = [];
  let line = 1;
  let column = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    let value = match[0];
    let type = match[1] !== undefined ? "space" : match[2] !== undefined ? "name" : "other";
    if (match[3] !== undefined) {
      value = blockComment(text, match.index);
      pattern.lastIndex = match.index + value.length;
      type = "space";
    }
    found.push({ type, text: value, line, column });
    const lines = value.split("\n");
    line += lines.length - 1;
    column = lines.length > 1 ? lines[lines.length - 1].length : column + value.length;
  }
  return found;
}

// A block comment can hold another one.
function blockComment(text, start) {
  let depth = 0;
  let index = start;
  while (index < text.length) {
    if (text.startsWith("{-", index)) {
      depth += 1;
      index += 2;
    } else if (text.startsWith("-}", index)) {
      depth -= 1;
      index += 2;
      if (depth === 0) break;
    } else {
      index += 1;
    }
  }
  return text.slice(start, index);
}

const all = tokens(source);
const code = all.filter((token) => token.type !== "space");
const text = (index) => (code[index] ? code[index].text : "");

// The names this file gives to Debug and to its log, as in import Debug as D, and import Debug exposing (log).
const modules = new Set(["Debug"]);
let exposed = false;
const imports = new Set();
for (let index = 0; index < code.length; index++) {
  if (text(index) !== "import" || code[index].column !== 0) continue;
  let end = index + 1;
  while (end < code.length && code[end].column !== 0) end++;
  for (let inside = index; inside < end; inside++) imports.add(code[inside]);
  if (text(index + 1) !== "Debug" || text(index + 2) === ".") continue;
  let next = index + 2;
  if (text(next) === "as") {
    modules.add(text(next + 1));
    next += 2;
  }
  if (text(next) !== "exposing") continue;
  const list = code.slice(next + 1, end).map((token) => token.text);
  if (list.includes("log") || list.join("") === "(..)") exposed = true;
}

// A name that the file defines at the top level is the student's own.
if (code.some((token) => token.type === "name" && token.column === 0 && token.text === "log")) exposed = false;

let changed = false;
for (let index = 0; index < code.length; index++) {
  const token = code[index];
  if (token.type !== "name" || token.text !== "log" || imports.has(token)) continue;
  const before = text(index - 1);
  const after = text(index + 1);
  const qualified = before === "." && modules.has(text(index - 2)) && text(index - 3) !== ".";
  if (qualified) {
    // The module's name stays where it is, so Debug.log becomes (worldsStdoutLogAt 7) from the bracket placed before it.
    code[index - 2].text = "(";
    code[index - 1].text = "";
    token.text = `worldsStdoutLogAt ${code[index - 2].line})`;
    changed = true;
  } else if (exposed && before !== "." && !((after === "=" || after === ":") && text(index + 2) !== after)) {
    // A name before = or : is a record's field or a definition, and == and :: are operators.
    token.text = `(worldsStdoutLogAt ${token.line})`;
    changed = true;
  }
}

if (changed) {
  fs.writeFileSync(file, all.map((token) => token.text).join("").replace(/\s*$/, "") + helper);
}
