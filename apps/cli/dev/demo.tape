# vhs tape — records a realistic macup run against a throwaway config.
# Run with: vhs dev/demo.tape   (or: pnpm screenshots:demo)
#
# Uses dev/sandbox.sh, which seeds a temp MACUP_CONFIG and puts a `macup`
# shim on PATH pointing at dist/cli.mjs. The sandbox boot is kept off-screen
# (Hide/Show) so the viewer only sees macup's output. The finished config
# frame is also saved as a still (img/demo-final.png) via Screenshot.

Output img/demo.gif

Set Shell "zsh"
Set FontFamily "JetBrains Mono"
Set FontSize 13
Set Width 980
Set Height 620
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

# Boot the sandbox off-camera — we only want the macup output on screen.
Hide
Type "./apps/cli/dev/sandbox.sh -q"
Enter
Sleep 2s
# Turn off each plugin whose command this machine lacks, so the demo shows
# results and not a startup warning per missing plugin. The ids come from the
# CLI's own warnings, so the list follows the host (a CI runner has no go).
Type `ids=$(macup config 2>&1 >/dev/null | sed -n 's/.*Plugin "\([a-z]*\)" unavailable.*/\1/p'); [ -n "$ids" ] && echo $ids | xargs macup plugins disable >/dev/null 2>&1`
Enter
Sleep 3s
Type "clear"
Enter
Sleep 500ms
Show

# No `macup --help` here: on a TTY this short, help opens the in-process
# pager (src/ui/pager.ts) and eats the next keystrokes. The help screen has
# its own panel (help.tape → img/screenshot.png).
Type "macup plugins"
Sleep 200ms
Enter
Sleep 1500ms

Type "macup brew track git curl jq"
Sleep 200ms
Enter
Sleep 1200ms

Type "macup npm pin typescript 5.3.3"
Sleep 200ms
Enter
Sleep 1200ms

Type "macup config"
Sleep 200ms
Enter
# Hold the finished config frame so it reads comfortably, then save it as a
# standalone still. The trailing Sleep keeps the clean frame on screen while
# the Screenshot flushes.
Sleep 2500ms
Screenshot img/demo-final.png
Sleep 1s
