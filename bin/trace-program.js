// Writes tracer calls into the build's copy of Main.elm, so that the program reports each line as it runs,
// and each name it binds, through bin/run-program.js.
// trace-program/ is an Elm program that parses the code with stil4m/elm-syntax and lists the insertions,
// and this script puts them into the text. No line moves, so every call and error keeps its line.
// Usage: node trace-program.js <path to Main.elm>
// It exits with 1 and leaves the file as it was if the code can't be traced.
const fs = require("fs");
const path = require("path");

const file = process.argv[2];
const source = fs.readFileSync(file, "utf8");

// worldsTraceLine and worldsTraceVars print through Debug.log with "\u0001L" or "\u0001V" in front,
// and bin/run-program.js turns those prints into events. Their names start with "worlds", so they aren't traced,
// and so are the names of their arguments, because Elm refuses a name that hides one of the student's.
const helpers = `


worldsTraceLine : Int -> ()
worldsTraceLine worldsLine =
    Debug.log ("\\u{0001}L" ++ String.fromInt worldsLine) ()


worldsTraceVars : Int -> List ( String, String ) -> ()
worldsTraceVars worldsLine worldsPairs =
    Debug.log ("\\u{0001}V" ++ String.fromInt worldsLine ++ String.concat (List.map (\\( worldsName, worldsValue ) -> "\\t" ++ worldsName ++ "\\t" ++ worldsValue) worldsPairs)) ()


worldsTraceVar : Int -> String -> a -> a
worldsTraceVar worldsLine worldsName worldsValue =
    let
        _ =
            worldsTraceVars worldsLine [ ( worldsName, Debug.toString worldsValue ) ]
    in
    worldsValue
`;

const { Elm } = require(path.join(__dirname, "trace-program-elm.js"));
const app = Elm.Main.init();
app.ports.output.subscribe(({ ok, text }) => {
  if (!ok) {
    console.error(text);
    process.exit(1);
  }
  fs.writeFileSync(file, apply(JSON.parse(text)).replace(/\s*$/, "") + helpers);
});
app.ports.input.send(source);

function apply(insertions) {
  const lineStarts = [0];
  for (let index = 0; index < source.length; index++) {
    if (source[index] === "\n") lineStarts.push(index + 1);
  }
  // elm-syntax counts rows and columns from 1.
  const offsetOf = (row, column) => lineStarts[row - 1] + column - 1;
  const ends = codeTokenEnds(source);

  const placed = [];
  insertions.forEach((insertion, order) => {
    let offset = offsetOf(insertion.row, insertion.column);
    if (insertion.after) {
      // Straight after the last token before the place, so a body on the next line keeps its column.
      const end = lastBefore(ends, offset);
      if (end !== null) {
        if (insertion.splitLet && rowOf(lineStarts, end) === insertion.row) return;
        offset = end;
      }
    }
    placed.push({ offset, order, text: insertion.text });
  });

  // From the end of the text backwards, so each offset is still right. Several at one place keep their order.
  placed.sort((a, b) => b.offset - a.offset || b.order - a.order);
  let result = source;
  for (const { offset, text } of placed) {
    result = result.slice(0, offset) + text + result.slice(offset);
  }
  return result;
}

function rowOf(lineStarts, offset) {
  let row = 0;
  while (row < lineStarts.length && lineStarts[row] <= offset) row++;
  return row;
}

function lastBefore(ends, offset) {
  let found = null;
  for (const end of ends) {
    if (end > offset) break;
    found = end;
  }
  return found;
}

// The offset after each token of code, in order. Comments and strings are skipped as space,
// except that a string is code, so its end counts.
function codeTokenEnds(text) {
  const pattern = /(--[^\n]*|\s+)|(\{-)|("""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'|[A-Za-z_][A-Za-z0-9_.]*|[0-9][0-9a-fA-Fx.e]*|[-+*/<>=|&^!?:.%#$@~\\]+|[^\s])/g;
  const ends = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match[2] !== undefined) {
      pattern.lastIndex = blockCommentEnd(text, match.index);
    } else if (match[3] !== undefined) {
      ends.push(match.index + match[0].length);
    }
  }
  return ends;
}

// A block comment can hold another one.
function blockCommentEnd(text, start) {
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
  return index;
}
