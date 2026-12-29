// Turns a JavaScript error from the built program into an @error_raised event and one @error_frame_added event
// for each place in Main.elm on its stack.
// The built JavaScript has no lines of Main.elm, so a frame is named after the Main.elm function whose
// compiled code it is in, with the line that defines that function.
const fs = require("fs");
const path = require("path");

module.exports = function (build, send) {
  // Long recursion fills the stack, and the frames near the top are the student's own.
  Error.stackTraceLimit = 100;

  function escape(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
  }

  // Each of Main.elm's functions compiles to "var $author$project$Main$walk = ..." at the start of a line,
  // and its code runs until the next definition at the start of a line.
  function compiledRanges() {
    const ranges = [];
    let current = null;
    fs.readFileSync(path.join(build, "main.js"), "utf8")
      .split("\n")
      .forEach((text, index) => {
        if (!/^(var|function) /.test(text)) return;
        if (current) current.end = index;
        const match = text.match(/^var \$author\$project\$Main\$(\w+) =/);
        current = match ? { name: match[1], start: index + 1, end: Infinity } : null;
        if (current) ranges.push(current);
      });
    return ranges;
  }

  function definitionLines() {
    const lines = new Map();
    const file = path.join(build, "functions.tsv");
    if (!fs.existsSync(file)) return lines;
    for (const row of fs.readFileSync(file, "utf8").split("\n")) {
      const [name, line] = row.split("\t");
      if (line) lines.set(name, Number(line));
    }
    return lines;
  }

  // The Main.elm functions on the stack, innermost first, with a function that calls itself listed once for each run of calls.
  function frames(error) {
    const ranges = compiledRanges();
    const lines = definitionLines();
    const found = [];
    for (const text of String(error.stack || "").split("\n")) {
      const match = text.match(/main\.js:(\d+):\d+\)?$/);
      if (!match) continue;
      const line = Number(match[1]);
      const range = ranges.find((candidate) => line >= candidate.start && line <= candidate.end);
      if (!range || found[found.length - 1] === range.name) continue;
      found.push(range.name);
    }
    return found.map((name) => ({ name, line: lines.get(name) ?? "" }));
  }

  // Debug.todo names its line: "TODO in module `Main` on line 7" or "on lines 7 through 9", then the message.
  function describe(error) {
    const message = String(error.message ?? error);
    const todo = message.match(/^TODO in module `Main` on lines? (\d+)(?: through (\d+))?\n\n([\s\S]*)$/);
    if (todo) return { type: "Debug.todo", line: Number(todo[1]), endLine: todo[2], message: todo[3] };
    return { type: error.name || "Error", line: null, message };
  }

  return {
    // A line tracer knows the line that was running, and passes it as currentLine.
    send(error, currentLine) {
      const stack = frames(error);
      const { type, line, endLine, message } = describe(error);
      const fallback = currentLine ?? (stack[0] ? stack[0].line : "");
      const fields = ["runtime", line ?? fallback, type, message, "file", "Main.elm"];
      if (endLine) fields.push("end_line", endLine);
      fields.push("raw", `${error.name || "Error"}: ${error.message ?? error}`);
      send("@error_raised\t" + fields.map(escape).join("\t"));
      for (const frame of stack) {
        send(["@error_frame_added", frame.line, "Main.elm", frame.name].map(escape).join("\t"));
      }
    },
  };
};
