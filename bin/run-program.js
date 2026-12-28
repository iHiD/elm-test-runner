// Starts the Elm program that bin/build-program.sh built.
// An Elm program reaches the outside world only through its ports, and JavaScript has to be on the other side of them.
// A library that has ports puts ports.js in the folder, which exports a function that takes the running program.
const fs = require("fs");
const path = require("path");
const runtimeErrors = require("./runtime-errors.js");

const dir = process.argv[2];
const build = path.join(dir, "build");

// bin/run-program.sh leaves the calls pipe open as file descriptor 9.
const calls = process.env.INTEROP_CALLS ? 9 : null;
const errors = runtimeErrors(build, (line) => {
  if (calls !== null) fs.writeSync(calls, line + "\n");
});

// An error stops the whole program, whether it comes from a value built as the program loads,
// or from a function that runs after a reply, which Elm calls outside this script's own code.
process.on("uncaughtException", (error) => {
  errors.send(error);
  console.error(error);
  process.exit(1);
});

// When a program loads, Elm warns that it was built without --optimize, and that isn't the program's own output.
const warn = console.warn;
console.warn = () => {};
const { Elm } = require(path.join(build, "main.js"));
console.warn = warn;

const app = Elm.Main.init();

const ports = path.join(dir, "ports.js");
if (fs.existsSync(ports)) {
  require(ports)(app);
}
