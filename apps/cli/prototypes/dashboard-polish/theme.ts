// PROTOTYPE, throw away. Three candidate colour schemes for the new default.
// Each one is neutral grey chrome, one accent for focus, and muted state colours.
// `c` cycles them. The floating windows need a fill, so each scheme has a panel colour.

export interface Theme {
  name: string;
  note: string;
  text: string; // body text
  muted: string; // secondary text, inactive tabs, hints
  faint: string; // rules, empty scroll track
  border: string; // card borders that do not have focus
  accent: string; // focus: active tab, focused border, cursor marker, thumb
  onAccent: string; // text on an accent fill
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
];
