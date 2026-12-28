// Starts the Elm program that bin/build-program.sh built.
// An Elm program reaches the outside world only through its ports, and JavaScript has to be on the other side of them.
// A library that has ports puts ports.js in the folder, which exports a function that takes the running program.
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];

// bin/run-program.sh leaves the calls pipe open as file descriptor 9.
const calls = process.env.INTEROP_CALLS ? 9 : null;
const lineLimit = 10000;

function escape(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
}

// bin/trace-program.js made the program print "\u0001L12" through Debug.log as line 12 starts,
// and "\u0001V12", then a tab, a name, a tab and Elm's text of its value, for each name line 12 binds.
// They become @line_started and @variable_changed. The events wait in memory until the next world call,
// so they still come before it, and the rest go out when the program ends.
// Values built as the program loads describe the program's plan, before it starts, and their lines are left out.
const tracer = {
  started: false,
  lines: 0,
  stopped: false,
  waiting: [],

  read(text) {
    if (!text.startsWith("\u0001L") && !text.startsWith("\u0001V")) return false;
    if (!this.started || this.stopped || calls === null) return true;
    // Debug.log puts ": ()" after the text.
    const fields = text.slice(2, -4).split("\t");
    if (text[1] === "L") {
      this.lines += 1;
      if (this.lines > lineLimit) {
        this.stopped = true;
        this.waiting.push(`@lines_stopped\t${fields[0]}`);
        this.flush();
        return true;
      }
      this.waiting.push(`@line_started\t${fields[0]}`);
    } else {
      for (let index = 1; index + 1 < fields.length; index += 2) {
        const value = fields[index + 1];
        // A function, or an action that is waiting for a reply, has no text that would help.
        if (value.includes("<function>") || value.includes("<internals>")) continue;
        this.waiting.push(`@variable_changed\t${fields[0]}\t${escape(fields[index])}\t${escape(value)}`);
      }
    }
    return true;
  },

  flush() {
    if (this.waiting.length === 0) return;
    fs.writeSync(calls, this.waiting.join("\n") + "\n");
    this.waiting = [];
  },
};

const log = console.log;
console.log = (...values) => {
  const text = values.join(" ");
  if (!tracer.read(text)) log(text);
};
process.on("exit", () => tracer.flush());

// When a program loads, Elm warns that it was built without --optimize, and that isn't the program's own output.
const warn = console.warn;
console.warn = () => {};
const { Elm } = require(path.join(dir, "build", "main.js"));
console.warn = warn;

const app = Elm.Main.init();

// Elm calls a port's subscribers in order, so this one sends the waiting events before ports.js sends the call.
if (app.ports && app.ports.interopCall) {
  app.ports.interopCall.subscribe(() => tracer.flush());
}

const ports = path.join(dir, "ports.js");
tracer.started = true;
if (fs.existsSync(ports)) {
  require(ports)(app);
}
