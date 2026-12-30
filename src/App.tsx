import { lazy, Suspense } from 'react';
import { Rail, TabBar, type Section } from './components/Sidebar';
import { Home } from './pages/Home';
import { Player } from './pages/Player';
import { Practice, PracticePicker } from './pages/Practice';
import { SettingsPage } from './pages/Settings';
import { Songbook } from './pages/Songbook';
import { Stage } from './pages/Stage';
import { Tuner } from './pages/Tuner';
import { useApplyTheme } from './lib/theme';
import { useRoute } from './router';

const Pedals = lazy(() => import('./pages/Pedals').then((m) => ({ default: m.Pedals })));
const Gear = lazy(() => import('./pages/Gear').then((m) => ({ default: m.Gear })));

export const APP_NAME = 'Riffscan';
const SECTIONS: Record<string, Section> = { song: 'song', library: 'songbook', practice: 'practice', pedals: 'pedals', gear: 'gear', tuner: 'tuner', settings: 'settings' };

export function App() {
  const route = useRoute();
  useApplyTheme();
  const [, page = '', id = ''] = /^#\/(\w*)\/?([\w-]*)/.exec(route) ?? [];
  if (page === 'stage') return <Stage />; // the only screen without navigation: it is for the gig

  const section = SECTIONS[page] ?? 'scan';
  const song = page === 'song' && !!id;
  return (
    <div className={`app ${song ? 'has-transport' : ''}`}>
      <Rail name={APP_NAME} section={section} />
      {song ? (
        <main className="studio"><Player key={id} id={id} /></main>
      ) : (
        <main className="page">
          <Suspense fallback={<div className="empty">Loading…</div>}>
            {page === 'practice' && id ? <Practice key={id} id={id} />
              : section === 'songbook' ? <Songbook />
              : section === 'practice' ? <PracticePicker />
              : section === 'pedals' ? <Pedals />
              : section === 'gear' ? <Gear />
              : section === 'tuner' ? <Tuner />
              : section === 'settings' ? <SettingsPage />
              : <Home />}
          </Suspense>
        </main>
      )}
      <TabBar section={section} />
    </div>
  );
}
