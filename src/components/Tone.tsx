import { useMemo } from 'react';
import type { AudioEngine } from '../lib/audio/engine';
import { PEDALS, suggestChain } from '../lib/fx/pedals';
import type { Report } from '../lib/mix/report';
import { fmtTime } from '../lib/music/theory';
import { loadBoard } from '../lib/store/board';
import type { Song } from '../lib/types';
import { navigate } from '../router';
import { Icon } from './Icon';

const word = (d: number) => (d < 0.27 ? 'Clean' : d < 0.45 ? 'Edge of breakup' : d < 0.58 ? 'Overdriven' : d < 0.82 ? 'Distorted' : 'Fuzz');

export function Tone({ song, report, engine, sectionIdx }: { song: Song; report: Report; engine: AudioEngine; sectionIdx: number }) {
  const t = report.tone;
  const secs = song.analysis.sections;
  const mixed = report.toneFrom === 'mix';
  // In a full mix, drums, bass and voice blur the reading, so nothing counts as likely there.
  const chain = useMemo(() => suggestChain(mixed && t.reverb && t.reverb.seconds > 3 ? { ...t, reverb: null } : t).map((c) => (mixed ? { ...c, sure: 'possible' as const } : c)), [t, mixed]);
  const played = t.sections.filter((x): x is number => x != null);
  const jump = played.length > 1 && Math.max(...played) - Math.min(...played) > 0.2;
  const open = () => {
    loadBoard(chain.map((c) => c.pedal), `Tone from ${song.title}`);
    navigate('#/pedals');
  };
  const rows: [string, string, number, string][] = [
    ['Drive', word(t.drive), t.drive, `${Math.round(t.drive * 10)} of 10`],
    ['Brightness', t.bright < 900 ? 'Dark and round' : t.bright < 1700 ? 'Balanced' : 'Bright and cutting', Math.min(1, t.bright / 3200), `centred on ${Math.round(t.bright / 50) * 50} Hz`],
    ['Evenness', t.squash > 0.7 ? 'Compressed' : t.squash > 0.45 ? 'Some control' : 'Open and dynamic', t.squash, ''],
    ['Width', t.width < 0.1 ? 'One guitar in one place' : t.width < 0.4 ? 'Some spread' : 'Wide, often two takes', t.width, ''],
  ];
  if (t.active < 0.05) return <div className="callout">There isn't enough guitar in this song to read its tone.</div>;
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="row between">
        <div>
          <h2 className="card-title">Guitar tone and effects</h2>
          <p className="card-sub">Estimated from the sound {report.toneFrom === 'guitar' ? 'of the guitar and keys track' : 'of the full mix. Split the tracks for a much better reading'}</p>
        </div>
        <button type="button" className="pill accent lg" onClick={open} disabled={!chain.length}><Icon name="knobs" /> Open on my pedalboard</button>
      </div>

      <div>
        <h3 className="eyebrow">Likely signal chain</h3>
        {chain.length ? (
          <div className="flow" style={{ gap: 8 }}>
            <span className="fact">Guitar</span>
            {chain.map(({ pedal, why, sure }) => {
              const d = PEDALS[pedal.kind];
              return (
                <div key={pedal.uid} className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  <Icon name="arrowRight" size={16} />
                  <div className="preset" style={{ borderTop: `4px solid ${d.color}`, maxWidth: 220 }}>
                    <strong style={{ fontWeight: 500 }}>{d.name} <span className={`chip ${sure === 'likely' ? 'ok' : ''}`}>{sure}</span></strong>
                    <span className="note">{why}.</span>
                    <span className="note">{d.knobs.slice(0, 3).map((k) => `${k.label} ${k.show(pedal.v[k.id])}`).join(' · ')}</span>
                  </div>
                </div>
              );
            })}
            <Icon name="arrowRight" size={16} /><span className="fact">Amp</span>
          </div>
        ) : <p className="muted">No effects stand out. A clean amp and a light touch will get you close.</p>}
      </div>

      <div>
        {rows.map(([name, say, v, more]) => (
          <div className="tone-row" key={name}><span className="muted">{name}</span><span className="bar-track"><span className="bar-fill" style={{ width: `${Math.max(3, v * 100)}%` }} /></span><span style={{ textAlign: 'right' }}>{say}{more && <span className="muted">, {more}</span>}</span></div>
        ))}
      </div>

      {played.length > 0 && t.sections.length === secs.length && (
        <div>
          <h3 className="eyebrow">Drive through the song</h3>
          <div className="drive-map">
            {secs.map((s, i) => (
              <div key={i} role="button" tabIndex={0} title={`${s.label}, ${fmtTime(s.start)}: ${t.sections[i] == null ? 'guitar rests' : word(t.sections[i]!)}`} aria-label={`${s.label}: ${t.sections[i] == null ? 'guitar rests' : word(t.sections[i]!)}`}
                onClick={() => engine.seek(s.start + 0.01)} onKeyDown={(e) => e.key === 'Enter' && engine.seek(s.start + 0.01)}
                style={{ flex: `${s.end - s.start} 1 0`, height: `${(t.sections[i] ?? 0) * 100}%`, opacity: i === sectionIdx ? 1 : 0.55, cursor: 'pointer' }} />
            ))}
          </div>
          <div className="row" style={{ gap: 3, flexWrap: 'nowrap', marginTop: 6 }}>{secs.map((s, i) => <span key={i} className="note" style={{ flex: `${s.end - s.start} 1 0`, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', minWidth: 0 }}>{s.label}</span>)}</div>
          {jump && <p className="note">The drive changes between parts, so a pedal is probably switched on for the louder ones.</p>}
        </div>
      )}
      <p className="note" style={{ margin: 0 }}>Sound alone can't show the exact brand or model. For gear that artists have confirmed, see <a href="#/gear">Gear</a>.</p>
    </div>
  );
}
