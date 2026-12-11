# vhs tape — takes the docs site's Dashboard stills: the Homebrew tab, the
# Actions menu, the Help window, the BUNDLES tab with its bundle card, a colour
# theme change and a finished update in the run window. They land in
# apps/docs/public/dashboard/.
# Run with: pnpm screenshots:docs
#
# It runs as dev/dashboard.tape runs: the Dashboard under Bun, inside tmux, in
# the sandbox with the fake brew, and dev/dashboard-stills-keys.sh sends the
# keys. That script holds each screen for a few seconds. This tape waits for
# the screen's own words, then takes the still.
#
# The stills stay off the ALL tab, which lists the host's own Xcode and system
# updates. The tab bar and the BUNDLES tab's counts still read the host's
# other plugins, so render the stills on one machine and commit them. The
# screenshots workflow does not render them.

Output img/tmp/dashboard-stills.gif

Set Shell "zsh"
Set FontFamily "JetBrains Mono"
Set FontSize 13
Set Width 1200
Set Height 720
Set Framerate 12
# Monokai Pro palette with a Carbon (#191816) background for the terminal itself.
Set Theme { "background": "#191816", "foreground": "#FCFCFA", "cursor": "#FCFCFA", "black": "#2D2A2E", "red": "#FF6188", "green": "#A9DC76", "yellow": "#FFD866", "blue": "#FC9867", "magenta": "#AB9DF2", "cyan": "#78DCE8", "white": "#FCFCFA", "brightBlack": "#727072", "brightRed": "#FF6188", "brightGreen": "#A9DC76", "brightYellow": "#FFD866", "brightBlue": "#FC9867", "brightMagenta": "#AB9DF2", "brightCyan": "#78DCE8", "brightWhite": "#FCFCFA", "selection": "#5B595C" }
Set Padding 24
Set Margin 20
Set MarginFill ""
Set BorderRadius 10
Set WindowBar Colorful
Set WindowBarSize 40

Hide
Type "(./apps/cli/dev/dashboard-stills-keys.sh &)"
Enter
Type "tmux -L macup-screenshots -f /dev/null new-session -s dashboard \; set -g status off \; set -sg escape-time 200"
Enter
Sleep 1500ms
Type "./apps/cli/dev/sandbox.sh -q --fake-brew"
Enter
Sleep 2s
# The subshell's rc files can put the real Homebrew first on PATH, so put the
# sandbox's bin, with its fake brew, back in front.
Type `export PATH="$(dirname "$(command -v macup)"):$PATH"`
Enter
Sleep 300ms
Type "clear"
Enter
Sleep 500ms
Show

Type "macup"
Enter

# The Homebrew tab's card has no title (layout H), so wait for its breadcrumb.
Wait+Screen@120s /PLUGINS\W+BREW/
Sleep 1s
Screenshot apps/docs/public/dashboard/overview.png

Wait+Screen@30s /Actions for/
Sleep 1s
Screenshot apps/docs/public/dashboard/actions.png

Wait+Screen@30s /About macup/
Sleep 1s
Screenshot apps/docs/public/dashboard/help.png

Wait+Screen@30s /cli-essentials/
Sleep 1s
Screenshot apps/docs/public/dashboard/bundles.png

Wait+Screen@30s /Saved as your theme/
Sleep 300ms
Screenshot apps/docs/public/dashboard/theme.png

# The run window's title once the update ends (layout H).
Wait+Screen@120s /Update finished/
Sleep 1s
Screenshot apps/docs/public/dashboard/update.png

# The driver closes the window and quits about 4s after the update finishes.
Sleep 6s

Hide
Type "tmux -L macup-screenshots kill-server"
Enter
Sleep 500ms
