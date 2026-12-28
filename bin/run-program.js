// Starts the Elm program that bin/build-program.sh built.
// An Elm program reaches the outside world only through its ports, and JavaScript has to be on the other side of them.
// A library that has ports puts ports.js in the folder, which exports a function that takes the running program.
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];

// bin/run-program.sh leaves the calls pipe open as file descriptor 9.
const calls = process.env.INTEROP_CALLS ? 9 : null;

function escape(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
}

// Debug.log prints with console.log. bin/stdout-per-line.js made each one in Main.elm print
// "\u0001S", its line and a tab in front of the text, and that print is sent as @stdout_written.
// The calls pipe is written straight away, as ports.js writes each call, so prints and calls stay in order.
const log = console.log;
console.log = (...values) => {
  const text = values.join(" ");
  const match = calls !== null && text.match(/^\u0001S(\d+)\t([\s\S]*)$/);
  if (match) {
    fs.writeSync(calls, `@stdout_written\t${match[1]}\t${escape(match[2] + "\n")}\n`);
  } else {
    log(text.replace(/^\u0001S\d+\t/, ""));
  }
};

// When a program loads, Elm warns that it was built without --optimize, and that isn't the program's own output.
const warn = console.warn;
console.warn = () => {};
const { Elm } = require(path.join(dir, "build", "main.js"));
console.warn = warn;

const app = Elm.Main.init();

const ports = path.join(dir, "ports.js");
if (fs.existsSync(ports)) {
  require(ports)(app);
}
