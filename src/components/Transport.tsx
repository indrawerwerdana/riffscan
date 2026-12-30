import type { AudioEngine } from '../lib/audio/engine';
import { fmtTime } from '../lib/music/theory';
import { Icon } from './Icon';

const SPEEDS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1, 1.1, 1.25];
export const MAX_ZOOM = 16;

export function Zoom({ zoom, setZoom }: { zoom: number; setZoom: (n: number) => void }) {
  const to = (z: number) => setZoom(Math.max(1, Math.min(MAX_ZOOM, z)));
  const at = Math.log(zoom) / Math.log(MAX_ZOOM);
  return (
    <div className="zoom">
      <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => to(zoom / 1.5)}><Icon name="minus" size={16} /></button>
      <input type="range" min={0} max={1} step={0.01} aria-label="Zoom" value={at} style={{ ['--p' as any]: `${at * 100}%` }} onChange={(e) => to(MAX_ZOOM ** +e.target.value)} />
      <button type="button" aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => to(zoom * 1.5)}><Icon name="plus" size={16} /></button>
    </div>
  );
}

export function Transport({ engine, duration, chord, onLoop, loopLabel, zoom, setZoom }: {
  engine: AudioEngine;
  duration: number;
  chord: string;
  onLoop: () => void;
  loopLabel: string;
  zoom: number;
  setZoom: (n: number) => void;
}) {
  const t = engine.time;
  return (
    <div className="transport" role="region" aria-label="Playback controls">
      <div className="side">
        <strong className="tp-chord" aria-label="Chord now">{chord}</strong>
        <span className="clock">{fmtTime(t)} <span className="muted">/ {fmtTime(duration)}</span></span>
        <button type="button" className={`pill loop-btn ${engine.loop ? 'is-on' : ''}`} onClick={onLoop} aria-pressed={!!engine.loop} title="Loop this section (L)"><Icon name="loop" /> <span className="t">{engine.loop ? loopLabel : 'Loop'}</span></button>
      </div>
      <div className="mid">
        <button type="button" className="icon-btn" onClick={() => engine.seek(t - 5)} aria-label="Back 5 seconds" title="Back 5 s (←)"><Icon name="back5" size={22} /></button>
        <button type="button" className="play-btn" onClick={() => engine.toggle()} aria-label={engine.playing ? 'Pause' : 'Play'} title="Play or pause (Space)"><Icon name={engine.playing ? 'pause' : 'play'} size={24} /></button>
        <button type="button" className="icon-btn" onClick={() => engine.seek(t + 5)} aria-label="Forward 5 seconds" title="Forward 5 s (→)"><Icon name="fwd5" size={22} /></button>
      </div>
      <div className="side r">
        <button type="button" className="icon-btn" aria-pressed={engine.metronome} onClick={() => engine.setMetronome(!engine.metronome)} aria-label="Metronome" title="Metronome (M)"><Icon name="metronome" size={20} /></button>
        <label className="sr-only" htmlFor="speed">Speed</label>
        <select id="speed" className="speed" value={engine.rate} onChange={(e) => engine.setRate(+e.target.value)} title="Speed">
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
        <Zoom zoom={zoom} setZoom={setZoom} />
      </div>
    </div>
  );
}
