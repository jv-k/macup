#!/usr/bin/env bash
#
# dev/dashboard-stills-keys.sh — send dev/dashboard-stills.tape's keys to the
# Dashboard.
#
# The docs site's Dashboard stills each show one screen. This script moves the
# Dashboard to a screen and holds it there, and the tape waits for the screen's
# own words, then takes the still. The keys go through `tmux send-keys`, for
# the reason dev/dashboard-keys.sh gives: vhs sends Alt as a plain letter.
#
# Requires: tmux.

set -u

SOCKET=macup-screenshots
SESSION=dashboard
# How long each screen holds, so the tape has time to see it and take it.
HOLD=4

t() { tmux -L "$SOCKET" "$@"; }
screen() { t capture-pane -p -t "$SESSION" 2>/dev/null; }
key() { t send-keys -t "$SESSION" "$1"; sleep 0.5; }

# Wait up to $1 seconds for the screen to match $2, then hold. Fails on timeout.
hold_on() {
  local tries=$(($1 * 4))
  while [ "$tries" -gt 0 ]; do
    if screen | grep -q -- "$2"; then
      sleep "$HOLD"
      return 0
    fi
    sleep 0.25
    tries=$((tries - 1))
  done
  return 1
}

until t has-session -t "$SESSION" 2>/dev/null; do sleep 0.2; done

# The loading card closes when every plugin has answered. A host whose system
# check is slow keeps it open, so after 30 seconds Escape closes it.
hold_on 60 "Checking for updates" || exit 1
for _ in $(seq 1 120); do
  screen | grep -q "Checking for updates" || break
  sleep 0.25
done
if screen | grep -q "Checking for updates"; then key Escape; fi
sleep 1

# overview.png: the Homebrew tab. The fake brew lists git at 2.49.0. Any other
# version means the real brew answered, so stop here and let the tape time out.
key Tab
hold_on 10 "2.49.0" || exit 1

# actions.png: git and jq marked, and the Actions menu open over them.
key Down
key Space
key Space
key Enter
hold_on 10 "Actions for" || exit 1

# help.png: the Help window. Escape closes the menu and keeps the marks.
key Escape
key 'M-?'
hold_on 10 "About macup" || exit 1

# bundles.png: the BUNDLES tab, which alt+b opens, with the bundle card
# beside the list (layout H).
key Escape
key M-b
hold_on 10 "cli-essentials" || exit 1

# theme.png: the next colour theme, while its name shows.
key M-c
hold_on 10 "Saved as your theme" || exit 1

# update.png: back on the Homebrew tab in the first theme, the marked rows
# updated in the run window. The tabs wrap from BUNDLES to ALL, then BREW.
key M-C
sleep 3
key Tab
key Tab
key M-u
# The update asks first: y confirms it.
hold_on 10 "y Update" || exit 1
key y
hold_on 60 "Update finished" || exit 1

key Escape
key M-q
