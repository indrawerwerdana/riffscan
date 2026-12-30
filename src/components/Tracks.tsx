import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import type { AudioEngine } from '../lib/audio/engine';
import { runStems, type SongJobs } from '../lib/jobs';
import { chordLabel, fmtTime } from '../lib/music/theory';
import { hasWebGPU } from '../lib/stems/separate';
import type { Song, StemName } from '../lib/types';
import { navigate } from '../router';
import { Icon, type IconName } from './Icon';
import { Wave } from './Wave';

export const STEM_LOOK: Record<StemName, { label: string; tone: string; icon: IconName }> = {
  vocals: { label: 'Vocals', tone: 'orange', icon: 'mic' },
  drums: { label: 'Drums', tone: 'pink', icon: 'drum' },
  bass: { label: 'Bass', tone: 'violet', icon: 'bass' },
  other: { label: 'Guitar, keys', tone: 'blue', icon: 'guitar' },
};
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300];

export function Tracks({ song, engine, jobs, zoom, chordIdx, sectionIdx, transpose, flats, compact, fine, loud }: {
  song: Song;
  engine: AudioEngine;
  jobs: SongJobs;
  zoom: number;
  chordIdx: number;
  sectionIdx: number;
  transpose: number;
  flats: boolean;
  compact: boolean;
  fine?: Record<string, ArrayLike<number>>;
  loud?: Record<string, { lufs: number }>;
}) {
  const a = song.analysis;
  const D = a.duration || 1;
  const t = engine.time;
  // Quiet tracks are drawn smaller, but by half as many decibels so you can still see them.
  const top = loud ? Math.max(...Object.values(loud).map((x) => x.lufs)) : 0;
  const height = (n: string) => (loud?.[n] ? Math.max(0.06, 10 ** ((loud[n].lufs - top) / 40)) : 1);
  const span = D / zoom;
  const [start, setStart] = useState(0);
  const v0 = Math.max(0, Math.min(D - span, start));
  const v1 = v0 + span;
  const [drag, setDrag] = useState<{ x: number; a: number; b: number } | null>(null);
  const held = useRef(false);

  // Turn the page when the playhead leaves the view; keep the playhead in view when zooming.
  useEffect(() => {
    if (held.current) return;
    if (t < v0 - 0.01 || t > v0 + span * 0.96) setStart(Math.max(0, t - span * (engine.playing ? 0.06 : 0.4)));
  }, [t, v0, span, engine.playing]);

  const pct = (x: number) => ((x - v0) / span) * 100;
  const box = (s: number, e: number) => {
    const l = Math.max(-1, pct(s)), r = Math.min(101, pct(e));
    return { left: `${l}%`, width: `calc(${Math.max(0, r - l)}% - 3px)` };
  };
  const inView = (s: number, e: number) => e > v0 && s < v1;

  const timeAt = (e: RPE) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.max(0, Math.min(D, v0 + ((e.clientX - r.left) / r.width) * span));
  };
  const lane = {
    onPointerDown: (e: RPE) => {
      if (e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const at = timeAt(e);
      held.current = true;
      setDrag({ x: e.clientX, a: at, b: at });
    },
    onPointerMove: (e: RPE) => drag && setDrag({ ...drag, b: timeAt(e) }),
    onPointerCancel: () => { held.current = false; setDrag(null); },
    onPointerUp: (e: RPE) => {
      held.current = false;
      if (!drag) return;
      if (Math.abs(e.clientX - drag.x) < 6) engine.seek(drag.a);
      else {
        const s = Math.min(drag.a, drag.b);
        engine.setLoop({ start: s, end: Math.max(drag.a, drag.b) });
        engine.seek(s);
      }
      setDrag(null);
    },
  };
  const live = drag && Math.abs(drag.b - drag.a) > span * 0.008 ? { start: Math.min(drag.a, drag.b), end: Math.max(drag.a, drag.b) } : null;
  const pick = live ?? engine.loop;
  const step = STEPS.find((s) => span / s <= (compact ? 9 : 10)) ?? 300;
  const ticks = [];
  for (let s = Math.ceil(v0 / step) * step; s <= v1 - step * 0.2; s += step) ticks.push(s);

  const stems = engine.stems;
  const solo = !!stems?.some((s) => s.solo);
  const useStems = !!stems && engine.mode === 'stems';
  const slider = {
    role: 'slider' as const, tabIndex: 0, 'aria-label': 'Song position. Click to jump, drag to loop a part.',
    'aria-valuemin': 0, 'aria-valuemax': Math.round(D), 'aria-valuenow': Math.round(t), 'aria-valuetext': fmtTime(t),
  };

  return (
    <section className={`deck no-print ${compact ? 'compact' : ''}`} aria-label="Tracks">
      <div className="deck-lanes">
      <div className="deck-grid">
        <div className="lane-label">Sections</div>
        <div className="lane-row">
          <div className="lane-strip" role="group" aria-label="Song sections">
            {a.sections.map((s, i) => inView(s.start, s.end) && (
              <button key={i} type="button" className={i === sectionIdx ? 'on' : ''} style={box(s.start, s.end)} onClick={() => engine.seek(s.start + 0.01)} title={`${s.label}, ${fmtTime(s.start)}`}>{s.label}</button>
            ))}
          </div>
        </div>
        <div className="lane-label">Chords</div>
        <div className="lane-row">
          <div className="lane-strip chords" role="group" aria-label="Chords">
            {a.chords.map((c, i) => {
              if (!inView(c.start, c.end)) return null;
              const name = c.root < 0 ? '' : chordLabel(c, transpose, flats);
              const wide = ((c.end - c.start) / span) * 100 > 1.1 + name.length * 0.62;
              return <button key={i} type="button" className={`${i === chordIdx ? 'on' : ''} ${c.root < 0 ? 'nc' : ''}`} style={box(c.start, c.end)} onClick={() => engine.seek(c.start + 0.01)} title={`${name || 'No chord'}, ${fmtTime(c.start)}`} aria-label={`${name || 'No chord'} at ${fmtTime(c.start)}`}>{wide || i === chordIdx ? name : ''}</button>;
            })}
          </div>
        </div>
        {useStems ? stems.map((s, i) => {
          const name = s.name as StemName;
          const look = STEM_LOOK[name];
          const quiet = s.muted || (solo && !s.solo);
          return (
            <div className="deck-row" key={name} data-tone={look.tone}>
              <div className="trk-head">
                <strong><Icon name={look.icon} size={18} />{look.label}</strong>
                <div className="ms">
                  <button type="button" className="m" aria-pressed={s.muted} aria-label={`Mute ${look.label}`} title="Mute" onClick={() => engine.setStem(name, { muted: !s.muted })}>M</button>
                  <button type="button" aria-pressed={s.solo} aria-label={`Solo ${look.label}`} title="Solo" onClick={() => engine.setStem(name, { solo: !s.solo })}>S</button>
                  <input type="range" min={0} max={1.5} step={0.01} value={s.volume} aria-label={`${look.label} volume`} style={{ ['--p' as any]: `${(s.volume / 1.5) * 100}%` }} onChange={(e) => engine.setStem(name, { volume: +e.target.value })} />
                </div>
              </div>
              <div className="trk-lane">
                <div className={`clip ${quiet ? 'off' : ''}`} {...lane} {...(i ? {} : slider)}>
                  <Wave peaks={fine?.[name] ?? song.stems?.peaks[name] ?? []} from={v0} to={v1} duration={D} gain={fine?.[name] ? height(name) : 1} />
                  <span className="clip-tag">{look.label}</span>
                </div>
              </div>
            </div>
          );
        }) : (
          <div className="deck-row" data-tone="orange">
            <div className="trk-head">
              <strong><Icon name="wave" size={18} />Full mix</strong>
              <div className="ms"><Icon name="volume" size={16} />
                <input type="range" min={0} max={1} step={0.01} value={engine.volume} aria-label="Volume" style={{ ['--p' as any]: `${engine.volume * 100}%` }} onChange={(e) => engine.setVolume(+e.target.value)} />
              </div>
            </div>
            <div className="trk-lane">
              <div className="clip" {...lane} {...slider}>
                <Wave peaks={fine?.mix ?? a.peaks} from={v0} to={v1} duration={D} />
                <span className="clip-tag">Full mix</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="over">
        {pick && pick.end > v0 && pick.start < v1 && (
          <>
            <div className={`pick ${live ? '' : 'set'}`} style={{ left: `${pct(pick.start)}%`, width: `${pct(pick.end) - pct(pick.start)}%` }} />
            {!live && (
              <div className="pick-bar" style={{ left: `clamp(110px, ${(pct(Math.max(v0, pick.start)) + pct(Math.min(v1, pick.end))) / 2}%, calc(100% - 110px))` }}>
                <button type="button" className="pill sm accent" onClick={() => navigate(`#/practice/${song.id}`)}><Icon name="target" size={15} /> Practise</button>
                <button type="button" className="pill sm ghost" onClick={() => engine.setLoop(null)}><Icon name="close" size={15} /> Clear</button>
              </div>
            )}
          </>
        )}
        {t >= v0 && t <= v1 && <div className="playline" style={{ left: `${pct(t)}%` }} />}
      </div>

      </div>
      <div className="ruler" aria-hidden="true">
        {ticks.map((s) => <span key={s} className={s <= t ? 'past' : ''} style={{ left: `${pct(s)}%` }}>{fmtTime(s)}</span>)}
      </div>
      {!compact && <Mini song={song} t={t} v0={v0} span={span} onMove={setStart} seek={(s) => engine.seek(s)} hold={held} />}
      {!compact && !song.stems && <Separate song={song} jobs={jobs} />}
    </section>
  );
}

/** The whole song at a glance. Drag the window to move the view; click outside it to jump there. */
function Mini({ song, t, v0, span, onMove, seek, hold }: { song: Song; t: number; v0: number; span: number; onMove: (s: number) => void; seek: (s: number) => void; hold: { current: boolean } }) {
  const D = song.analysis.duration || 1;
  const grab = useRef<number | null>(null);
  const at = (e: RPE) => {
    const r = e.currentTarget.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * D;
  };
  const end = () => { grab.current = null; hold.current = false; };
  return (
    <div className="mini">
      <div className="lane-label" style={{ border: 0 }}>Overview</div>
      <div
        className="mini-view"
        onPointerDown={(e) => {
          const x = at(e);
          if (x < v0 || x > v0 + span || span >= D) return seek(x);
          grab.current = x - v0;
          hold.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => grab.current != null && onMove(Math.max(0, Math.min(D - span, at(e) - grab.current)))}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <Wave peaks={song.analysis.peaks} from={0} to={D} duration={D} gap={3} bar={1.5} />
        {span < D && <div className="mini-win" style={{ left: `${(v0 / D) * 100}%`, width: `${(span / D) * 100}%` }} />}
        <div className="mini-play" style={{ left: `${(t / D) * 100}%` }} />
      </div>
    </div>
  );
}

const eta = (s: number) => (s > 90 ? `${Math.round(s / 60)} min` : `${Math.max(1, Math.round(s))} s`);

function Separate({ song, jobs }: { song: Song; jobs: SongJobs }) {
  const [gpu, setGpu] = useState<boolean | null>(null);
  useEffect(() => { hasWebGPU().then(setGpu); }, []);
  const job = jobs.stems;
  const est = useMemo(() => (gpu ? Math.max(20, song.duration * 0.45) : song.duration * 5), [gpu, song.duration]);
  if (job.state === 'running' || job.state === 'queued') {
    return (
      <div className="sep" role="status">
        <div className="stack" style={{ gap: 8 }}>
          <strong style={{ fontWeight: 500 }}>{job.label}{job.eta != null ? `, about ${eta(job.eta)} left` : ''}</strong>
          <div className="bar-track"><div className={`bar-fill ${job.progress == null ? 'hatch' : ''}`} style={{ width: `${job.progress == null ? 100 : Math.max(3, job.progress * 100)}%` }} /></div>
          <p className="note" style={{ margin: 0 }}>Keep this tab open. You can keep playing while it works.</p>
        </div>
        <span className="muted">{job.progress != null ? `${Math.round(job.progress * 100)}%` : ''}</span>
      </div>
    );
  }
  return (
    <div className="sep">
      <div>
        <strong style={{ fontWeight: 500, fontSize: 17 }}>Split this song into instruments</strong>
        <p className="note" style={{ margin: '4px 0 0' }}>
          Get separate vocals, drums, bass and guitar tracks to mute or solo. Chords, tabs, tone and mix readings get more accurate too. Runs on your device
          {gpu === null ? '.' : gpu ? `, about ${eta(est)} for this song.` : `. Without WebGPU it can take ${eta(est)}; Chrome or Edge on a laptop is much faster.`} The first time downloads a 170 MB model.
        </p>
        {job.state === 'error' && <p className="error" style={{ margin: '8px 0 0' }}>{job.error}</p>}
      </div>
      <button type="button" className="pill accent lg" onClick={() => runStems(song.id)}><Icon name="spark" /> {job.state === 'error' ? 'Try again' : 'Split tracks'}</button>
    </div>
  );
}
