/**
 * The starter bundles macup carries in its own code, so a person can install
 * one by name with no file and no fetch (ADR 0095). They sit on the lowest
 * rung of the bare-name ladder, below a cached remote, so any definition of
 * the same name the person has shadows them (ADR 0062).
 *
 * Each is the text of a bundle file, so `bundle show` prints it as written
 * and the same parser checks it as checks a file. They are source, not
 * assets, which is what puts them in the npm bundle and the compiled binary
 * alike.
 *
 * The names were checked against Homebrew and the App Store when written:
 * the `docker` cask is now `docker-desktop`, and ColorSlurp is App Store id
 * 1287239339.
 *
 * @module
 */

/** Each starter bundle's name and its bundle file text, in the order `bundle list` sorts them. */
export const STARTER_BUNDLES: Readonly<Record<string, string>> = {
  'cli-essentials': `description: Command-line essentials for any Mac
brew:
  formulas: [git, gh, jq, ripgrep, fd, bat, fzf, eza, zoxide, tmux]
`,
  design: `description: Design apps and a colour picker
brew:
  casks: [figma, imageoptim]
appstore:
  "1287239339": ColorSlurp
`,
  'web-dev': `description: Web development with Node, TypeScript, an editor and browsers
brew:
  formulas: [node, pnpm]
  casks: [visual-studio-code, docker-desktop, firefox, google-chrome]
npm: [typescript]
`,
};
