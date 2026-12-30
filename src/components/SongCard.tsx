import { useMemo } from 'react';
import { fmtTime, keyShort } from '../lib/music/theory';
import { tuningOf } from '../lib/music/tunings';
import { toggleInSetlist } from '../lib/store/setlists';
import type { Song } from '../lib/types';

const TONES = ['orange', 'violet', 'pink', 'blue']; // each song keeps its colour

export const sourceLabel = (s: Song) =>
  s.source.platform ? `${s.source.platform} link` : { file: 'Audio file', mic: 'Recorded', tab: 'Tab capture', link: 'Link' }[s.source.type];

export const songKey = (s: Song) => keyShort(s.analysis.key, s.transpose ?? 0);

/** The song's real loudness, squeezed into a few bars. */
function Bars({ peaks }: { peaks: number[] }) {
  const bars = useMemo(() => {
    const n = 22;
    const step = peaks.length / n;
    const v = Array.from({ length: n }, (_, i) => {
      const part = peaks.slice(Math.floor(i * step), Math.max(Math.floor(i * step) + 1, Math.floor((i + 1) * step)));
      return part.reduce((a, b) => a + b, 0) / (part.length || 1);
    });
    const max = Math.max(...v, 0.01);
    return v.map((x) => x / max);
  }, [peaks]);
  return (
    <div className="song-bars" aria-hidden="true">
      {bars.map((h, i) => <i key={i} className={h > 0.8 ? 'loud' : ''} style={{ height: `${Math.max(14, h * 100)}%` }} />)}
    </div>
  );
}

export function SongCard({ song, inSet }: { song: Song; inSet: boolean }) {
  return (
    <article className="song-card" data-tone={TONES[[...song.id].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length]}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="tag">{sourceLabel(song)}</span>
        <span className="muted">{fmtTime(song.duration)}</span>
      </div>
      <h3><a href={`#/song/${song.id}`}>{song.title}</a></h3>
      <div className="row" style={{ gap: 6 }}>
        <span className="fact solid">{songKey(song)}</span>
        <span className="fact">{Math.round(song.analysis.bpm)} BPM</span>
        <span className="fact">{tuningOf(song.tuning).name}</span>
      </div>
      <Bars peaks={song.analysis.peaks} />
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 'auto' }}>
        {song.stems ? <span className="fact accent">4 tracks ready</span> : <span className="fact dashed">Not split yet</span>}
        <button type="button" className={`pill ${inSet ? 'is-on' : 'line'}`} aria-pressed={inSet} aria-label={`${inSet ? 'Remove' : 'Add'} ${song.title} ${inSet ? 'from' : 'to'} setlist`} onClick={() => toggleInSetlist(song.id)}>
          {inSet ? 'In setlist' : 'Add to set'}
        </button>
      </div>
    </article>
  );
}
