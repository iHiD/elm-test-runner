#!/bin/sh

# Synopsis:
# Build the program in a folder once, so bin/run-program.sh can run it any number of times.

# Arguments:
# $1: path to the folder that holds the program, with Main.elm as its entry module

# Output:
# The compiler's errors on the error output, and its exit code.
# The built program is left in the folder, as build/main.js.

# Example:
# ./bin/build-program.sh path/to/program/folder/

if [ -z "$1" ]; then
  echo "usage: ./bin/build-program.sh path/to/program/folder/" >&2
  exit 1
fi

if [ -n "${INTEROP_CALLS:-}" ]; then
    printf '@launched\ttests.results_per_test\ttests.task_ids\tprograms.stdout\tprograms.executed_lines\n' > "${INTEROP_CALLS}"
fi

root_dir=$(dirname "$(dirname "$(realpath "$0")")")
program_dir=$(realpath "${1%/}") || exit 1
build_dir="${program_dir}/build"

# The folder holds Elm modules with no Elm project around them,
# so the project is made here, with a copy of them as its code.
mkdir -p "${build_dir}/src" || exit 1
cd "${build_dir}" || exit 1
if [ -f main.js ]; then
  rm main.js
fi
cp "${program_dir}"/*.elm src/ || exit 1

# The container has no network access, so the packages come from the cache, as they do in bin/run.sh.
# The cache holds the packages that elm-test-rs chose for a test run, so the project uses that list.
tar xf "${root_dir}/cache.tar" || exit 1
jq '."source-directories" = ["src"]' elm-stuff/tests-0.19.1/elm.json > elm.json || exit 1
export ELM_HOME="${build_dir}/.elm"

# With no network, the compiler waits 5 seconds for the package website before it uses the cache.
# Nothing listens on this port, so the connection fails at once, and no proxy has to be started.
export https_proxy=127.0.0.1:9

build() {
  output=$(elm make src/Main.elm --output=main.js 2>&1 > /dev/null)
  exit_code=$?
}

build
if [ ${exit_code} -ne 0 ]; then
  printf '%s\n' "${output}" >&2
  exit ${exit_code}
fi

# Elm gives a function no way to learn the line it was named on.
# A library that needs the line can put preprocess.js in the folder.
# It gets the path of the copy of the code and changes the copy, and the
# program is built again. The first build was of the code as it was written,
# so its errors are the ones that were printed.
if [ -f "${program_dir}/preprocess.js" ]; then
  node "${program_dir}/preprocess.js" "${build_dir}/src" >&2 || exit 1
fi

# bin/trace-program.js writes tracer calls into Main.elm without moving any line, so that the program
# reports each line it runs and each name it binds. If the traced copy doesn't build,
# the program is built without them, and bin/run-program.sh leaves programs.executed_lines out of its features.
cp src/Main.elm Main.elm.before-trace
if [ -f traced ]; then
  rm traced
fi
if node "${root_dir}/bin/trace-program.js" src/Main.elm 2> /dev/null; then
  build
  if [ ${exit_code} -eq 0 ]; then
    touch traced
  fi
fi
if [ ! -f traced ]; then
  cp Main.elm.before-trace src/Main.elm
  build
  if [ ${exit_code} -ne 0 ]; then
    printf '%s\n' "${output}" >&2
  fi
fi
rm Main.elm.before-trace

exit ${exit_code}
