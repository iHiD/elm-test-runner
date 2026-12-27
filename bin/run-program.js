// Starts the Elm program that bin/build-program.sh built.
// An Elm program reaches the outside world only through its ports, and JavaScript has to be on the other side of them.
// A library that has ports puts ports.js in the folder, which exports a function that takes the running program.
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];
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
