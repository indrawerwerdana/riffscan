import { keyShort, chordLabel, noteName, prefersFlats, suggestCapo, type Key } from '../lib/music/theory';
import { tuningOf } from '../lib/music/tunings';
import { MAX_SHIFT } from '../lib/dsp/pitchshift';
import type { Song } from '../lib/types';
import { Icon } from './Icon';

export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

export function TransposePane({ musicKey, value, onChange, chartOnly, onChartOnly, failed, drumsApart }: {
  musicKey: Key;
  value: number;
  onChange: (n: number) => void;
  chartOnly: boolean;
  onChartOnly: (v: boolean) => void;
  failed: boolean;
  drumsApart: boolean;
}) {
  return (
    <>
      <div className="shift">
        <button type="button" className="round" aria-label="Down one semitone" disabled={value <= -MAX_SHIFT} onClick={() => onChange(value - 1)}><Icon name="minus" size={20} /></button>
        <div>
          <div className="shift-n" aria-live="polite">{signed(value)}</div>
          <div className="note">{Math.abs(value) === 1 ? 'semitone' : 'semitones'}</div>
        </div>
        <button type="button" className="round" aria-label="Up one semitone" disabled={value >= MAX_SHIFT} onClick={() => onChange(value + 1)}><Icon name="plus" size={20} /></button>
      </div>
      <div className="from-to">
        <span className="muted">{keyShort(musicKey)}</span><Icon name="arrowRight" size={18} /><strong>{keyShort(musicKey, value)}</strong>
        {value !== 0 && <button type="button" className="ghost-btn" aria-label="Back to the original key" title="Back to the original key" onClick={() => onChange(0)}><Icon name="reset" size={16} /></button>}
      </div>
      <div className="seg wide" role="group" aria-label="What to transpose">
        <button type="button" aria-pressed={!chartOnly} onClick={() => onChartOnly(false)}>Chart and sound</button>
        <button type="button" aria-pressed={chartOnly} onClick={() => onChartOnly(true)}>Chart only</button>
      </div>
      {value !== 0 && (
        <p className="note" style={{ margin: 0 }}>
          {chartOnly ? 'The recording stays in its original key.'
            : failed ? "This browser can't shift the sound, so only the chart changes. Try a current Chrome, Edge or Safari."
            : drumsApart ? 'The sound shifts live. Drums keep their natural pitch.' : 'The sound shifts live, at any speed.'}
        </p>
      )}
    </>
  );
}

export function CapoPane({ song, transpose }: { song: Song; transpose: number }) {
  const a = song.analysis;
  const tn = tuningOf(song.tuning);
  const by = transpose + tn.shape;
  const capo = suggestCapo(a.chords.map((c) => ({ chord: c, start: c.start, end: c.end })), a.key, by);
  const shapeKey: Key = { ...a.key, tonic: a.key.tonic + by - capo.capo };
  const flats = prefersFlats({ ...shapeKey, tonic: ((shapeKey.tonic % 12) + 12) % 12 });
  // Shapes by how much of the song they cover.
  const time = new Map<string, number>();
  for (const c of a.chords) {
    if (c.root < 0) continue;
    const l = chordLabel(c, by - capo.capo, flats);
    time.set(l, (time.get(l) ?? 0) + c.end - c.start);
  }
  const shapes = [...time].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([n]) => n);
  const easy = capo.easyShare > 0.97;
  if (!shapes.length) return <p className="note" style={{ margin: 0 }}>No chords found in this song.</p>;
  return (
    <>
      <div className="next-chord">{capo.capo ? `Capo on fret ${capo.capo}` : 'No capo needed'}</div>
      <p className="note" style={{ margin: 0 }}>
        {capo.capo
          ? easy ? `Play these open shapes and it sounds in ${keyShort(a.key, transpose)}.` : 'Fewest barre chords. A few shapes still need a barre.'
          : easy ? 'Every chord in this key has an open shape.' : 'Closest to open shapes. Some barre chords remain.'}
        {tn.shape ? ` Shapes are for ${tn.name}, low string ${noteName(tn.guitar[0], true)}.` : ''}
      </p>
      <div className="row" style={{ gap: 6 }}>{shapes.map((s) => <span key={s} className="shape-pill">{s}</span>)}</div>
    </>
  );
}
