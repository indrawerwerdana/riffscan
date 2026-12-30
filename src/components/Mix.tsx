import { useMemo } from 'react';
import type { AudioEngine } from '../lib/audio/engine';
import { BANDS, TARGET, barelyThere, versusTarget } from '../lib/mix/analyze';
import { recipe } from '../lib/mix/recipe';
import type { Report } from '../lib/mix/report';
import { fmtTime } from '../lib/music/theory';
import { STEM_NAMES, type Song } from '../lib/types';
import { STEM_LOOK } from './Tracks';

const hz = (f: number) => (f < 1000 ? `${Math.round(f / 10) * 10} Hz` : `${(f / 1000).toFixed(1)} kHz`);
const db = (v: number, d = 1) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;

function Spectrum({ bands }: { bands: number[] }) {
  // Drawn narrower on a phone, so the labels stay readable instead of shrinking with the chart.
  const small = window.innerWidth < 720;
  const W = small ? 380 : 900, H = small ? 200 : 230, L = 34, B = 24;
  const x = (f: number) => L + ((Math.log2(f) - Math.log2(25)) / (Math.log2(20480) - Math.log2(25))) * (W - L - 8);
  const y = (v: number) => 8 + (-Math.max(-54, Math.min(6, v)) + 6) / 60 * (H - B - 8);
  const diff = versusTarget(bands);
  const off = bands[12] - TARGET[12] - diff[12]; // lines the target up with this song
  const line = (v: number[]) => v.map((p, i) => `${i ? 'L' : 'M'}${x(BANDS[i]).toFixed(1)} ${y(p).toFixed(1)}`).join(' ');
  const t = TARGET.map((v) => v + off);
  const area = `${line(t.map((v) => v + 4))} ${[...BANDS].reverse().map((f, i) => `L${x(f).toFixed(1)} ${y(t[BANDS.length - 1 - i] - 4).toFixed(1)}`).join(' ')} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Tone balance of this song compared with a typical release">
      {[0, -20, -40].map((v) => <g key={v}><line x1={L} x2={W - 8} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{v}</text></g>)}
      {(small ? [50, 200, 1000, 5000] : [50, 100, 200, 500, 1000, 2000, 5000, 10000]).map((f) => <text key={f} x={x(f)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{f < 1000 ? f : `${f / 1000}k`}</text>)}
      <path d={area} fill="var(--track)" />
      <path d={line(bands)} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

export function Mix({ song, report, engine }: { song: Song; report: Report; engine: AudioEngine }) {
  const m = report.mix;
  const a = song.analysis;
  const steps = useMemo(() => recipe(report), [report]);
  const loudest = report.stems ? Math.max(...STEM_NAMES.map((n) => report.stems![n].lufs)) : 0;
  const top = Math.max(...m.curve), W = 1000;
  const cy = (v: number) => 74 - Math.max(0, (v - top + 24) / 24) * 66;
  const curve = m.curve.map((v, i) => `${i ? 'L' : 'M'}${((i + 0.5) / m.curve.length) * W} ${cy(v).toFixed(1)}`).join(' ');
  const turn = -14 - m.lufs;
  const gauges: [string, string, string, string][] = [
    ['Loudness', db(m.lufs), 'LUFS', m.lufs > -8 ? 'Very loud and dense' : m.lufs > -12 ? 'Modern, loud master' : m.lufs > -16 ? 'Close to streaming level' : 'Quiet, with room to move'],
    ['Highest peak', db(m.peak), 'dBTP', m.peak > -0.1 ? 'Over the limit, may crackle after conversion' : m.peak > -1 ? 'Hot. −1 is the safe ceiling' : 'Safe for streaming'],
    ['Loudness range', db(m.lra), 'LU', m.lra < 4 ? 'Same level all the way' : m.lra < 9 ? 'Some rise and fall' : 'Big quiet and loud parts'],
    ['Width', `${Math.round(m.width * 100)}`, '%', m.corr < 0.1 ? 'Very wide. Check it in mono' : m.width < 0.08 ? 'Almost mono' : 'Wide, and safe in mono'],
  ];
  return (
    <div className="stack" style={{ gap: 26 }}>
      <div>
        <h2 className="card-title">Mix and master readings</h2>
        <p className="card-sub">Measured from the {song.source.type === 'file' ? 'file' : 'recording'} you scanned, with the same loudness standard streaming services use</p>
      </div>
      <div className="gauges">
        {gauges.map(([name, v, unit, say]) => <div key={name}><div className="stat-label">{name}</div><div className="stat-big">{v} <small className="muted" style={{ fontSize: 14, letterSpacing: 0 }}>{unit}</small></div><div className="note">{say}</div></div>)}
      </div>
      <div>
        <h3 className="eyebrow">Loudness through the song</h3>
        <svg viewBox={`0 0 ${W} 80`} preserveAspectRatio="none" width="100%" height="80" style={{ cursor: 'pointer', display: 'block' }} role="img" aria-label={`Loudness over time, from ${db(Math.min(...m.curve), 0)} to ${db(top, 0)} LUFS`}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); engine.seek(((e.clientX - r.left) / r.width) * a.duration); }}>
          {a.sections.map((s, i) => i % 2 === 1 && <rect key={i} x={(s.start / a.duration) * W} width={((s.end - s.start) / a.duration) * W} y="0" height="80" fill="var(--card-hi)" />)}
          <path d={`${curve} L${W} 80 L0 80 Z`} fill="var(--accent-soft)" />
          <path d={curve} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          <line x1={(engine.time / a.duration) * W} x2={(engine.time / a.duration) * W} y1="0" y2="80" stroke="var(--mark)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
        <p className="note" style={{ margin: '8px 0 0' }}>Loudest moment around {fmtTime(m.curve.indexOf(top))}, at {db(m.shortMax)} LUFS. {Math.abs(turn) < 0.5 ? 'Spotify and YouTube would play it as it is.' : turn < 0 ? `Spotify and YouTube would turn it down by about ${db(-turn)} dB, so extra loudness is lost there.` : `It sits ${db(turn)} dB under the −14 LUFS level Spotify and YouTube aim for.`}</p>
      </div>
      <div>
        <h3 className="eyebrow">Tone balance</h3>
        <Spectrum bands={m.bands} />
        <p className="note" style={{ margin: '6px 0 0' }}>Green is this song. The grey band is a typical rock or pop release. It's a rule of thumb, not a target to hit.</p>
      </div>
      {report.stems ? (
        <div className="scroll-x">
          <h3 className="eyebrow">Each instrument in the mix</h3>
          <table className="stem-read" style={{ minWidth: 620 }}>
            <thead><tr><th>Track</th><th>Level</th><th>Place</th><th>Main range</th><th>Dynamics</th></tr></thead>
            <tbody>
              {STEM_NAMES.map((n) => {
                const r = report.stems![n];
                const silent = barelyThere(report.stems!, n);
                const w = Math.max(8, r.width * 90), c = 50 + r.pan * 45;
                return (
                  <tr key={n} data-tone={STEM_LOOK[n].tone}>
                    <td>{STEM_LOOK[n].label}</td>
                    {silent ? <td colSpan={4} className="muted">Hardly present in this song</td> : <>
                      <td>{r.lufs > loudest - 0.3 ? 'Loudest' : `${db(r.lufs - loudest)} dB`}</td>
                      <td>{r.width < 0.08 ? 'Centre' : r.width < 0.35 ? 'Slightly wide' : 'Wide'}{Math.abs(r.pan) > 0.2 ? r.pan < 0 ? ', leaning left' : ', leaning right' : ''}<div className="pan"><i style={{ left: `${Math.max(0, c - w / 2)}%`, width: `${Math.min(w, 100)}%` }} /></div></td>
                      <td>{hz(r.main[0])} to {hz(r.main[1])}</td>
                      <td>{r.crest < 11 ? 'Tightly controlled' : r.crest < 16 ? 'Controlled' : 'Punchy, open'}</td>
                    </>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="callout">Split the tracks to see the level, place and range of each instrument.</div>}
      <div>
        <h3 className="eyebrow">How to make a mix like this</h3>
        <div className="recipe">{steps.map((s, i) => <div key={s.title}><span className="no">{i + 1}</span><div><strong>{s.title}</strong><p className="muted" style={{ margin: '4px 0 0', maxWidth: '72ch' }}>{s.text}</p></div></div>)}</div>
      </div>
    </div>
  );
}
