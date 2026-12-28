// Reads the report that `elm make --report=json` writes, prints each error as the compiler's own text would,
// and sends each one to the caller as an @error_raised event.
// Usage: node compile-errors.js <report file> <calls pipe or "">
const fs = require("fs");
const path = require("path");

const [reportFile, callsPipe] = process.argv.slice(2);
const report = fs.readFileSync(reportFile, "utf8");

// These titles come from the compiler's parser (Reporting/Error/Syntax.hs in elm/compiler 0.19.1).
// No other part of the compiler uses them, so they tell a syntax error from the rest.
const syntaxTitles = new Set([
  "BAD INFIX", "BAD MODULE DECLARATION", "BAD UNICODE ESCAPE", "ENDLESS COMMENT", "ENDLESS SHADER",
  "ENDLESS STRING", "EXPECTING DECLARATION", "EXPECTING DEFINITION", "EXPECTING IMPORT ALIAS",
  "EXPECTING IMPORT NAME", "EXPECTING MODULE NAME", "EXPECTING RECORD ACCESSOR", "EXPECTING TYPE ALIAS NAME",
  "EXPECTING TYPE NAME", "EXTRA COMMA", "INVALID EFFECT MODULE", "LEADING ZEROS", "LET PROBLEM",
  "MISSING ARGUMENT", "MISSING ARROW", "MISSING EXPRESSION", "MISSING SINGLE QUOTE", "MODULE NAME MISMATCH",
  "MODULE NAME MISSING", "NAME MISMATCH", "NEED MORE INDENTATION", "NEEDS DOUBLE QUOTES", "NO PORTS", "NO TABS",
  "PACKAGES CANNOT HAVE PORTS", "PORT PROBLEM", "RESERVED SYMBOL", "RESERVED WORD", "SHADER PROBLEM",
  "SYNTAX PROBLEM", "TOO MUCH INDENTATION", "UNKNOWN ESCAPE", "WEIRD DECLARATION", "WEIRD ELSE BRANCH",
  "WEIRD HEXIDECIMAL", "WEIRD NUMBER",
]);
// The parser also builds titles such as "UNFINISHED LIST" from a word. "PROBLEM IN DOCS" comes from the docs checker.
const syntaxPrefixes = ["UNFINISHED ", "UNEXPECTED ", "STRAY ", "PROBLEM IN "];

function kindOf(title) {
  if (title === "PROBLEM IN DOCS") return "compile";
  if (syntaxTitles.has(title) || syntaxPrefixes.some((prefix) => title.startsWith(prefix))) return "syntax";
  return "compile";
}

// A message is a list of plain strings and styled pieces, such as the red ^^^ under the code.
function text(message) {
  return message.map((piece) => (typeof piece === "string" ? piece : piece.string)).join("");
}

// The compiler's header is 80 characters wide: "-- TYPE MISMATCH ---------- src/Main.elm".
function header(title, file) {
  const dashes = Math.max(1, 80 - 5 - title.length - file.length);
  return `-- ${title} ${"-".repeat(dashes)} ${file}`;
}

function escape(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
}

let parsed;
try {
  parsed = JSON.parse(report);
} catch {
  // Anything that isn't a report, such as a crash of the compiler, goes out as it came.
  process.stderr.write(report);
  send([["compile", "", "", report.trim()]]);
  process.exit(0);
}

const events = [];
const printed = [];
if (parsed.type === "error") {
  // A problem with the project, such as elm.json, has no region.
  const file = parsed.path || "";
  const body = text(parsed.message);
  printed.push(`${header(parsed.title, file)}\n\n${body}`);
  events.push(["compile", "", parsed.title, body]);
} else {
  for (const error of parsed.errors) {
    const file = path.relative(process.cwd(), error.path);
    for (const problem of error.problems) {
      const body = text(problem.message);
      const raw = `${header(problem.title, file)}\n\n${body}`;
      printed.push(raw);
      const { start, end } = problem.region;
      const pairs = ["file", path.basename(error.path), "start_column", start.column, "end_line", end.line, "end_column", end.column, "raw", raw];
      events.push([kindOf(problem.title), start.line, problem.title, body, ...pairs]);
    }
  }
}

let output = printed.join("\n\n") + "\n";
if (parsed.type !== "error") {
  const modules = parsed.errors.length;
  output += `\nDetected problems in ${modules} module${modules === 1 ? "" : "s"}.\n`;
}
process.stderr.write(output);
send(events);

function send(list) {
  if (!callsPipe) return;
  const lines = list.map((fields) => "@error_raised\t" + fields.map(escape).join("\t") + "\n");
  fs.appendFileSync(callsPipe, lines.join(""));
}
