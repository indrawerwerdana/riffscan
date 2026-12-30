import { useMemo } from 'react';
import type { AudioEngine } from '../lib/audio/engine';
import { numeral, readForm, role } from '../lib/music/form';
import { chordLabel, fmtTime, keyLabel } from '../lib/music/theory';
import { barelyThere } from '../lib/mix/analyze';
import { STEM_NAMES, type Song } from '../lib/types';
import { Icon } from './Icon';
import { STEM_LOOK } from './Tracks';

const TONES = ['orange', 'violet', 'pink', 'blue', 'white'];
const ROLE = { home: 'home', away: 'moving', tension: 'tension', borrowed: 'borrowed' };

export function Structure({ song, engine, sectionIdx, transpose, flats, loud }: { loud?: Record<string, { lufs: number }>; song: Song; engine: AudioEngine; sectionIdx: number; transpose: number; flats: boolean }) {
  const a = song.analysis;
  const { parts, map } = useMemo(() => readForm(song), [song]);
  const letters = [...new Set(parts.map((p) => p.letter))];
  const tone = (l: string) => TONES[letters.indexOf(l) % TONES.length];
  // The repeating part with the most energy is usually the chorus.
  const hook = [...new Set(parts.filter((p) => p.same != null).map((p) => p.letter))]
    .map((l) => ({ l, e: Math.max(...parts.filter((p) => p.letter === l).map((p) => p.energy)) }))
    .sort((x, y) => y.e - x.e)[0]?.l;
  const loop = (s: { start: number; end: number }) => { engine.setLoop({ start: s.start, end: s.end }); engine.seek(s.start); engine.play().catch(() => {}); };
  const first = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.same == null);
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row between">
        <div>
          <h2 className="card-title">Song form</h2>
          <p className="card-sub">{map} · {keyLabel(a.key, transpose)} · {Math.round(a.bpm)} BPM</p>
        </div>
        {hook && <span className="chip">{parts.find((p) => p.letter === hook)!.label} is probably the hook: it repeats and is the loudest</span>}
      </div>
      <div className="form" role="group" aria-label="Song form">
        {parts.map((p, i) => (
          <button key={i} type="button" data-tone={tone(p.letter)} className={i === sectionIdx ? 'on' : ''} style={{ flex: `${Math.max(1, p.end - p.start)} 1 0` }} onClick={() => engine.seek(p.start + 0.01)} title={`${p.label}, ${fmtTime(p.start)}`}>
            <span>{p.label}</span><small>{p.bars} bars</small>
          </button>
        ))}
      </div>
      <div>
        {first.map(({ p, i }) => {
          const now = parts[sectionIdx]?.letter === p.letter;
          const times = parts.filter((x) => x.letter === p.letter);
          return (
            <div key={i} className={`part ${now ? 'on' : ''}`} data-tone={tone(p.letter)}>
              <div>
                <button type="button" className="part-name" onClick={() => loop(p)} title="Loop this part"><Icon name="loop" size={16} />{p.label}</button>
                <p className="note" style={{ margin: '4px 0 0' }}>{p.bars} bars{p.repeats > 1 ? `, a ${p.cycle.length}-bar loop × ${p.repeats}` : ''}<br />{times.length > 1 ? `Comes ${times.length} times: ${times.map((x) => fmtTime(x.start)).join(', ')}` : `At ${fmtTime(p.start)}`}</p>
              </div>
              <div>
                <div className="numerals">
                  {p.cycle.flatMap((b, k) => b.chords.map((c, j) => (
                    <span key={`${k}-${j}`} className={`numeral ${c.root >= 0 ? role(c, a.key) : ''}`}>
                      <b>{numeral(c, a.key)}</b><small>{c.root < 0 ? 'rest' : `${chordLabel(c, transpose, flats)} · ${ROLE[role(c, a.key)]}`}</small>
                    </span>
                  )))}
                </div>
                {p.named && <p className="note" style={{ margin: '10px 0 0' }}>{p.named}.</p>}
              </div>
              <div className="mix-bars" aria-label="How full this part is">
                <div><span>Energy</span><span className="bar-track"><span className="bar-fill" style={{ width: `${p.energy * 100}%`, background: 'var(--strong)' }} /></span></div>
                {p.stems && STEM_NAMES.filter((n) => !loud || !barelyThere(loud, n)).map((n) => (
                  <div key={n} data-tone={STEM_LOOK[n].tone}><span>{n === 'other' ? 'Guitar' : STEM_LOOK[n].label}</span><span className="bar-track"><span className="bar-fill" style={{ width: `${p.stems![n] * 100}%` }} /></span></div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <p className="note" style={{ margin: 0 }}>Numerals show each chord's place in the key, so you can move the song anywhere. “Home” feels settled, “tension” wants to go home, “borrowed” comes from outside the key.{song.stems ? '' : ' Split the tracks to see which instruments play in each part.'}</p>
    </div>
  );
}
