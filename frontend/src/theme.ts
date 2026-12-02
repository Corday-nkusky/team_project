export type Theme = 'print' | 'spectrum'
export const themeKey = 'cc_workspace_theme'

export function parseTheme(value: string | null): Theme {
  return value === 'spectrum' ? 'spectrum' : 'print'
}

export function initializeTheme() {
  let theme: Theme = 'print'
  try {
    theme = parseTheme(localStorage.getItem(themeKey))
  } catch {
    // Browsers can disable local storage entirely.
  }
  document.documentElement.dataset.theme = theme
}
