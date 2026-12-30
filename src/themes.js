// Colours. To make your own look, copy a block, rename it, and change the values.
// ink is the background and paper is the text. On a light theme that means a pale ink, a dark
// paper, and `light: true`, which draws routes as solid ink instead of glowing light.
export const THEMES = {
  alpenglow: {
    label: 'Alpenglow',
    ink: '#0a1218', paper: '#f4eee1',
    low: '#0f1f29', mid: '#2b4a55', high: '#9db4b4', snow: '#f3eee6', sun: '#ffb48f', sea: '#060d13',
    fresh: '#ffd84d', settled: '#b9dcd8', race: '#ff3d68',
    sky: ['#08111a', '#17303d', '#2f5360'], dawn: ['#14293a', '#8c4a63', '#ff9e6b', '#ffe0a3'],
  },
  glacier: {
    label: 'Glacier',
    ink: '#070d1c', paper: '#eef4fb',
    low: '#0d1833', mid: '#28477f', high: '#93b6e6', snow: '#ffffff', sun: '#d7ecff', sea: '#050916',
    fresh: '#7dffd6', settled: '#a9c8ff', race: '#ff5c4d',
    sky: ['#060b18', '#12224a', '#284a86'], dawn: ['#0f1d44', '#3f5fb0', '#8fc4f0', '#eafaff'],
  },
  desert: {
    label: 'Desert',
    ink: '#170e10', paper: '#fbeedb',
    low: '#2a1618', mid: '#74383a', high: '#d99a6c', snow: '#ffe9c9', sun: '#ffd08a', sea: '#0e0a10',
    fresh: '#66f0e0', settled: '#f7d9b0', race: '#fff04d',
    sky: ['#140b0f', '#3a1a24', '#6e3335'], dawn: ['#2b1433', '#8a2f4f', '#f0754a', '#ffd58a'],
  },
  wildrose: {
    label: 'Wild rose',
    ink: '#1a0c18', paper: '#fdeee9',
    low: '#2c1429', mid: '#6e3a5c', high: '#d79aa6', snow: '#ffe6df', sun: '#ffb59e', sea: '#10070f',
    fresh: '#ffb3c7', settled: '#d9b8cf', race: '#ffc857',
    sky: ['#150a14', '#3a1a36', '#6b3358'], dawn: ['#2a1338', '#8a3a68', '#f0849a', '#ffd2b8'],
  },
  daybreak: {
    label: 'Daybreak', light: true,
    ink: '#f6f0e4', paper: '#14242c',
    low: '#8fa9a8', mid: '#b3c6c2', high: '#dbe3dc', snow: '#ffffff', sun: '#ffd9b8', sea: '#dfe9e8',
    fresh: '#a84600', settled: '#4f7378', race: '#d11a48',
    sky: ['#f6ece0', '#f4dfcd', '#f1cdb4'], dawn: ['#cfdde2', '#f3cbb5', '#f7b184', '#fde3b0'],
  },
  peony: {
    label: 'Peony', light: true,
    ink: '#fcefee', paper: '#3a1529',
    low: '#c48ba0', mid: '#dcabb8', high: '#f0cdd2', snow: '#fff8f6', sun: '#ffdcd6', sea: '#f7dfe2',
    fresh: '#b3245f', settled: '#8f5570', race: '#6b2a7a',
    sky: ['#fbeaea', '#f7d8db', '#f0bfc8'], dawn: ['#d9c7e6', '#f0b3c4', '#f79f9b', '#fddcc0'],
  },
  trailmap: {
    label: 'Trail map', light: true,
    ink: '#f3f0e1', paper: '#1f2d1f',
    low: '#a9bf86', mid: '#c6d3a2', high: '#e2dcb6', snow: '#fffdf3', sun: '#fff1c4', sea: '#cfe3e6',
    fresh: '#1f6b3a', settled: '#5f7f52', race: '#c8371b',
    sky: ['#f0efdf', '#e6ecd9', '#d3e3d8'], dawn: ['#bfdce0', '#dfe8c4', '#f6dc9a', '#fbeec4'],
  },
};
