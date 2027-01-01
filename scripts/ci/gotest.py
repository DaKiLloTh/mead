#!/usr/bin/env python3
"""Runs `go test` with the given arguments and fails if a test in a guarded
package takes too long, so slow tests don't creep back (issue #549).

Prints what `go test` would without -v: a line for each package, and the
output of the tests that failed.
"""

import collections
import json
import subprocess
import sys

LIMIT_SECONDS = 5.0
GUARDED = {"mead/internal/mcpserver"}


def main():
    process = subprocess.Popen(
        ["go", "test", "-json", *sys.argv[1:]], stdout=subprocess.PIPE, text=True
    )
    held = collections.defaultdict(list)
    # Tests that passed and then had a data race reported against them.
    raced = []
    slow = []
    for line in process.stdout:
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            print(line, end="", flush=True)
            continue
        action = event.get("Action")
        package = event.get("Package", "")
        test = event.get("Test")
        if action == "build-output":
            print(event.get("Output", ""), end="", flush=True)
        elif action == "output" and test:
            held[package, test].append(event["Output"])
        elif action == "output":
            if event["Output"].startswith("FAIL"):
                print("".join(raced), end="")
                raced.clear()
            if event["Output"].strip() != "PASS":
                print(event["Output"], end="", flush=True)
        elif test and action in ("pass", "fail", "skip"):
            output = held.pop((package, test), [])
            if action == "fail":
                print("".join(output), end="", flush=True)
            elif any("WARNING: DATA RACE" in line for line in output):
                raced.append("".join(output))
            elapsed = event.get("Elapsed", 0)
            if package in GUARDED and elapsed > LIMIT_SECONDS:
                slow.append(f"{package} {test} took {elapsed:.1f}s")
    # A test that never finished (a panic or a timeout) has its output here.
    status = process.wait()
    if status != 0:
        for output in held.values():
            print("".join(output), end="")
    for entry in slow:
        print(f"::error::{entry}; the limit is {LIMIT_SECONDS:g}s a test")
    return status or (1 if slow else 0)


if __name__ == "__main__":
    sys.exit(main())
