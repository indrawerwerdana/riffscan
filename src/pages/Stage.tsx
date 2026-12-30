import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { songKey } from '../components/SongCard';
import { useEngine, useEngineFor } from '../lib/audio/engine';
import { chordAt, getBars } from '../lib/music/structure';
import { chordLabel, prefersFlats } from '../lib/music/theory';
import { tuningOf } from '../lib/music/tunings';
import { useOffline } from '../lib/pwa';
import { getAudio, useLibrary } from '../lib/store/library';
import { useSetlists } from '../lib/store/setlists';
import type { Song } from '../lib/types';

/** Keeps the phone screen on while the page is open. */
function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    let alive = true;
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const l = await (navigator as any).wakeLock?.request('screen');
        if (alive) lock = l ?? null;
        else l?.release();
      } catch {
        /* low battery or not supported */
      }
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', ask);
      lock?.release().catch(() => {});
    };
  }, []);
}

export function Stage() {
  const lib = useLibrary();
  const { sets, active } = useSetlists();
  const [n, setN] = useState(0);
  const [sound, setSound] = useState(true);
  useWakeLock();
  if (!lib || !sets) return <main className="stage"><p className="dim">Loading…</p></main>;
  const songs = (active?.songIds ?? []).map((id) => lib.find((s) => s.id === id)).filter((s): s is Song => !!s);
  if (!active || !songs.length) {
    return (
      <main className="stage stage-empty">
        <h1>Nothing in your setlist yet</h1>
        <p className="dim">Add songs to a setlist in your songbook, then open stage mode for big chords, one hand controls and retuning reminders.</p>
        <a className="pill accent lg" href="#/library">Go to songbook</a>
      </main>
    );
  }
  const i = Math.min(n, songs.length - 1);
  return <StageSong key={songs[i].id} song={songs[i]} next={songs[i + 1]} n={i + 1} of={songs.length} setName={active.name} onNext={() => setN(i + 1)} onPrev={i ? () => setN(i - 1) : undefined} sound={sound} setSound={setSound} />;
}

