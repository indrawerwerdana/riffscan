import { useEffect, useState } from 'react';
import { installApp, useOffline } from '../lib/pwa';
import { setTheme, useTheme } from '../lib/theme';
import { BrandMark, Icon, type IconName } from './Icon';

export type Section = 'scan' | 'songbook' | 'practice' | 'pedals' | 'gear' | 'tuner' | 'settings' | 'song';
type Link = [Section, string, string, IconName];
const LINKS: Link[] = [
  ['scan', 'Scan', '#/', 'wave'],
  ['songbook', 'Songs', '#/library', 'library'],
  ['practice', 'Practice', '#/practice', 'target'],
  ['pedals', 'Pedals', '#/pedals', 'knobs'],
  ['gear', 'Gear', '#/gear', 'bag'],
  ['tuner', 'Tuner', '#/tuner', 'tuner'],
];
const SETTINGS: Link = ['settings', 'Settings', '#/settings', 'settings'];
const TABS: Section[] = ['scan', 'songbook', 'pedals', 'tuner'];

const current = (section: Section, id: Section) => (section === id || (section === 'song' && id === 'songbook') ? 'page' : undefined);

/** One tap between dark and light. It names the theme you'd switch to. */
function ThemeButton({ className, size = 22, done }: { className?: string; size?: number; done?: () => void }) {
  const next = useTheme() === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={className} aria-label={`Switch to ${next} mode`} onClick={() => { setTheme(next); done?.(); }}>
      <Icon name={next === 'light' ? 'sun' : 'moon'} size={size} />{next === 'light' ? 'Light' : 'Dark'}
    </button>
  );
}

export function Rail({ name, section }: { name: string; section: Section }) {
  const { ready, online, canInstall } = useOffline();
  return (
    <nav className="rail" aria-label="Main">
      <a href="#/" aria-label={`${name}, home`}><BrandMark size={42} /></a>
      {LINKS.map(([id, label, href, icon]) => (
        <a key={id} className="nav" href={href} aria-current={current(section, id)}><Icon name={icon} size={22} />{label}</a>
      ))}
      <div className="net" role="status">
        {!online ? <><Icon name="wifiOff" size={18} />Offline</> : ready ? <><Icon name="check" size={16} />Works offline</> : null}
        {canInstall && <button type="button" className="net" onClick={installApp}><Icon name="download" size={18} />Install</button>}
      </div>
      <ThemeButton className="nav" />
      <a className="nav" href={SETTINGS[2]} aria-current={current(section, 'settings')}><Icon name="settings" size={22} />Settings</a>
    </nav>
  );
}

/** Phone navigation: four places plus a sheet with the rest. */
export function TabBar({ section }: { section: Section }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [section]);
  const rest = [...LINKS, SETTINGS].filter(([id]) => !TABS.includes(id));
  return (
    <>
      {open && (
        <div className="more-sheet" id="more">
          {rest.map(([id, label, href, icon]) => <a key={id} href={href} onClick={() => setOpen(false)}><Icon name={icon} size={20} />{label}</a>)}
          <ThemeButton size={20} done={() => setOpen(false)} />
        </div>
      )}
      <nav className="tabbar" aria-label="Main">
        {LINKS.filter(([id]) => TABS.includes(id)).map(([id, label, href, icon]) => (
          <a key={id} href={href} aria-current={current(section, id)}><Icon name={icon} size={22} />{label}</a>
        ))}
        <button type="button" aria-expanded={open} aria-controls="more" onClick={() => setOpen(!open)}><Icon name="more" size={22} />More</button>
      </nav>
    </>
  );
}
