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

# Boot the fake-brew sandbox off-camera — the viewer only sees the dashboard.
Hide
Type "./apps/cli/dev/sandbox.sh -q --fake-brew"
Enter
Sleep 2s
Type "clear"
Enter
Sleep 500ms
Show

# Open the dashboard: the ALL tab, every backend checking in parallel.
Type "macup"
Sleep 500ms
Enter
Sleep 3s

# Over to the Homebrew tab once its check has answered.
Tab
Sleep 1500ms

# Mark the two outdated formulas, git and jq.
Down
Sleep 400ms
Space
Sleep 400ms
Down
Sleep 400ms
Space
Sleep 800ms

# Update the marked rows with Alt-u, since typing filters the table (#558);
# the drawer streams the fake brew's output.
Alt+u
Sleep 5s

Screenshot img/dashboard-final.png
Sleep 1s

# Quit with Alt-q: the session's report prints to scrollback.
Alt+q
Sleep 2s
