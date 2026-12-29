#!/bin/sh

# Synopsis:
# Test bin/build-program.sh and bin/run-program.sh by building the programs in
# program-tests/ and running them with a stand-in for the caller on the other
# end of the two named pipes.

# Output:
# Outputs what differs from the expected calls, output and exit codes.

# Example:
# ./bin/run-program-tests.sh

exit_code=0
work_dir=$(mktemp -d)

# Copies a program's folder to a place the build can write to, and builds it.
# A folder with only Main.elm uses the maze's library.
# The build's events go to a file, as they would go to the calls pipe.
# $1: program
build_program() {
  cp -r "program-tests/$1" "${work_dir}/$1"
  if [ ! -f "${work_dir}/$1/Maze.elm" ]; then
    cp program-tests/maze/Interop.elm program-tests/maze/Maze.elm program-tests/maze/ports.js program-tests/maze/preprocess.js "${work_dir}/$1/"
  fi
  : > "${work_dir}/build-events"
  INTEROP_CALLS="${work_dir}/build-events" bin/build-program.sh "${work_dir}/$1" > "${work_dir}/build-output" 2>&1
  build_exit_code=$?
}

# Checks that a file has a line that starts with the given text, which printf reads, so \t is a tab.
# $1: what is checked
# $2: file
# $3: start of the line
check_line() {
  if ! awk -v start="$(printf "$3")" 'index($0, start) == 1 { found = 1 } END { exit !found }' "$2"; then
    echo "$1: no line starts with '$3'"
    cat "$2"
    exit_code=1
  fi
}

# Runs the built program, records each call as name:line, and answers each one.
# received holds the calls and events, apart from the events from lines and variables, and received-all holds them all.
# The program can move twice, and the test chooses the reply to turn_left.
# $1: program
# $2: reply to turn_left
run_program() {
  pipes=$(mktemp -d)
  mkfifo "${pipes}/calls" "${pipes}/replies"
  : > "${work_dir}/received"
  : > "${work_dir}/received-all"

  INTEROP_CALLS="${pipes}/calls" INTEROP_REPLIES="${pipes}/replies" \
    bin/run-program.sh "${work_dir}/$1" > "${work_dir}/output" 2>&1 &
  program=$!

  # A program that never opens the pipes would leave these opens waiting, so they run in the background.
  (
    exec 3< "${pipes}/calls" 4> "${pipes}/replies"
    moves=0
    while IFS="$(printf '\t')" read -r name line <&3; do
      printf "%s:%s\n" "${name}" "${line}" >> "${work_dir}/received-all"
      case "${name}" in
        @line_started | @variable_changed | @lines_stopped) ;;
        *) printf "%s:%s\n" "${name}" "${line}" >> "${work_dir}/received" ;;
      esac
      case "${name}" in @*) continue ;; esac
      case "${name}" in
        can_move)
          if [ "${moves}" -lt 2 ]; then printf 'ok\ttrue\n' >&4; else printf 'ok\tfalse\n' >&4; fi
          ;;
        move)
          moves=$((moves + 1))
          printf 'ok\n' >&4
          ;;
        turn_left) printf '%b\n' "$2" >&4 ;;
        *) printf 'ok\n' >&4 ;;
      esac
    done
  ) &
  caller=$!

  wait "${program}"
  program_exit_code=$?
  # The caller stops at the end of the pipe, once it has read the events the program sent as it ended.
  # A program that never opened the pipes leaves it waiting, so it is stopped after 2 seconds.
  tries=0
  while kill -0 "${caller}" 2> /dev/null && [ ${tries} -lt 20 ]; do
    sleep 0.1
    tries=$((tries + 1))
  done
  kill "${caller}" 2> /dev/null
  wait "${caller}" 2> /dev/null
  received=$(tr '\n' ' ' < "${work_dir}/received")
  output=$(cat "${work_dir}/output")
}

check() {
  if [ "$2" != "$3" ]; then
    echo "$1: expected '$3', got '$2'"
    exit_code=1
  fi
}

calls_to_the_turn="$(printf '@launched:tests.results_per_test\ttests.task_ids\tprograms.stdout\tprograms.stdout_per_line\tprograms.executed_lines\tprograms.structured_errors') program_started:0 can_move:13 move:17 can_move:13 move:17 can_move:13 turn_left:20 "

