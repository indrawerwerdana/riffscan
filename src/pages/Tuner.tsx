import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { openTunerMic, type TunerMic } from '../lib/audio/tunermic';
import { TUNINGS } from '../lib/dsp/yin';
import { noteName } from '../lib/music/theory';
import { micError } from '../lib/practice/mic';
import { updateSettings, useSettings } from '../lib/store/settings';

const GOOD = 4; // cents
const HOLD = 700; // ms in tune before a string counts as done

interface Shown {
  midi: number;
  live: boolean; // false while the last note is only being remembered
}

export function Tuner() {
  const s = useSettings();
  const [tuningId, setTuningId] = useState('guitar');
  const [on, setOn] = useState<'off' | 'opening' | 'on'>('off');
  const [err, setErr] = useState('');
  const [shown, setShown] = useState<Shown | null>(null);
  const [level, setLevel] = useState(0);
  const [silent, setSilent] = useState(false);
  const [locked, setLocked] = useState<number | null>(null); // string index, null = find it for me
  const [done, setDone] = useState<Set<number>>(new Set());
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState('');
  const tuning = TUNINGS.find((t) => t.id === tuningId)!;
  const strings = tuning.strings;

  const ctx = useRef<AudioContext | null>(null);
  const mic = useRef<TunerMic | null>(null);
  const run = useRef(0);
  const deaf = useRef(0); // ignore the mic until this time, while a reference note sounds
  const near = useRef<number[]>([]);
  near.current = locked != null && strings[locked] ? [strings[locked].midi] : strings.map((x) => x.midi);
  const lastHeard = useRef(0);
  const lastSound = useRef(0);
  const goodSince = useRef<{ i: number; t: number } | null>(null);

  const audio = () => {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!ctx.current || ctx.current.state === 'closed') ctx.current = new AC() as AudioContext;
    ctx.current.resume().catch(() => {});
    return ctx.current;
  };
  const stop = () => {
    run.current++;
    mic.current?.stop();
    mic.current = null;
    setOn('off');
    setShown(null);
    setLevel(0);
    setSilent(false);
  };
  useEffect(() => () => {
    run.current++;
    mic.current?.stop();
    ctx.current?.close().catch(() => {});
  }, []);
  useEffect(() => mic.current?.ear.setA4(s.a4), [s.a4]);

  const start = async (device = micId) => {
    const c = audio(); // inside the click
    mic.current?.stop();
    mic.current = null;
    const me = ++run.current;
    setErr('');
    setOn('opening');
    lastSound.current = performance.now();
    try {
      const m = await openTunerMic(c, s.a4, device, () => near.current, (h) => {
        const now = performance.now();
        if (now < deaf.current) return;
        setLevel(h.level);
        if (h.level > 0.08) lastSound.current = now;
        setSilent(now - lastSound.current > 4000);
        if (h.midi != null) {
          lastHeard.current = now;
          setShown({ midi: h.midi, live: true });
        } else {
          goodSince.current = null;
          const age = now - lastHeard.current;
          setShown((x) => (!x || age > 2500 ? null : age > 350 && x.live ? { ...x, live: false } : x));
        }
      }, () => {
        stop();
        setErr('The microphone was disconnected. Plug it back in and press Start.');
      });
      if (me !== run.current) return m.stop();
      mic.current = m;
      setOn('on');
      // Names are only readable once access is given.
      navigator.mediaDevices.enumerateDevices().then((d) => setMics(d.filter((x) => x.kind === 'audioinput' && x.deviceId && x.deviceId !== 'default'))).catch(() => {});
    } catch (e: any) {
      if (me !== run.current) return;
      setOn('off');
      setErr(micError(e));
    }
  };

  const playRef = (midi: number) => {
    const c = audio();
    const f = s.a4 * Math.pow(2, (midi - 69) / 12);
    const out = c.createGain();
    const t = c.currentTime + 0.02;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.35, t + 0.012);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 2);
    out.connect(c.destination);
    // A few overtones, so low strings are audible on small speakers.
    for (let h = 1; h <= 5; h++) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = f * h;
      g.gain.value = 0.5 / h;
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 2.1);
    }
    deaf.current = performance.now() + 2200;
    mic.current?.ear.reset();
    setShown(null);
  };

  // The string being tuned: the locked one, or the closest.
  const closest = shown && strings.length ? strings.reduce((b, x, i) => (Math.abs(x.midi - shown.midi) < Math.abs(strings[b].midi - shown.midi) ? i : b), 0) : null;
  const idx = locked ?? closest;
  const goal = idx != null && strings[idx] ? strings[idx].midi : shown ? Math.round(shown.midi) : null;
  const cents = shown && goal != null ? (shown.midi - goal) * 100 : 0;
  const off = Math.round(cents);
  const good = !!shown && Math.abs(cents) <= GOOD;

  useEffect(() => {
    if (!good || !shown?.live || idx == null) {
      goodSince.current = null;
      return;
    }
    const now = performance.now();
    if (goodSince.current?.i !== idx) goodSince.current = { i: idx, t: now };
    else if (now - goodSince.current.t > HOLD && !done.has(idx)) setDone(new Set(done).add(idx));
  }, [shown, good, idx, done]);

  const far = Math.abs(off) > 120;
  const say = on === 'opening' ? 'Opening the microphone…'
    : on === 'off' ? 'Press Start, then play one string'
    : !shown ? (silent ? 'No sound is coming in. Is the right microphone chosen?' : 'Play a string')
    : good ? 'In tune'
    : far ? `${Math.round(Math.abs(off) / 100)} semitones too ${off < 0 ? 'low. Keep tightening' : 'high. Loosen it'}`
    : off < 0 ? `${-off} cents low. Tighten a little` : `${off} cents high. Loosen a little`;
  const pos = (c: number) => `${50 + (Math.max(-50, Math.min(50, c)) / 50) * 47}%`;
  const note = shown ? noteName(good || goal == null ? goal! : Math.round(shown.midi), true) : <Icon name="mic" size={96} />;
  const pick = (id: string) => { setTuningId(id); setLocked(null); setDone(new Set()); };
  const allDone = strings.length > 0 && done.size === strings.length;

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-title">Tuner</h1>
          <p className="page-sub">Guitar, bass, ukulele and violin. Nothing you play is recorded.</p>
        </div>
        <div className="head-actions">
          <label htmlFor="tuning" className="sr-only">Tuning</label>
          <select id="tuning" className="input" style={{ width: 'auto' }} value={tuningId} onChange={(e) => pick(e.target.value)}>
            {TUNINGS.map((t) => <option key={t.id} value={t.id}>{t.name.replace(' · ', ', ')}</option>)}
          </select>
        </div>
      </header>
      <div className="tuner">
        <section className={`tuner-main ${!shown ? '' : good ? 'good' : off < 0 ? 'flat' : 'sharp'}`} aria-label="Pitch">
          <div className="tuner-note" style={{ opacity: !shown ? 0.25 : shown.live ? 1 : 0.5 }}>
            {note}<sup>{shown ? Math.floor((good ? goal! : Math.round(shown.midi)) / 12) - 1 : ''}</sup>
          </div>
          <div className="scale" aria-hidden="true">
            {Array.from({ length: 21 }, (_, i) => (i - 10) * 5).map((c) => <span key={c} className={`tick ${c === 0 ? 'zero' : c % 25 === 0 ? 'big' : ''}`} style={{ left: pos(c) }} />)}
            {shown && <span className="ptr" style={{ left: pos(cents), opacity: shown.live ? 1 : 0.4 }} />}
            <small style={{ left: pos(-50) }}>−50</small><small style={{ left: '50%' }}>0</small><small style={{ left: pos(50) }}>+50</small>
          </div>
          <p className="tuner-say" role="status">{allDone && !shown ? 'All strings are in tune' : say}</p>
          <p className="note" style={{ margin: 0, minHeight: 20 }}>{shown ? `${(s.a4 * Math.pow(2, (shown.midi - 69) / 12)).toFixed(1)} Hz` : ''}</p>
          {strings.length > 0 && (
            <div className="strings" role="group" aria-label="Strings">
              {strings.map((x, i) => (
                <button key={i} type="button" className={`string-btn ${done.has(i) ? 'done' : ''} ${shown && idx === i ? 'on' : ''}`} aria-pressed={locked === i} title="Hear this note and tune only this string"
                  aria-label={`${x.name}, string ${strings.length - i}${done.has(i) ? ', in tune' : ''}. Hear it and tune only this string.`}
                  onClick={() => { const next = locked === i ? null : i; setLocked(next); if (next != null) playRef(x.midi); }}>
                  {x.name}<small>{done.has(i) ? <Icon name="check" size={14} /> : strings.length - i}</small>
                </button>
              ))}
            </div>
          )}
          <div className="row" style={{ justifyContent: 'center' }}>
            {on === 'off'
              ? <button type="button" className="pill accent xl" onClick={() => start()}><Icon name="mic" size={20} /> Start tuner</button>
              : <button type="button" className="pill lg" onClick={stop}><Icon name="stop" /> Stop</button>}
            {done.size > 0 && <button type="button" className="pill ghost lg" onClick={() => setDone(new Set())}><Icon name="reset" /> Start over</button>}
          </div>
          {on === 'on' && <div className="level"><Icon name="mic" size={16} /><span className="meter" aria-hidden="true"><i style={{ width: `${level * 100}%` }} /></span></div>}
          {err && <p className="error" role="alert">{err}</p>}
        </section>
        <aside className="card stack" style={{ gap: 18 }}>
          <h2 className="card-title">Setup</h2>
          {mics.length > 1 && (
            <div className="field">
              <label htmlFor="mic">Microphone</label>
              <select id="mic" className="input" value={micId} onChange={(e) => { setMicId(e.target.value); start(e.target.value); }}>
                <option value="">System default</option>
                {mics.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Microphone'}</option>)}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="a4">Reference pitch, A4 in Hz</label>
            <input id="a4" className="input" type="number" min={415} max={466} step={1} value={s.a4} onChange={(e) => updateSettings({ a4: Math.max(415, Math.min(466, +e.target.value || 440)) })} />
          </div>
          <div className="stack" style={{ gap: 10 }}>
            <p className="note" style={{ margin: 0 }}>Play one string at a time and let it ring. The tuner finds the string by itself.</p>
            <p className="note" style={{ margin: 0 }}>Tap a string to hear its note. That also locks the tuner to it, which helps after a string change. Tap again to unlock.</p>
            <p className="note" style={{ margin: 0 }}>Finish by tightening up to the note, not down to it. The string holds its pitch better.</p>
          </div>
        </aside>
      </div>
    </>
  );
}
