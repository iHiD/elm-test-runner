// The JavaScript side of Interop.elm's two ports.
// The test runner starts the Elm program and passes it to this function.
const fs = require("fs");

module.exports = function (app) {
  const calls = fs.openSync(process.env.INTEROP_CALLS, "w");
  const replies = fs.openSync(process.env.INTEROP_REPLIES, "r");
  const byte = Buffer.alloc(1);

  // Stopping here, in JavaScript, means no Elm code can carry on after an error.
  function request(call) {
    fs.writeSync(calls, call + "\n");
    const bytes = [];
    while (fs.readSync(replies, byte, 0, 1, null) === 1 && byte[0] !== 10) {
      bytes.push(byte[0]);
    }
    const [status, ...value] = Buffer.from(bytes).toString("utf8").split("\t");
    if (status === "done") process.exit(0);
    if (status !== "ok") process.exit(1);
    return value.join("\t");
  }

  app.ports.interopCall.subscribe((call) => {
    app.ports.interopReply.send(request(call.join("\t")));
  });
  app.ports.interopReply.send(request("program_started\t0"));
};