echo "maze: one build, then three runs of it"
build_program maze
check "maze: build exit code" "${build_exit_code}" 0
check "maze: build output" "$(cat "${work_dir}/build-output")" ""
# The runs below would fail if they needed the code, because only the built program and ports.js are left.
rm "${work_dir}"/maze/*.elm "${work_dir}"/maze/build/src/*.elm "${work_dir}/maze/preprocess.js"

run_program maze 'ok'
check "maze, ok: calls" "${received}" "${calls_to_the_turn}turn_right:26 "
check "maze, ok: output" "${output}" ""
check "maze, ok: exit code" "${program_exit_code}" 0

run_program maze 'done'
check "maze, done: calls" "${received}" "${calls_to_the_turn}"
check "maze, done: output" "${output}" ""
check "maze, done: exit code" "${program_exit_code}" 0

run_program maze 'error\tYou walked into a wall'
check "maze, error: calls" "${received}" "${calls_to_the_turn}"
check "maze, error: output" "${output}" ""
check "maze, error: exit code" "${program_exit_code}" 1

echo "does-not-compile: the build fails and names the line"
build_program does-not-compile
check "does-not-compile: build exit code" "${build_exit_code}" 1
if ! grep -q '^15|' "${work_dir}/build-output"; then
  echo "does-not-compile: the build's output doesn't name line 15"
  cat "${work_dir}/build-output"
  exit_code=1
fi
check_line "does-not-compile: error event" "${work_dir}/build-events" '@error_raised\tcompile\t15\tTYPE MISMATCH\tSomething is off with the body of the `count` definition:'
if ! grep -q "$(printf '\tfile\tMain.elm\tstart_column\t5\tend_line\t15\tend_column\t12\t')" "${work_dir}/build-events"; then
  echo "does-not-compile: the error event doesn't give the columns"
  cat "${work_dir}/build-events"
  exit_code=1
fi

echo "does-not-compile: a run of a program that was never built"
run_program does-not-compile 'ok'
check "does-not-compile: run exit code" "${program_exit_code}" 1
check "does-not-compile: calls" "${received}" ""

echo "lines: each line, parameter and let value is sent as it runs"
build_program lines
check "lines: build exit code" "${build_exit_code}" 0
check "lines: build output" "$(cat "${work_dir}/build-output")" ""
run_program lines 'ok'
check "lines: events" "$(tr '\t\n' '  ' < "${work_dir}/received-all")" "@launched:tests.results_per_test tests.task_ids programs.stdout programs.stdout_per_line programs.executed_lines programs.structured_errors program_started:0 can_move:22 @variable_changed:24 free True @line_started:26 @variable_changed:12 count 2 @line_started:13 @line_started:14 @variable_changed:26 total 2 @line_started:28 @line_started:29 move:29 turn_left:29 "

echo "crashes: an error after a reply names its line and the functions it passed through"
build_program crashes
check "crashes: build exit code" "${build_exit_code}" 0
run_program crashes 'ok'
check "crashes: exit code" "${program_exit_code}" 1
check_line "crashes: error event" "${work_dir}/received" '@error_raised:runtime\t14\tDebug.todo\tno way out\tfile\tMain.elm\traw\t'
check "crashes: frames" "$(grep '^@error_frame_added' "${work_dir}/received" | tr '\n' ' ')" "$(printf '@error_frame_added:12\tMain.elm\tsteps @error_frame_added:21\tMain.elm\tsolution ')"

echo "prints: each Debug.log is sent with its line, in order with the calls"
build_program prints
check "prints: build exit code" "${build_exit_code}" 0
check "prints: build output" "$(cat "${work_dir}/build-output")" ""
run_program prints 'ok'
check "prints: order" "$(grep -v '^@launched' "${work_dir}/received" | cut -f 1 | tr '\n' ' ')" "@stdout_written:14 program_started:0 can_move:14 @stdout_written:17 move:18 "
check_line "prints: a print as the program loads" "${work_dir}/received" '@stdout_written:14\tbuilding: Call ["can_move","14"] <function>'
check_line "prints: a print after a reply" "${work_dir}/received" '@stdout_written:17\tfree: True'
check "prints: output" "${output}" ""

if [ ${exit_code} -eq 0 ]; then
  echo "run-program tests passed"
fi

exit ${exit_code}