function StageSong({ song, next, n, of, setName, onNext, onPrev, sound, setSound }: {
  song: Song;
  next?: Song;
  n: number;
  of: number;
  setName: string;
  onNext: () => void;
  onPrev?: () => void;
  sound: boolean;
  setSound: (v: boolean) => void;
}) {
  const { online } = useOffline();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    getAudio(song.id).then((b) => (b ? setBlob(b) : setMissing(true)));
  }, [song.id]);
  const engine = useEngineFor(blob);
  useEngine(engine);

  const a = song.analysis;
  const by = song.transpose ?? 0;
  const flats = prefersFlats({ ...a.key, tonic: (a.key.tonic + by + 12) % 12 });
  const bars = useMemo(() => getBars(a), [a]);
  useEffect(() => {
    if (!engine) return;
    engine.beats = a.beats;
    engine.downbeat = a.downbeat;
    engine.setPitch(song.chartOnly ? 0 : by);
  }, [engine, a, by, song.chartOnly]);
  useEffect(() => engine?.setVolume(sound ? 0.9 : 0), [engine, sound]);

  const t = engine?.time ?? 0;
  const ci = chordAt(a, t);
  const chord = a.chords[ci];
  const found = bars.findIndex((b) => t >= b.start && t < b.end);
  const bi = found >= 0 ? found : t > 1 ? bars.length - 1 : 0;
  const si = Math.max(0, a.sections.findIndex((s) => t >= s.start && t < s.end));
  const sec = a.sections[si];
  const mid = (b: { start: number; end: number }) => (b.start + b.end) / 2;
  const secBars = bars.filter((b) => sec && mid(b) >= sec.start && mid(b) < sec.end);
  const barNo = Math.max(1, secBars.findIndex((b) => b === bars[bi]) + 1);

  // The next chord changes; near the end they run on into the next song.
  const upcoming = a.chords.slice(ci + 1).filter((c) => c.root >= 0).slice(0, 3).map((c) => ({ label: chordLabel(c, by, flats), other: false }));
  if (upcoming.length < 3 && next) {
    const nf = prefersFlats({ ...next.analysis.key, tonic: (next.analysis.key.tonic + (next.transpose ?? 0) + 12) % 12 });
    for (const c of next.analysis.chords.filter((x) => x.root >= 0).slice(0, 3 - upcoming.length)) upcoming.push({ label: chordLabel(c, next.transpose ?? 0, nf), other: true });
  }
  while (upcoming.length < 3) upcoming.push({ label: '·', other: true });

  const label = chord?.root >= 0 ? chordLabel(chord, by, flats) : '—';
  const tuning = tuningOf(song.tuning);
  const nextTuning = next && tuningOf(next.tuning);
  const retune = !!nextTuning && nextTuning.id !== tuning.id;
  const left = a.duration - t;
  const alert = retune && (left < 20 || (!engine?.playing && t > a.duration - 1));

  const step = (d: number) => {
    if (!engine) return;
    const b = bars[Math.max(0, bi + d)];
    if (b) engine.seek(b.start + 0.01);
    else if (next) onNext();
  };
  const act = useRef({ step, toggle: () => engine?.toggle() });
  act.current = { step, toggle: () => engine?.toggle() };
  useEffect(() => {
    // Arrow and page keys are what Bluetooth foot pedals send.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') act.current.step(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') act.current.step(-1);
      else if (e.code === 'Space' && (e.target as HTMLElement)?.tagName !== 'BUTTON') act.current.toggle();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <main className="stage">
      <div className="stage-in">
        <div className="stage-top">
          <a className="round fill" href="#/library" aria-label="Back to songbook"><Icon name="chevronLeft" size={20} /></a>
          <div className="dim">{setName} · {n} of {of}{online ? '' : ' · offline'}</div>
          <button type="button" className="stage-chip" aria-pressed={sound} onClick={() => setSound(!sound)}>
            <Icon name={sound ? 'volume' : 'mute'} size={16} /> {sound ? 'Sound on' : 'Silent'}
          </button>
        </div>

        <div>
          <h1>{song.title}</h1>
          <div className="row" style={{ gap: 6, marginTop: 10 }}>
            <span className="fact accent">Key {songKey(song)}</span>
            <span className="fact dark-line">{Math.round(a.bpm)} BPM</span>
            <span className="fact dark-line">{tuning.name}</span>
          </div>
        </div>

        <section className="stage-chord" aria-label="Current chord">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{sec?.label ?? 'Song'}</strong>
            <span>Bar {barNo} of {secBars.length || bars.length}</span>
          </div>
          <div className="big-wrap"><div className="big" style={{ '--len': Math.max(2, label.length) } as React.CSSProperties} aria-live="polite">{label}</div></div>
          <div className="stage-prog"><i style={{ width: `${(100 * barNo) / (secBars.length || 1)}%` }} /></div>
        </section>

        <section className="stage-next" aria-label="Coming up">
          <span className="up-label">Next</span>
          {upcoming.map((u, k) => <div key={k} className={`${k === 0 ? 'first' : ''} ${u.other ? 'other' : ''}`}>{u.label}</div>)}
        </section>

        <section className={`stage-song ${alert ? 'alert' : ''}`} aria-label="Next song">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="eyebrow dim">{next ? 'Up next' : 'End of set'}</div>
            <div className="t">{next ? next.title : 'Last song of the set'}</div>
            {next && <div className={alert ? 'retune' : 'dim'} role={alert ? 'status' : undefined}>{retune ? `Retune to ${nextTuning!.name}` : 'Same tuning'} · key {songKey(next)}</div>}
          </div>
          {onPrev && <button type="button" className="round fill" aria-label="Previous song" onClick={onPrev}><Icon name="back5" size={18} /></button>}
          {next ? <button type="button" className="pill light lg" onClick={onNext}>Skip to it</button> : <a className="pill line lg" href="#/library">Done</a>}
        </section>

        {missing && <p className="retune" style={{ margin: 0 }}>The audio for this song is missing, so the chart can't run by itself.</p>}
        <div className="stage-keys">
          <button type="button" className="round" aria-label="Previous bar" disabled={!engine} onClick={() => step(-1)}><Icon name="chevronLeft" size={26} /></button>
          <button type="button" className="round play" aria-label={engine?.playing ? 'Pause' : 'Play'} disabled={!engine} onClick={() => engine?.toggle()}><Icon name={engine?.playing ? 'pause' : 'play'} size={34} /></button>
          <button type="button" className="round" aria-label="Next bar" disabled={!engine} onClick={() => step(1)}><Icon name="chevronRight" size={26} /></button>
        </div>
      </div>
    </main>
  );
}
