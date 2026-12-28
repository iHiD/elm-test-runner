# Exercism Elm Test Runner

The Docker image for running Elm solutions submitted to Exercism.
To run a solution's tests using a Docker container

```sh
# Mac / Linux
bin/run-in-docker.sh <exercise-slug> <exercise-directory> <output-directory>

# Windows
bin/run-in-docker.ps1 <exercise-slug> <exercise-directory> <output-directory>
```

## Running a program

A caller that runs one program several times builds it once, so building and running are two scripts.

`bin/build-program.sh <program-dir>` builds the Elm modules in that folder, with `Main.elm` as the entry module.
The folder holds `.elm` files with no Elm project around them.
The script makes a project in the folder's `build` folder, with a copy of those files as its code and the packages from the cache, and builds it with `elm make` to `build/main.js`.
The compiler's errors go to the error output, and a program that doesn't compile gives an exit code other than 0.

Elm gives a function no way to learn the line it was named on.
A library that needs the line can put `preprocess.js` in the folder.
After the code builds as it was written, the script runs `node preprocess.js <path to the copy of the code>`, and builds the program again from what that left there.

`bin/run-program.sh <program-dir>` runs the built program once with Node, from that folder.
`Main.elm`'s `main` is a `Platform.worker` program.
An Elm program reaches the outside world only through its ports, so a library that has ports puts `ports.js` in the folder.
It exports a function, and `bin/run-program.js` calls it with the running program.
The caller sets `INTEROP_CALLS` and `INTEROP_REPLIES` to the paths of two named pipes before it starts the script.
The program inherits them, and its library uses them to send each call to the caller and read the reply.
The program's output, error output and exit code are its own.

`bin/build-program.sh` and `bin/run-program.sh` each start by sending one line on the calls pipe, which names the runner's features: `@launched`, then `tests.results_per_test`, `tests.task_ids`, `programs.stdout` and `programs.stdout_per_line`, separated by tabs.

The build also rewrites each `Debug.log` in its copy of `Main.elm`, after `preprocess.js`, so that it prints its line in front of its text.
`bin/run-program.js` sends that print as `@stdout_written` on the calls pipe, in place of the output.
If the rewritten copy doesn't build, the program is built without it, and its prints reach the output with no line.

`bin/run-tests-in-docker.sh` also runs `bin/run-program-tests.sh`, which builds and runs the programs in `program-tests/` with a stand-in for the caller.
