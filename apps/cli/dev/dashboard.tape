# vhs tape — records the dashboard bare `macup` opens: the Homebrew tab, two
# outdated formulas marked, and the update running in the activity drawer.
# Run with: vhs dev/dashboard.tape   (or: pnpm screenshots:dashboard)
#
# Uses dev/sandbox.sh --fake-brew, which seeds tracked formulas and shadows
# `brew` with a deterministic stand-in — so "update" is a real dashboard flow
# but simulated package operations: nothing on the host machine changes and
# every render (local or CI) shows the same versions. The recording stays on
# the Homebrew tab, because the ALL tab would show the host's own Xcode and
# system updates. The finished frame is also saved as a still
# (img/dashboard-final.png) via Screenshot. The dashboard runs under Bun
# (ADR 0065), so the sandbox shim needs `bun` on PATH.
#
# vhs sends Alt as a plain letter, and typing filters the table (#558), so the
# dashboard runs inside tmux and dev/dashboard-keys.sh sends its keys with
# `tmux send-keys`. This tape types `macup` and records. It needs tmux.

Output img/dashboard.gif

Set Shell "zsh"
Set FontFamily "JetBrains Mono"
Set FontSize 13
Set Width 1000
Set Height 640
Set Framerate 24
# Monokai Pro palette with a Carbon (#191816) background for the terminal itself.
Set Theme { "background": "#191816", "foreground": "#FCFCFA", "cursor": "#FCFCFA", "black": "#2D2A2E", "red": "#FF6188", "green": "#A9DC76", "yellow": "#FFD866", "blue": "#FC9867", "magenta": "#AB9DF2", "cyan": "#78DCE8", "white": "#FCFCFA", "brightBlack": "#727072", "brightRed": "#FF6188", "brightGreen": "#A9DC76", "brightYellow": "#FFD866", "brightBlue": "#FC9867", "brightMagenta": "#AB9DF2", "brightCyan": "#78DCE8", "brightWhite": "#FCFCFA", "selection": "#5B595C" }
Set Padding 24
Set Margin 20
Set MarginFill ""
Set BorderRadius 10
Set WindowBar Colorful
Set WindowBarSize 40
Set TypingSpeed 45ms
Set PlaybackSpeed 1.0

# Start the key driver, then tmux and the fake-brew sandbox, off-camera: the
# viewer only sees the dashboard.
Hide
Type "(./apps/cli/dev/dashboard-keys.sh &)"
Enter
Type "tmux -L macup-screenshots -f /dev/null new-session -s dashboard \; set -g status off \; set -sg escape-time 200"
Enter
Sleep 1500ms
Type "./apps/cli/dev/sandbox.sh -q --fake-brew"
Enter
Sleep 2s
# The subshell's rc files can put the real Homebrew first on PATH, as the CI
# runner's do, so put the sandbox's bin, with its fake brew, back in front.
Type `export PATH="$(dirname "$(command -v macup)"):$PATH"`
Enter
Sleep 300ms
Type "clear"
Enter
Sleep 500ms
Show

# Open the dashboard: the ALL tab, every plugin checking in parallel. Then
# dev/dashboard-keys.sh moves to the Homebrew tab, marks the two outdated
# formulas, git and jq, and updates them with alt+u.
Type "macup"
Sleep 500ms
Enter
Wait+Screen@180s /Update finished/
Sleep 1s

Screenshot img/dashboard-final.png

# The driver closes the window and quits with alt+q, about 4s after the
# update finishes. A fixed pause, not a wait on the report's text: a CI
# runner's screen after the quit need not show the report.
Sleep 6s

# Close tmux off-camera.
Hide
Type "tmux -L macup-screenshots kill-server"
Enter
Sleep 500ms
