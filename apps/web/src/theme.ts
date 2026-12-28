export const themes = ['auto', 'light', 'dark'] as const;

export type Theme = (typeof themes)[number];

const storageKey = 'unifiarr.theme';

export function savedTheme(): Theme {
  const value = window.localStorage.getItem(storageKey);
  return themes.find((theme) => theme === value) ?? 'auto';
}

// "auto" follows the system: the stylesheet handles it without an attribute.
export function applyTheme(theme: Theme) {
  window.localStorage.setItem(storageKey, theme);
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
