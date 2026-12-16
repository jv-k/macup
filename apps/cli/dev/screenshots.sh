#!/usr/bin/env bash
#
# dev/screenshots.sh — regenerate the README/docs CLI visuals via vhs:
# img/screenshot.png, img/demo.gif (+ demo-final.png), img/dashboard.gif
# (+ dashboard-final.png).
#
# Usage, from the monorepo root:
#   pnpm screenshots           # all three
#   pnpm screenshots:help      # just the --help PNG
#   pnpm screenshots:demo      # just the direct-CLI demo GIF
#   pnpm screenshots:dashboard # just the dashboard GIF
#   pnpm screenshots:docs      # the docs site's Dashboard stills, in
#                              # apps/docs/public/dashboard/ (not part of all)
#
# Or invoke it directly: ./apps/cli/dev/screenshots.sh [help|demo|dashboard|docs]
# (./dev/screenshots.sh from apps/cli, which is how apps/cli/package.json
# spells the same scripts).
#
# Requires: vhs (https://github.com/charmbracelet/vhs).  Install: brew install vhs
# The dashboard recording also needs bun, the runtime OpenTUI runs under, and
# tmux, which carries its Alt keys (dev/dashboard-keys.sh).
# Also builds dist/cli.mjs first so the sandbox shim has something to invoke.

set -eo pipefail

# apps/cli/dev/screenshots.sh → ../../../ is the monorepo root, where img/ lives.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$REPO_ROOT"

if ! command -v vhs >/dev/null 2>&1; then
  echo "screenshots: vhs not found on PATH. Install with: brew install vhs" >&2
  exit 127
fi

# dev/sandbox.sh invokes dist/cli.mjs via a shim; make sure it's fresh.
if [ ! -f apps/cli/dist/cli.mjs ] || [ apps/cli/src/cli.ts -nt apps/cli/dist/cli.mjs ]; then
  echo "screenshots: building apps/cli/dist/cli.mjs ..." >&2
  pnpm build >/dev/null
fi

mkdir -p img img/tmp

# Remove stale outputs so vhs can overwrite cleanly. Notably, earlier runs
# of vhs on `Output *.png` produced a *directory* of frames at that path —
# if one is still around, vhs can't write a plain file there. Nuke both
# possible shapes (file or dir) before re-rendering.
clean() {
  local p
  for p in "$@"; do rm -rf -- "$p"; done
}

# vhs writes GIFs at ~2MB/s of content: a 30s dashboard demo lands near 60MB.
# ffmpeg maps it to one palette with no dithering, so a still screen gives
# identical frames, and gifsicle -O3 then merges those frames and stores only
# the changed rectangle of the rest. Together they take the dashboard demo
# under 1MB. Dithering would change pixels in every frame and defeat both.
# Each step is skipped when its tool is missing.
compress_gif() {
  local src="$1" dst
  command -v ffmpeg >/dev/null 2>&1 || { echo "screenshots: ffmpeg not found, skipping compression"; return 0; }
  dst="${src%.gif}.tmp.gif"
  ffmpeg -y -loglevel error -i "$src" \
    -vf "fps=12,split[s0][s1];[s0]palettegen=max_colors=96:stats_mode=diff[p];[s1][p]paletteuse=dither=none:diff_mode=rectangle" \
    "$dst" && mv "$dst" "$src"
  command -v gifsicle >/dev/null 2>&1 || { echo "screenshots: gifsicle not found, skipping frame optimisation"; return 0; }
  gifsicle -O3 "$src" -o "$dst" && mv "$dst" "$src"
}

target="${1:-all}"
case "$target" in
  help)
    clean img/screenshot.png img/tmp/help.gif
    vhs apps/cli/dev/help.tape
  ;;
  demo)
    clean img/demo.gif img/demo-final.png
    vhs apps/cli/dev/demo.tape
    compress_gif img/demo.gif
  ;;
  dashboard)
    clean img/dashboard.gif img/dashboard-final.png
    vhs apps/cli/dev/dashboard.tape
    compress_gif img/dashboard.gif
  ;;
  docs)
    # The docs site's Dashboard stills. Not part of `all`: they read the
    # host's plugins, so they are rendered on one machine and committed.
    mkdir -p apps/docs/public/dashboard
    clean apps/docs/public/dashboard/*.png img/tmp/dashboard-stills.gif
    vhs apps/cli/dev/dashboard-stills.tape
  ;;
  all)
    clean img/screenshot.png img/tmp/help.gif img/demo.gif img/demo-final.png img/dashboard.gif img/dashboard-final.png
    vhs apps/cli/dev/help.tape
    vhs apps/cli/dev/demo.tape
    compress_gif img/demo.gif
    vhs apps/cli/dev/dashboard.tape
    compress_gif img/dashboard.gif
  ;;
  *)
    echo "screenshots: unknown target '$target' (expected: help | demo | dashboard | docs | all)" >&2
    exit 2
  ;;
esac

# vhs' `Output` directive always produces a file even when we only care about
# the `Screenshot` frame — for help.tape that throwaway gif lands in img/tmp/.
echo "screenshots: wrote -> img/ (discarded intermediate gifs in img/tmp/)"
