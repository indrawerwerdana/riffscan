import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { songKey } from '../components/SongCard';
import { JobNotice } from '../components/Views';
import { useEngine, useEngineFor, type AudioEngine } from '../lib/audio/engine';
import { ensureJobs, runNotes, useJobs } from '../lib/jobs';
import { partTab, playGroups, type Part, type PlayGroup } from '../lib/music/parts';
import { getBars } from '../lib/music/structure';
import { fmtTime, midiToName } from '../lib/music/theory';
import { stringNames, tuningOf } from '../lib/music/tunings';
import { micError, openMic, type Mic } from '../lib/practice/mic';
import { Take, type NoteState, type Strictness, type Summary } from '../lib/practice/score';
import { getAudio, getStems, useLibrary, useSong } from '../lib/store/library';
import { updateSettings, useSettings } from '../lib/store/settings';
import type { Song } from '../lib/types';

export function PracticePicker() {
  const lib = useLibrary();
  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-title">Play-along</h1>
          <p className="page-sub">Pick a song. Riffscan listens to you play and scores every note.</p>
        </div>
      </header>
      {!lib ? (
        <div className="empty">Loading…</div>
      ) : !lib.length ? (
        <div className="card empty">
          <p>You need a song to play along with.</p>
          <a className="pill accent lg" href="#/">Scan a song</a>
        </div>
      ) : (
        <ul className="pick-list">
          {lib.map((s) => (
            <li key={s.id}>
              <a href={`#/practice/${s.id}`}>
                <strong>{s.title}</strong>
                <span className="muted">{songKey(s)} · {Math.round(s.analysis.bpm)} BPM · {fmtTime(s.duration)}</span>
                <span className={`fact ${s.stemNotes ? 'accent' : s.notes ? '' : 'dashed'}`}>{s.stemNotes ? 'Clean notes from stems' : s.notes ? 'Ready' : 'Needs notes'}</span>
                <Icon name="chevronRight" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type Mode = 'ready' | 'count' | 'live' | 'results';
const SPEEDS = [1, 0.75, 0.5];
const PARTS: [Part, string][] = [['bass', 'Bass line'], ['guitar', 'Guitar riff']];

export function Practice({ id }: { id: string }) {
  const song = useSong(id);
  const [blob, setBlob] = useState<Blob | null | undefined>(undefined);
  useEffect(() => {
    getAudio(id).then((b) => setBlob(b ?? null));
    ensureJobs(id);
  }, [id]);
  const engine = useEngineFor(blob);
  if (song === undefined || blob === undefined) return <div className="empty">Loading…</div>;
  if (!song) return <div className="empty"><p>This song isn't in your songbook.</p><a className="pill" href="#/practice">Pick another song</a></div>;
  if (!engine) return <div className="empty">{blob === null ? 'The audio for this song is missing.' : 'Preparing audio…'}</div>;
  return <Session song={song} engine={engine} />;
}

function Session({ song, engine }: { song: Song; engine: AudioEngine }) {
  useEngine(engine);
  const settings = useSettings();
  const jobs = useJobs(song.id);
  const a = song.analysis;
  const shift = song.chartOnly ? 0 : song.transpose ?? 0;
  const bars = useMemo(() => getBars(a), [a]);
  const [part, setPart] = useState<Part>('bass');
  const [speed, setSpeed] = useState(1);
  const [strict, setStrict] = useState<Strictness>('forgiving');
  const [count, setCount] = useState(true);
  const [solo, setSolo] = useState(true); // mute the original of the part being played
  const [mode, setMode] = useState<Mode>('ready');
  const [beat, setBeat] = useState(0);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<Summary | null>(null);
  const [heard, setHeard] = useState<{ midi: number | null; level: number }>({ midi: null, level: 0 });
  const [calibrating, setCalibrating] = useState('');

  const tab = useMemo(() => partTab(song, bars, part, shift), [song.notes, song.stemNotes, song.tuning, bars, part, shift]);
  const groups = useMemo(() => (tab ? playGroups(song, tab) : []), [tab, a]);
  const strings = tuningOf(song.tuning)[part];
  const take = useRef<Take | null>(null);
  const live = useRef<{ mic?: Mic; cancel?: () => void; last: number; on: boolean }>({ last: 0, on: false });

  useEffect(() => {
    engine.beats = a.beats;
    engine.downbeat = a.downbeat;
    engine.setPitch(shift);
  }, [engine, a, shift]);
  const stemsKey = song.stems?.createdAt;
  useEffect(() => {
    let alive = true;
    if (stemsKey) getStems(song.id).then((b) => alive && b && engine.setStems(b));
    return () => {
      alive = false;
    };
  }, [engine, stemsKey, song.id]);

  const release = () => {
    const l = live.current;
    l.on = false;
    l.cancel?.();
    l.mic?.stop();
    l.mic = l.cancel = undefined;
  };
  useEffect(() => release, []);

  const finish = () => {
    release();
    engine.pause();
    setHeard({ midi: null, level: 0 });
    const s = take.current?.summary() ?? null;
    if (s?.judged) {
      setResult(s);
      setMode('results');
    } else setMode('ready');
  };

  /** Seconds from a struck string to its microphone sample, beyond what the browser already reports. */
  const lag = () => {
    const out = engine.context.outputLatency || engine.context.baseLatency || 0;
    return settings.micDelayMs == null ? 0.02 : settings.micDelayMs / 1000 - out;
  };

  const start = async (opts?: { section?: number; rate?: number }) => {
    setErr('');
    release();
    const rate = opts?.rate ?? speed;
    setSpeed(rate);
    const sec = opts?.section != null ? a.sections[opts.section] : null;
    engine.pause();
    engine.setLoop(sec ? { start: sec.start, end: sec.end } : null);
    engine.setRate(rate);
    const from = sec ? sec.start : 0;
    engine.seek(from);
    if (engine.stems) for (const s of engine.stems) engine.setStem(s.name, { muted: solo && s.name === (part === 'bass' ? 'bass' : 'other'), solo: false });

    const tk = new Take(groups, strict, rate);
    tk.startAt(from);
    take.current = tk;
    const l = live.current;
    l.last = from;
    try {
      const delay = lag();
      l.mic = await openMic(engine.context, settings.a4, {
        reading: (r) => {
          setHeard({ midi: r.midi, level: r.level });
          if (!l.on || !engine.playing) return;
          const at = engine.heardAt(r.t - delay);
          if (at < l.last - 0.5) tk.startAt(at); // looped back
          l.last = at;
          if (r.midi != null) tk.hear(at, r.midi);
          tk.advance(at);
        },
        note: (n) => {
          if (l.on && engine.playing) tk.note(engine.heardAt(n.t - delay), n.midi);
        },
      });
    } catch (e) {
      setErr(micError(e));
      setMode('ready');
      return;
    }
    if (count) {
      setMode('count');
      setBeat(0);
      const c = engine.countIn(2, (n) => setBeat(n + 1));
      l.cancel = c.cancel;
      if (!(await c.done)) return;
    }
    setMode('live');
    l.on = true;
    engine.onEnded = finish;
    await engine.play().catch((e) => setErr(String(e?.message ?? e)));
  };

  const calibrate = async () => {
    setErr('');
    const ctx = engine.context;
    const hits: number[] = [];
    let mic: Mic | undefined;
    try {
      mic = await openMic(ctx, settings.a4, { attack: (t) => hits.push(t) });
      const gap = 0.7, n = 10, t0 = ctx.currentTime + 0.6;
      for (let i = 0; i < n; i++) engine.click(i % 4 === 0, t0 + i * gap);
      for (let i = 0; i < n; i++) {
        await new Promise((r) => setTimeout(r, Math.max(0, (t0 + i * gap - ctx.currentTime) * 1000)));
        setCalibrating(`Click ${i + 1} of ${n}`);
      }
      await new Promise((r) => setTimeout(r, 500));
      const off = Array.from({ length: n }, (_, i) => hits.map((h) => h - (t0 + i * gap)).filter((d) => d > -0.1 && d < 0.35).sort((x, y) => Math.abs(x) - Math.abs(y))[0]).filter((d) => d != null).sort((x, y) => x - y);
      if (off.length < 5) setErr("I couldn't hear enough hits. Turn your speaker up, or pluck a muted string on every click.");
      else updateSettings({ micDelayMs: Math.round(off[off.length >> 1] * 1000) });
    } catch (e) {
      setErr(micError(e));
    } finally {
      mic?.stop();
      setCalibrating('');
    }
  };

  const busy = mode === 'count' || mode === 'live';
  const partName = PARTS.find(([p]) => p === part)![1];
  const now = engine.time;
  const si = Math.max(0, a.sections.findIndex((s) => now >= s.start && now < s.end));
  const states = busy ? take.current?.states : undefined;
  const target = groups.find((g, i) => (states ? states[i] === 'next' : true) && g.t > now - 0.15);

  return (
    <>
      <header className="page-head player-head">
        <a className="pill back lg" href={`#/song/${song.id}`}><Icon name="chevronLeft" /> <span className="cut">{song.title}</span></a>
        <div className="player-title">
          <h1 className="page-title">Play-along</h1>
          <p className="page-sub">{mode === 'results' ? 'Finished · ' : ''}{partName} · {speed * 100}% speed{engine.loop ? ` · looping ${a.sections.find((s) => Math.abs(s.start - engine.loop!.start) < 0.01)?.label ?? 'a part'}` : ''}</p>
        </div>
        <div className="head-actions">
          {busy ? (
            <button type="button" className="pill light xl" onClick={finish}><Icon name="stop" size={16} /> {mode === 'count' ? 'Cancel' : 'Stop and score'}</button>
          ) : (
            <button type="button" className="pill accent xl" disabled={!groups.length || !!calibrating} onClick={() => start()}><Icon name="mic" /> {mode === 'results' ? 'Try again' : 'Start playing'}</button>
          )}
        </div>
      </header>
      {err && <p className="callout error" role="alert">{err}</p>}

      <div className="player">
        <div className="player-main">
          {mode === 'results' && result ? (
            <Results s={result} song={song} speed={speed} onLoop={(section) => start({ section, rate: speed === 1 ? 0.75 : speed })} />
          ) : !tab ? (
            <section className="card">
              <h2 className="card-title" style={{ marginBottom: 6 }}>First, find the notes</h2>
              <p className="muted" style={{ marginTop: 0 }}>Riffscan needs the song's bass and guitar notes before it can score you. This runs on your device and takes about a minute.</p>
              <JobNotice job={jobs.notes} what="notes" onRun={() => runNotes(song.id)} />
            </section>
          ) : (
            <>
              <section className="card" aria-labelledby="hw-t">
                <div className="card-head">
                  <h2 className="card-title" id="hw-t">{partName} · {a.sections[si]?.label}</h2>
                  <div className="tools">
                    <span className={`fact ${busy ? 'solid' : ''}`} role="status">
                      <span className="dot" style={{ color: busy ? 'var(--accent)' : 'var(--line-2)' }} /> {mode === 'count' ? `Count-in ${Math.max(1, beat)} of 8` : mode === 'live' ? 'Listening' : 'Ready'}
                    </span>
                  </div>
                </div>
                {groups.length ? (
                  <Highway groups={groups} states={states} strings={strings} now={now} bars={bars} count={mode === 'count' ? ((Math.max(1, beat) - 1) % 4) + 1 : 0} />
                ) : (
                  <p className="empty">No {part === 'bass' ? 'bass' : 'guitar'} notes were found in this song. Try the other part.</p>
                )}
                <div className="legend">
                  <span><i className="hit" />Hit</span>
                  <span><i className="off" />Right note, off the beat</span>
                  <span><i className="miss" />Missed</span>
                  <span><i className="next" />Coming up</span>
                </div>
              </section>
              <Readout heard={heard} on={busy} target={target} />
            </>
          )}
        </div>

        <aside className="card player-side setup" aria-label="Practice setup">
          <h2 className="card-title">Practice setup</h2>
          <fieldset disabled={busy || !!calibrating}>
            <legend>Part to play</legend>
            <div className="row" style={{ gap: 8 }}>
              {PARTS.map(([p, l]) => <button key={p} type="button" className={`pill ${part === p ? 'is-on' : 'line'}`} aria-pressed={part === p} onClick={() => { setPart(p); setMode('ready'); }}>{l}</button>)}
            </div>
            <p className="note">
              {song.stemNotes ? 'Scored from the separate track.' : 'Scored from the full mix. Split the song into tracks first for more reliable notes.'} Chords are checked by their lowest note.
            </p>
          </fieldset>
          <fieldset disabled={busy || !!calibrating}>
            <legend>Speed</legend>
            <div className="row" style={{ gap: 8 }}>
              {SPEEDS.map((s) => <button key={s} type="button" className={`pill ${speed === s ? 'is-on' : 'line'}`} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s * 100}%</button>)}
            </div>
          </fieldset>
          <fieldset disabled={busy || !!calibrating}>
            <legend>How strict</legend>
            <div className="seg wide">
              {(['forgiving', 'strict'] as const).map((s) => <button key={s} type="button" aria-pressed={strict === s} onClick={() => setStrict(s)}>{s === 'forgiving' ? 'Forgiving' : 'Strict'}</button>)}
            </div>
            <p className="note">{strict === 'forgiving' ? 'Any octave counts, and small timing slips are fine.' : 'Exact octave, tight timing.'}</p>
          </fieldset>
          <Switch label="Count-in" hint="Two bars of click before the song" on={count} set={setCount} disabled={busy} />
          {song.stems && <Switch label={part === 'bass' ? 'Mute the original bass' : 'Mute the original guitar'} hint="You are the band now. Also mutes keys on guitar." on={solo} set={setSolo} disabled={busy} short={part === 'bass'} />}
          <div className="inset-card">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>Microphone</strong>
              <span className="chip dark">{busy ? 'Listening' : settings.micDelayMs == null ? 'Not calibrated' : `Calibrated · ${settings.micDelayMs} ms`}</span>
            </div>
            <p>Audio is analysed on this device and never uploaded. Wear headphones so the song doesn't leak into the mic.</p>
            <button type="button" className="pill line" disabled={busy || !!calibrating} onClick={calibrate}>{calibrating || 'Calibrate latency'}</button>
            <p className="note">{calibrating ? 'Pluck a muted string on every click, or let the mic hear the speaker.' : 'Do this once per device if you score “late” when it feels right.'}</p>
          </div>
        </aside>
      </div>
    </>
  );
}

function Switch({ label, hint, on, set, disabled, short }: { label: string; hint: string; on: boolean; set: (v: boolean) => void; disabled: boolean; short?: boolean }) {
  return (
    <div className="switch-row">
      <div>
        <div style={{ fontSize: 16, fontWeight: 500 }}>{label}</div>
        <div className="muted" style={{ fontSize: 14 }}>{short ? hint.split('.')[0] + '.' : hint}</div>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" disabled={disabled} onClick={() => set(!on)}><span /></button>
    </div>
  );
}

const PAST = 1.6; // seconds of song to the left of "now"
const AHEAD = 2.6;
const SAY: Record<NoteState, string> = { hit: 'hit', off: 'right note, off the beat', miss: 'missed', next: 'coming up', skip: 'not played' };

function Highway({ groups, states, strings, now, bars, count }: { groups: PlayGroup[]; states?: NoteState[]; strings: number[]; now: number; bars: { start: number; index: number }[]; count: number }) {
  const span = PAST + AHEAD;
  const x = (t: number) => ((t - now + PAST) / span) * 100;
  const names = stringNames(strings);
  const last = strings.length - 1;
  return (
    <div className="highway" style={{ '--lanes': strings.length } as React.CSSProperties}>
      {[...names].reverse().map((n, i) => <span key={i} className="lane-name" style={{ top: `calc(${i} * var(--lane-h))` }}>{n}</span>)}
      <div className="lanes">
        {names.map((_, i) => <i key={i} className="lane-line" style={{ top: `calc(${i + 0.5} * var(--lane-h) - 1px)` }} />)}
        {bars.filter((b) => b.start > now - PAST && b.start < now + AHEAD).map((b) => <i key={b.index} className="bar-line" style={{ left: `${x(b.start)}%` }} />)}
        {groups.map((g, gi) => {
          if (g.t + g.d < now - PAST - 0.3 || g.t > now + AHEAD) return null;
          const s = states?.[gi] ?? 'next';
          const gap = (groups[gi + 1]?.t ?? Infinity) - g.t;
          const w = (Math.max(0.16, Math.min(g.d, gap - 0.04)) / span) * 100;
          return g.notes.map((n, k) => (
            <div key={`${gi}-${k}`} className={`hw-note ${s}`} aria-label={k ? undefined : `Fret ${n.fret}, ${SAY[s]}`} style={{ left: `${x(g.t)}%`, width: `${w}%`, top: `calc(${last - n.string} * var(--lane-h) + (var(--lane-h) - 36px) / 2)` }}>{n.fret}</div>
          ));
        })}
        <i className="now-line" style={{ left: `${(PAST / span) * 100}%` }} />
        <span className="now-tag" style={{ left: `${(PAST / span) * 100}%` }}>now</span>
        {count > 0 && <div className="count" aria-live="assertive">{count}</div>}
      </div>
    </div>
  );
}

function Readout({ heard, on, target }: { heard: { midi: number | null; level: number }; on: boolean; target?: PlayGroup }) {
  // Hold the last note for a moment so the display can be read.
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (heard.midi != null) return setShown(heard.midi);
    const t = setTimeout(() => setShown(null), 500);
    return () => clearTimeout(t);
  }, [heard]);
  const cents = shown == null ? 0 : Math.round((shown - Math.round(shown)) * 100);
  const word = shown == null ? (on ? 'Waiting for a note' : 'Starts when you play') : Math.abs(cents) <= 12 ? 'In tune' : cents < 0 ? 'Flat' : 'Sharp';
  return (
    <section className="readout" aria-label="Live readout">
      <div className="card dark">
        <div className="eyebrow dim">You are playing</div>
        <div className={`heard ${shown == null ? 'idle' : ''}`}>{shown == null ? 'Nothing yet' : midiToName(Math.round(shown), true)}</div>
        <div className="dim">{target ? `Next note: ${midiToName(target.midi, true)}` : 'No notes right now'}</div>
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 className="card-title">Pitch</h2>
          <span className={`fact ${shown != null && Math.abs(cents) <= 12 ? 'accent' : ''}`}>{word}{shown == null ? '' : ` · ${cents > 0 ? '+' : cents < 0 ? '−' : ''}${Math.abs(cents)} cents`}</span>
        </div>
        <div className="pitch" aria-hidden="true">
          <i className="zone" />
          {shown != null && <i className="needle" style={{ left: `${50 + cents}%` }} />}
        </div>
        <div className="row muted" style={{ justifyContent: 'space-between', fontSize: 13 }}><span>−50 flat</span><span>in tune</span><span>sharp +50</span></div>
        <div className="row" style={{ flexWrap: 'nowrap', marginTop: 10 }}>
          <span className="muted" style={{ fontSize: 14, flex: 'none' }}>Mic level</span>
          <div className="hatch-track" style={{ flex: 1 }}><i style={{ width: `${heard.level * 100}%` }} /></div>
        </div>
      </div>
    </section>
  );
}

function Results({ s, song, speed, onLoop }: { s: Summary; song: Song; speed: number; onLoop: (section: number) => void }) {
  const secs = song.analysis.sections;
  const twice = (label: string) => secs.filter((x) => x.label === label).length > 1;
  const name = (i: number) => (twice(secs[i]?.label) ? `${secs[i].label} · ${fmtTime(secs[i].start)}` : secs[i]?.label ?? 'Song');
  const lead = s.score >= 90 ? 'Great take.' : s.score >= 75 ? 'Solid take.' : s.score >= 50 ? 'Getting there.' : 'Tough one.';
  const tail = s.weakest != null ? ` ${name(s.weakest)} is where it slips.` : s.score >= 90 ? ' Try it faster or stricter.' : s.score < 50 ? ' Slow it down and go again.' : '';
  const C = 2 * Math.PI * 68;
  return (
    <>
      <section className="card dark score" aria-labelledby="sc-t">
        <div className="ring">
          <svg width="168" height="168" viewBox="0 0 168 168" aria-hidden="true">
            <circle cx="84" cy="84" r="68" fill="none" stroke="var(--card-hi)" strokeWidth="16" />
            {s.score > 0 && <circle cx="84" cy="84" r="68" fill="none" stroke="var(--accent)" strokeWidth="16" strokeLinecap="round" strokeDasharray={`${(C * s.score) / 100} ${C}`} transform="rotate(-90 84 84)" />}
          </svg>
          <div><strong>{s.score}</strong><span className="dim">out of 100</span></div>
        </div>
        <div style={{ flex: '1 1 280px' }}>
          <div className="eyebrow accent-text">Your take · {s.judged} notes</div>
          <h2 id="sc-t">{lead}{tail}</h2>
          <div className="row" style={{ gap: 8 }}>
            <span className="stat">Right notes <strong>{s.right}%</strong></span>
            <span className="stat">On the beat <strong>{s.right ? `${s.onBeat}%` : '—'}</strong></span>
            <span className="stat">Timing <strong>{s.lean === 'steady' ? 'steady' : `a little ${s.lean}, ${Math.abs(s.leanMs)} ms`}</strong></span>
          </div>
        </div>
      </section>
      <section className="card" aria-labelledby="bs-t">
        <h2 className="card-title" id="bs-t" style={{ marginBottom: 16 }}>By section</h2>
        <div className="steps" style={{ gap: 16 }}>
          {s.sections.map((x) => (
            <div key={x.section} className="sec-row">
              <span className="n">{name(x.section)}</span>
              <div className="hatch-track tall"><i style={{ width: `${x.pct}%` }} /></div>
              <span className="p">{x.pct}%</span>
              {x.section === s.weakest && <button type="button" className="pill light" onClick={() => onLoop(x.section)}>Loop this at {(speed === 1 ? 0.75 : speed) * 100}%</button>}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
