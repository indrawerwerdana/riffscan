// Offline support: registers the service worker and reports what works without a connection.
import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
}
interface State {
  ready: boolean; // app files are saved on this device
  online: boolean;
  canInstall: boolean;
  installed: boolean;
}

let state: State = {
  ready: false,
  online: navigator.onLine,
  canInstall: false,
  installed: matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true,
};
let prompt: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const patch = (p: Partial<State>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};

export function startPwa() {
  addEventListener('online', () => patch({ online: true }));
  addEventListener('offline', () => patch({ online: false }));
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e as InstallPrompt;
    patch({ canInstall: true });
  });
  addEventListener('appinstalled', () => patch({ installed: true, canInstall: false }));
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  navigator.serviceWorker.ready.then(() => patch({ ready: true }));
}

export async function installApp() {
  await prompt?.prompt();
  prompt = null;
  patch({ canInstall: false });
}

export const useOffline = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
