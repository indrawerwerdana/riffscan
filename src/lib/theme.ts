// Dark or light, chosen in the app or taken from the device.
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { updateSettings, useSettings } from './store/settings';

const device = window.matchMedia('(prefers-color-scheme: light)');
const watch = (cb: () => void) => {
  device.addEventListener('change', cb);
  return () => device.removeEventListener('change', cb);
};
/** The theme on screen right now. */
export function useTheme(): 'dark' | 'light' {
  const { theme } = useSettings();
  const light = useSyncExternalStore(watch, () => device.matches);
  return theme === 'auto' ? (light ? 'light' : 'dark') : theme;
}
/** Puts the theme on the page. Called once, by the app itself. index.html does the same before the first paint. */
export function useApplyTheme() {
  const theme = useTheme();
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#ffffff' : '#1c1c1c');
  }, [theme]);
}
export const setTheme = (theme: 'dark' | 'light' | 'auto') => updateSettings({ theme });
