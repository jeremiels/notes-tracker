/** Light / dark / system theme, remembered on this device. */
export type Theme = 'system' | 'light' | 'dark';

const KEY = 'nt.theme';
const dark = matchMedia('(prefers-color-scheme: dark)');

export function getTheme(): Theme {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

/**
 * Every color token uses `light-dark()`, so forcing `color-scheme` on the root
 * is enough to switch the whole app, shadow roots included.
 */
export function applyTheme(theme: Theme = getTheme()) {
  document.documentElement.style.colorScheme = theme === 'system' ? '' : theme;
  const isDark = theme === 'dark' || (theme === 'system' && dark.matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#1d1521' : '#dcd8cd');
}

export function setTheme(theme: Theme) {
  if (theme === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, theme);
  applyTheme(theme);
}

dark.addEventListener('change', () => applyTheme());
