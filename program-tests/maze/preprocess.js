// Elm gives a function no way to learn the line it was named on.
// So the test runner's build runs this script over its copy of the code before the build that it runs.
// Each of the library's functions has a twin that takes the line, such as moveAt,
// and the script rewrites move on line 7 into (Maze.moveAt 7).
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];
const files = fs.readdirSync(dir).filter((name) => name.endsWith(".elm"));
const sources = new Map(files.map((name) => [name, fs.readFileSync(path.join(dir, name), "utf8")]));

// The functions that have a twin, for each module that has any.
const library = new Map();
for (const [name, source] of sources) {
  const twins = [...source.matchAll(/^([a-z]\w*)At : Int -> /gm)].map((match) => match[1]);
  if (twins.length > 0) library.set(path.basename(name, ".elm"), twins);
}

for (const [name, source] of sources) {
  if (library.has(path.basename(name, ".elm"))) continue;
  const rewritten = rewrite(source);
  if (rewritten !== source) fs.writeFileSync(path.join(dir, name), rewritten);
}

// Splits the code into tokens that join back into the same text.
// Comments and strings count as space, so nothing inside them is rewritten.
function tokens(source) {
  const pattern =
    /(--[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'|\s+)|([A-Za-z_][A-Za-z0-9_]*)|(\{-)|([\s\S])/g;
  const found = [];
  let line = 1;
  let column = 0;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    let text = match[0];
    let type = match[1] !== undefined ? "space" : match[2] !== undefined ? "name" : "other";
    if (match[3] !== undefined) {
      text = blockComment(source, match.index);
      pattern.lastIndex = match.index + text.length;
      type = "space";
    }
    found.push({ type, text, line, column });
    const lines = text.split("\n");
    line += lines.length - 1;
    column = lines.length > 1 ? lines[lines.length - 1].length : column + text.length;
  }
  return found;
}

// A block comment can hold another one.
function blockComment(source, start) {
  let depth = 0;
  let index = start;
  while (index < source.length) {
    if (source.startsWith("{-", index)) {
      depth += 1;
      index += 2;
    } else if (source.startsWith("-}", index)) {
      depth -= 1;
      index += 2;
      if (depth === 0) break;
    } else {
      index += 1;
    }
  }
  return source.slice(start, index);
}

function rewrite(source) {
  const all = tokens(source);
  const code = all.filter((token) => token.type !== "space");
  const text = (index) => (code[index] ? code[index].text : "");

  // The names this file gives to the library's modules and functions, as in
  // import Maze, import Maze as M, and import Maze exposing (move, turnLeft).
  const modules = new Map();
  const names = new Map();
  const imports = new Set();
  for (let index = 0; index < code.length; index++) {
    if (text(index) !== "import" || code[index].column !== 0) continue;
    let end = index + 1;
    while (end < code.length && code[end].column !== 0) end++;
    for (let inside = index; inside < end; inside++) imports.add(code[inside]);

    let next = index + 1;
    let module = text(next++);
    while (text(next) === ".") {
      module += "." + text(next + 1);
      next += 2;
    }
    if (!library.has(module)) continue;
    let alias = module;
    if (text(next) === "as") {
      alias = text(next + 1);
      next += 2;
    }
    modules.set(alias, library.get(module));
    if (text(next) !== "exposing") continue;
    const exposed = code.slice(next + 1, end).map((token) => token.text);
    for (const name of library.get(module)) {
      if (exposed.includes(name) || exposed.join("") === "(..)") names.set(name, alias);
    }
  }

  // A name that the file defines at the top level is the student's own.
  for (const token of code) {
    if (token.type === "name" && token.column === 0) names.delete(token.text);
  }

  for (let index = 0; index < code.length; index++) {
    const token = code[index];
    if (token.type !== "name" || imports.has(token)) continue;
    const before = text(index - 1);
    const after = text(index + 1);
    const qualified = before === "." && code[index - 2] && modules.has(text(index - 2)) && text(index - 3) !== ".";

    if (qualified && modules.get(text(index - 2)).includes(token.text)) {
      // The module's name stays where it is, so (Maze.move) becomes (Maze.moveAt 7) from the bracket placed before it.
      code[index - 2].text = "(" + text(index - 2);
      token.text = `${token.text}At ${token.line})`;
    } else if (names.has(token.text) && before !== "." && !((after === "=" || after === ":") && text(index + 2) !== after)) {
      // A name before = or : is a record's field or a definition, and == and :: are operators.
      token.text = `(${names.get(token.text)}.${token.text}At ${token.line})`;
    }
  }
  return all.map((token) => token.text).join("");
}
