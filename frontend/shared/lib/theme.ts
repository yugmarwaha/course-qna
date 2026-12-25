export type Theme = 'system' | 'light' | 'dark';

const KEY = 'theme';
const system = () => window.matchMedia('(prefers-color-scheme: dark)');

export function readTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system'; // the browser can block storage
  }
}

function apply(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && system().matches));
}

export function saveTheme(theme: Theme) {
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // The theme still applies to this page view.
  }
  apply(theme);
}

/** Follow the operating system while the reader has not chosen a theme. Call this once per app. */
export function watchSystemTheme() {
  system().addEventListener('change', () => apply(readTheme()));
}
