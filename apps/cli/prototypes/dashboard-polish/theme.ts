// PROTOTYPE, throw away. Six candidate colour schemes for the new default. `c` cycles them.
// Slate, Graphite and Ember are neutral grey chrome with one accent. Mojokai comes from
// ~/.config/micro/colorschemes/mojokai-tc.micro. Monokai Pro and Neon are the owner's requests.
// The floating windows need a fill, so each scheme has a panel colour.

export interface Theme {
  name: string;
  note: string;
  text: string; // body text
  muted: string; // secondary text, inactive tabs, hints
  faint: string; // rules, empty scroll track
  border: string; // card borders that do not have focus
  accent: string; // focus: active tab, focused border, cursor marker, thumb
  onAccent: string; // text on an accent fill
  fill?: string; // the active tab and section fill, when it differs from the accent
  onFill?: string; // text on that fill
  cursor: string; // full-width cursor row background
  panel: string; // floating window fill
  shadow: string; // floating window shadow
  good: string;
  warn: string;
  bad: string;
  info: string;
}

export const THEMES: Theme[] = [
  {
    name: 'Slate',
    note: 'calm blue accent (the brief)',
    text: '#d6dae3',
    muted: '#8a91a0',
    faint: '#3a3f4a',
    border: '#3f4552',
    accent: '#7aa2f7',
    onAccent: '#0d1220',
    cursor: '#1e2a45',
    panel: '#161a22',
    shadow: '#07080b',
    good: '#8cc58c',
    warn: '#dcb76e',
    bad: '#e5807f',
    info: '#86c1d4',
  },
  {
    name: 'Graphite',
    note: 'teal accent, cooler greys',
    text: '#d4d7d9',
    muted: '#8b9296',
    faint: '#383d40',
    border: '#41474b',
    accent: '#5ec4b6',
    onAccent: '#08201c',
    cursor: '#173330',
    panel: '#151a1b',
    shadow: '#060808',
    good: '#9fcf86',
    warn: '#e2bd72',
    bad: '#e88a84',
    info: '#7fb4e0',
  },
  {
    name: 'Ember',
    note: 'warm amber accent, warm greys',
    text: '#ddd7cf',
    muted: '#968e84',
    faint: '#3f3a35',
    border: '#4a443d',
    accent: '#e5a56b',
    onAccent: '#24160a',
    cursor: '#3a2a1c',
    panel: '#1b1814',
    shadow: '#080706',
    good: '#a9c98a',
    warn: '#e8cf7d',
    bad: '#e4837a',
    info: '#8fb8c9',
  },
  {
    name: 'Mojokai',
    note: 'from your micro theme',
    text: '#f8f8f2',
    muted: '#919288',
    faint: '#373737',
    border: '#4e4e4e',
    accent: '#ae81ff',
    onAccent: '#1c1c1c',
    fill: '#f8f8f2',
    onFill: '#1c1c1c',
    cursor: '#3f3452',
    panel: '#252525',
    shadow: '#0e0e0e',
    good: '#a6e22e',
    warn: '#e6db74',
    bad: '#f4005f',
    info: '#66d9ef',
  },
  {
    name: 'Monokai Pro',
    note: 'yellow accent on warm charcoal',
    text: '#fcfcfa',
    muted: '#939293',
    faint: '#403e41',
    border: '#5b595c',
    accent: '#ffd866',
    onAccent: '#2d2a2e',
    cursor: '#403e41',
    panel: '#221f22',
    shadow: '#19181a',
    good: '#a9dc76',
    warn: '#fc9867',
    bad: '#ff6188',
    info: '#78dce8',
  },
  {
    name: 'Neon',
    note: 'cyan focus, magenta tabs, deep violet',
    text: '#ecebff',
    muted: '#9a96c8',
    faint: '#2b2747',
    border: '#3d3768',
    accent: '#00e5ff',
    onAccent: '#050314',
    fill: '#ff2bd6',
    onFill: '#12001a',
    cursor: '#2c1350',
    panel: '#100c22',
    shadow: '#040209',
    good: '#3dff9a',
    warn: '#ffe45c',
    bad: '#ff3d6e',
    info: '#7c9cff',
  },
];
