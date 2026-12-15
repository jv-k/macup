#!/usr/bin/env bash
#
# dev/dashboard-keys.sh — send dev/dashboard.tape's keys to the Dashboard.
#
# Typing filters the Dashboard's table, so every shortcut is Alt with its
# letter (#558, ADR 0091). vhs sends Alt as a plain letter, which the
# Dashboard reads as filter text. So the tape runs the Dashboard inside tmux,
# and this script sends each key with `tmux send-keys`, which writes Alt as
# the escape-prefixed key a terminal sends. The tape starts this script in the
# background, then opens the tmux session it drives.
#
# Requires: tmux.

set -u

SOCKET=macup-screenshots
SESSION=dashboard

t() { tmux -L "$SOCKET" "$@"; }
screen() { t capture-pane -p -t "$SESSION" 2>/dev/null; }
key() { t send-keys -t "$SESSION" "$1"; sleep "$2"; }

# Wait up to $1 seconds for the screen to match $2. Fails on timeout.
wait_for() {
  local tries=$(($1 * 4))
  while [ "$tries" -gt 0 ]; do
    screen | grep -q -- "$2" && return 0
    sleep 0.25
    tries=$((tries - 1))
  done
  return 1
}

until t has-session -t "$SESSION" 2>/dev/null; do sleep 0.2; done

# The loading card closes when every plugin has answered. A host whose
# system check is slow keeps it open, so after 30 seconds Escape closes it.
# The Homebrew tab's fake brew has answered long before then.
wait_for 60 "Checking for updates" || exit 1
for _ in $(seq 1 120); do
  screen | grep -q "Checking for updates" || break
  sleep 0.25
done
if screen | grep -q "Checking for updates"; then key Escape 1; fi
sleep 1

key Tab 1.5        # Over to the Homebrew tab.

# The fake brew lists git at 2.49.0. Any other version means the real brew
# answered, so stop here: the tape then times out, and the run commits no
# images rather than ones that show the host's packages.
wait_for 10 "2.49.0" || exit 1

key Down 0.4       # Mark git and jq: Space marks the row and moves down.
key Space 0.4
key Space 0.8
key M-u 0          # Update the marked rows.
wait_for 10 "y Update" || exit 1
key y 0            # Confirm the update.

# The tape takes its still once the Update window says it finished. Then
# Escape closes the window, where q would only close it too, and alt+q
# quits, so the session's report prints to scrollback.
wait_for 60 "Update finished" || exit 1
sleep 3
key Escape 1
key M-q 0
