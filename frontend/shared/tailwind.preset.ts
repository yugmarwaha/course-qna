import type { Config } from 'tailwindcss';

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', '../shared/{lib,ui,board}/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    // Only the design's own colors exist, so a stray palette color cannot appear.
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      paper: token('paper'),
      pane: token('pane'),
      raised: token('raised'),
      ink: { DEFAULT: token('ink'), 2: token('ink-2'), 3: token('ink-3') },
      line: { DEFAULT: token('line'), strong: token('line-strong') },
      ok: { DEFAULT: token('ok'), soft: token('ok-soft') },
      wait: token('wait'),
      bad: token('bad'),
    },
    fontFamily: {
      sans: ['"Mona Sans Variable"', 'system-ui', 'sans-serif'],
      mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
    },
    fontSize: {
      xs: ['12px', '16px'],
      sm: ['13px', '18px'],
      base: ['15px', '22px'],
      read: ['16px', '26px'],
      lead: ['18px', '26px'],
      title: ['28px', '34px'],
      hero: ['40px', '44px'],
    },
    extend: {
      borderRadius: { DEFAULT: '6px', md: '8px', lg: '12px' },
      transitionTimingFunction: { out: 'cubic-bezier(0.23, 1, 0.32, 1)' },
      transitionDuration: { DEFAULT: '150ms' },
    },
  },
} satisfies Config;
