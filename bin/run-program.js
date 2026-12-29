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
const lineLimit = 10000;

function escape(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
}

// bin/trace-program.js made the program print "\u0001L12" through Debug.log as line 12 starts,
// and "\u0001V12", then a tab, a name, a tab and Elm's text of its value, for each name line 12 binds.
// bin/stdout-per-line.js made each Debug.log in Main.elm print "\u0001S", its line and a tab in front of the text.
// They become @line_started, @variable_changed and @stdout_written. The events wait in memory until the next
// world call, so they still come before it, and the rest go out when the program ends.
// Values built as the program loads describe the program's plan, before it starts, and their lines are left out.
// Their prints are kept.
const tracer = {
  started: false,
  lines: 0,
  current: null,
  stopped: false,
  waiting: [],

  read(text) {
    const kind = text[0] === "\u0001" ? text[1] : null;
    if (kind === "S") {
      const tab = text.indexOf("\t");
      this.send(`@stdout_written\t${text.slice(2, tab)}\t${escape(text.slice(tab + 1) + "\n")}`);
      return true;
    }
    if (kind !== "L" && kind !== "V") return false;
    if (!this.started || this.stopped) return true;
    // Debug.log puts ": ()" after the text.
    const fields = text.slice(2, -4).split("\t");
    if (kind === "L") {
      this.lines += 1;
      if (this.lines > lineLimit) {
        this.stopped = true;
        this.send(`@lines_stopped\t${fields[0]}`);
        return true;
      }
      this.current = Number(fields[0]);
      this.send(`@line_started\t${fields[0]}`);
    } else {
      for (let index = 1; index + 1 < fields.length; index += 2) {
        const value = fields[index + 1];
        // A function, or an action that is waiting for a reply, has no text that would help.
        if (value.includes("<function>") || value.includes("<internals>")) continue;
        this.send(`@variable_changed\t${fields[0]}\t${escape(fields[index])}\t${escape(value)}`);
      }
    }
    return true;
  },

  send(event) {
    if (calls !== null) this.waiting.push(event);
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

const errors = runtimeErrors(build, (line) => tracer.send(line));

// An error stops the whole program, whether it comes from a value built as the program loads,
// or from a function that runs after a reply, which Elm calls outside this script's own code.
process.on("uncaughtException", (error) => {
  errors.send(error, tracer.started ? tracer.current ?? undefined : undefined);
  tracer.flush();
  console.error(error);
  process.exit(1);
});

// When a program loads, Elm warns that it was built without --optimize, and that isn't the program's own output.
const warn = console.warn;
console.warn = () => {};
const { Elm } = require(path.join(build, "main.js"));
console.warn = warn;

const app = Elm.Main.init();

// Elm calls a port's subscribers in order, so this one sends the waiting events before ports.js sends the call.
if (app.ports && app.ports.interopCall) {
  app.ports.interopCall.subscribe(() => tracer.flush());
}

// The prints from values built as the program loads go out before ports.js sends program_started.
tracer.flush();
const ports = path.join(dir, "ports.js");
tracer.started = true;
if (fs.existsSync(ports)) {
  require(ports)(app);
}
