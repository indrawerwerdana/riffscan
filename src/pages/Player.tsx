import { useEffect, useMemo, useState } from 'react';
import { Coach } from '../components/Coach';
import { FretDiagram, PianoDiagram } from '../components/Diagrams';
import { Icon, type IconName } from '../components/Icon';
import { Mix } from '../components/Mix';
import { Pane } from '../components/Pane';
import { Structure } from '../components/Structure';
import { Tone } from '../components/Tone';
import { Tracks } from '../components/Tracks';
import { CapoPane, TransposePane } from '../components/Transpose';
import { MAX_ZOOM, Transport, Zoom } from '../components/Transport';
import { DrumView, GridView, JobNotice, SheetView, TabView } from '../components/Views';
import { useEngine, useEngineFor } from '../lib/audio/engine';
import { MAX_SHIFT } from '../lib/dsp/pitchshift';
import { download, exportMidi, safeName } from '../lib/export/files';
import { ensureJobs, runReport, useJobs } from '../lib/jobs';
import { isCurrent, useReport } from '../lib/mix/report';
import { buildSheet, chordAt, getBars, indexAt, sheetToText, simplifyChords } from '../lib/music/structure';
import { chordLabel, keyLabel, prefersFlats, suggestCapo } from '../lib/music/theory';
import { SONG_TUNINGS, tuningOf } from '../lib/music/tunings';
import { deleteSong, deleteStems, getAudio, getStems, patchSong, useSong } from '../lib/store/library';
import { updateSettings, useSettings } from '../lib/store/settings';
import type { Song } from '../lib/types';
import { navigate } from '../router';

type View = 'tracks' | 'structure' | 'chords' | 'tabs' | 'tone' | 'mix';
const VIEWS: [View, string, IconName][] = [
  ['tracks', 'Tracks', 'timeline'],
  ['structure', 'Structure', 'grid'],
  ['chords', 'Chords', 'lyrics'],
  ['tabs', 'Tabs', 'guitar'],
  ['tone', 'Tone', 'knobs'],
  ['mix', 'Mix', 'sliders'],
];
const SPEEDS = [0.5, 0.75, 1, 1.25];

export function Player({ id }: { id: string }) {
  const rawSong = useSong(id);
  const settings = useSettings();
  const simple = settings.simpleChords;
  const song: Song | null | undefined = useMemo(
    () => (rawSong && simple ? { ...rawSong, analysis: { ...rawSong.analysis, chords: simplifyChords(rawSong.analysis.chords) } } : rawSong),
    [rawSong, simple],
  );
  const [blob, setBlob] = useState<Blob | null | undefined>(undefined);
  useEffect(() => {
    getAudio(id).then((b) => setBlob(b ?? null));
    ensureJobs(id);
  }, [id]);
  const engine = useEngineFor(blob);
  useEngine(engine);
  const jobs = useJobs(id);
  const report = useReport(id);
  const [view, setView] = useState<View>('tracks');
  const [asked, setSheet] = useState<'sheet' | 'grid' | null>(null);
  const [part, setPart] = useState<'guitar' | 'bass' | 'drums'>('guitar');
  const [picked, setZoom] = useState<number | null>(null);
  const [inst, setInst] = useState<'guitar' | 'uke' | 'piano'>('guitar');
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState(false);

  const a = song?.analysis;
  const sheet = asked ?? (song?.lyrics ? 'sheet' : 'grid'); // without lyrics there is nothing to read or print on the sheet
  // The whole song fits a wide screen. On a phone, start with about 20 seconds so chord names stay readable.
  const zoom = picked ?? (window.innerWidth < 860 ? Math.max(1, Math.min(MAX_ZOOM, (a?.duration ?? 0) / 20)) : 1);
  const transpose = song?.transpose ?? 0;
  const chartOnly = !!song?.chartOnly;
  useEffect(() => {
    engine?.setPitch(chartOnly ? 0 : transpose);
  }, [engine, transpose, chartOnly]);
  const bars = useMemo(() => (a ? getBars(a) : []), [a]);
  useEffect(() => {
    if (engine && a) {
      engine.beats = a.beats;
      engine.downbeat = a.downbeat;
    }
  }, [engine, a]);

  // Load separated stems into the player when they exist.
  const stemsKey = rawSong?.stems?.createdAt;
  useEffect(() => {
    if (!engine) return;
    if (!stemsKey) {
      if (engine.stems) engine.setStems(null);
      return;
    }
    let alive = true;
    getStems(id).then((b) => alive && b && engine.setStems(b));
    return () => {
      alive = false;
    };
  }, [engine, stemsKey, id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!engine || !a || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName)) return;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') engine.toggle();
      else if (k === 'arrowleft') engine.seek(engine.time - 5);
      else if (k === 'arrowright') engine.seek(engine.time + 5);
      else if (k === 'm') engine.setMetronome(!engine.metronome);
      else if (k === 'l') {
        const s = a.sections.find((x) => engine.time >= x.start && engine.time < x.end);
        engine.setLoop(engine.loop || !s ? null : { start: s.start, end: s.end });
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, a]);
  useEffect(() => {
    if (!menu) return;
    const shut = (e: Event) => (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest('.menu-wrap')) && setMenu(false);
    window.addEventListener('pointerdown', shut);
    window.addEventListener('keydown', shut);
    return () => {
      window.removeEventListener('pointerdown', shut);
      window.removeEventListener('keydown', shut);
    };
  }, [menu]);

  if (song === undefined || blob === undefined) return <div className="empty">Loading…</div>;
  if (!song || !a) {
    return (
      <div className="empty">
        <p>This song isn't in your songbook.</p>
        <a className="pill" href="#/">Scan a song</a>
      </div>
    );
  }
  if (!engine) return <div className="empty">{blob === null ? 'The audio for this song is missing.' : 'Preparing audio…'}</div>;

  const setTranspose = (n: number) => patchSong(song.id, { transpose: Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, n)) });
  const tuning = tuningOf(song.tuning);
  const flats = prefersFlats({ ...a.key, tonic: a.key.tonic + transpose });
  const t = engine.time;
  const ci = chordAt(a, t);
  const chord = a.chords[ci];
  const next = a.chords.slice(ci + 1).find((c) => c.root >= 0);
  const biRaw = bars.findIndex((b) => t >= b.start && t < b.end);
  const bi = biRaw >= 0 ? biRaw : t >= (bars[bars.length - 1]?.start ?? 0) ? bars.length - 1 : 0;
  const beatIdx = indexAt(a.beats, t);
  const beatInBar = beatIdx < 0 ? -1 : (((beatIdx - a.downbeat) % 4) + 4) % 4;
  const si = Math.max(0, a.sections.findIndex((s) => t >= s.start && t < s.end));
  const capo = suggestCapo(a.chords.map((c) => ({ chord: c, start: c.start, end: c.end })), a.key, transpose + tuning.shape);
  const shown = chord.root >= 0 ? chord : next ?? chord;
  const shapeChord = shown.root < 0 ? shown : inst === 'piano' ? { ...shown, root: shown.root + transpose } : { ...shown, root: shown.root + transpose + tuning.shape - capo.capo };

  // Chord usage (top 6 by time).
  const usage = (() => {
    const m = new Map<string, number>();
    for (const c of a.chords) if (c.root >= 0) m.set(chordLabel(c, transpose, flats), (m.get(chordLabel(c, transpose, flats)) ?? 0) + c.end - c.start);
    const arr = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 7);
    const max = arr[0]?.[1] ?? 1;
    return arr.map(([n, v]) => ({ n, h: v / max }));
  })();
  const curName = chord.root >= 0 ? chordLabel(chord, transpose, flats) : '';

  const loopSection = () => {
    if (engine.loop) return engine.setLoop(null);
    const s = a.sections[si];
    engine.setLoop({ start: s.start, end: s.end });
  };
  const loopLabel = engine.loop
    ? a.sections.find((s) => Math.abs(s.start - engine.loop!.start) < 0.05 && Math.abs(s.end - engine.loop!.end) < 0.05)?.label ?? 'Selection'
    : '';

  const exportSheet = () => {
    const text = song.lyrics
      ? sheetToText(song.title, `Key: ${keyLabel(a.key, transpose)} · ${Math.round(a.bpm)} BPM${capo.capo ? ` · Capo ${capo.capo}` : ''}`, buildSheet(a, song.lyrics, transpose, flats))
      : `${song.title}\nKey: ${keyLabel(a.key, transpose)} · ${Math.round(a.bpm)} BPM\n\n` +
        a.sections
          .map((s) => {
            const seq: string[] = [];
            for (const c of a.chords) if (c.start < s.end && c.end > s.start && c.root >= 0) seq.push(chordLabel(c, transpose, flats));
            return `[${s.label}]\n| ${seq.join(' | ')} |`;
          })
          .join('\n\n');
    download(`${safeName(song.title)}-chords.txt`, text);
    setMenu(false);
  };

  const ready = isCurrent(report ?? undefined, song.stems?.createdAt ?? null) ? report! : null;
  const close = (fn: () => void) => () => { setMenu(false); fn(); };
  const instName = inst === 'uke' ? 'ukulele' : inst;

  return (
    <>
      <header className="studio-top">
        <div className="left">
          <a className="icon-btn" href="#/library" aria-label="Back to songs"><Icon name="chevronLeft" size={20} /></a>
          {renaming ? (
            <form
              className="row"
              style={{ flexWrap: 'nowrap' }}
              onSubmit={(e) => {
                e.preventDefault();
                const v = (new FormData(e.currentTarget).get('title') as string).trim();
                if (v) patchSong(song.id, { title: v });
                setRenaming(false);
              }}
            >
              <label htmlFor="title" className="sr-only">Song title</label>
              <input id="title" name="title" className="input" defaultValue={song.title} autoFocus />
              <button className="pill accent" type="submit">Save</button>
            </form>
          ) : (
            <div className="menu-wrap">
              <h1 style={{ margin: 0 }}>
                <button type="button" className="song-menu" aria-expanded={menu} aria-haspopup="true" onClick={() => setMenu(!menu)}><span>{song.title}</span><Icon name="down" size={18} /></button>
              </h1>
              {menu && (
                <div className="menu">
                  <button type="button" onClick={close(() => setRenaming(true))}><Icon name="edit" /> Rename</button>
                  <hr />
                  <button type="button" onClick={close(exportSheet)}><Icon name="note" /> Chord sheet (.txt)</button>
                  <button type="button" onClick={close(() => { setView('chords'); if (!song.lyrics) setSheet('grid'); setTimeout(() => window.print(), 150); })}><Icon name="printer" /> Print or save as PDF</button>
                  <button type="button" onClick={close(() => exportMidi(song, transpose))}><Icon name="notes" /> MIDI, notes and chords</button>
                  {song.stems && <button type="button" onClick={close(async () => { const p = await getStems(song.id); if (p) for (const [k, v] of Object.entries(p)) download(`${safeName(song.title)}-${k}.mp3`, v); })}><Icon name="download" /> Separate tracks (4 MP3)</button>}
                  <button type="button" onClick={close(() => download(`${safeName(song.title)}.json`, JSON.stringify({ ...song }, null, 1), 'application/json'))}><Icon name="copy" /> Analysis (.json)</button>
                  <hr />
                  {song.stems && <button type="button" onClick={close(async () => { if (confirm('Remove the separate tracks from this song? You can split it again later.')) { engine.setStems(null); await deleteStems(song.id); } })}><Icon name="close" /> Remove separate tracks</button>}
                  <button type="button" className="danger" onClick={close(async () => { if (confirm(`Delete “${song.title}” from your songs? This can't be undone.`)) { await deleteSong(song.id); navigate('#/library'); } })}><Icon name="trash" /> Delete song</button>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="view-tabs" role="tablist" aria-label="Song views">
          {VIEWS.map(([v, label, icon]) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}><Icon name={icon} size={18} />{label}</button>
          ))}
        </div>
        <div className="right">
          <JobChip label="Tracks" job={jobs.stems} />
          <JobChip label="Tabs" job={jobs.notes} />
          <JobChip label="Lyrics" job={jobs.lyrics} />
          <a className="pill accent" href={`#/practice/${song.id}`}><Icon name="target" /> Practice</a>
        </div>
      </header>

      <div className="print-only">
        <h1>{song.title}</h1>
        <p>Key: {keyLabel(a.key, transpose)} · {Math.round(a.bpm)} BPM{capo.capo ? ` · Capo ${capo.capo}` : ''}{tuning.id !== 'standard' ? ` · ${tuning.name}` : ''}</p>
      </div>

      <div className="studio-body">
        <div className="studio-main">
          {view === 'tracks' && (
            <div className={`row between no-print ${song.stems ? '' : 'only-narrow'}`}>
              <p className="note" style={{ margin: 0 }}>Click a track to jump. Drag across it to loop a part.</p>
              {song.stems && <div className="seg" role="group" aria-label="What you hear">
                <button type="button" aria-pressed={engine.mode === 'stems'} onClick={() => engine.setMode('stems')}>Separate tracks</button>
                <button type="button" aria-pressed={engine.mode === 'mix'} onClick={() => engine.setMode('mix')}>Original</button>
              </div>}
              <Zoom zoom={zoom} setZoom={setZoom} />
            </div>
          )}
          <Tracks song={song} engine={engine} jobs={jobs} zoom={zoom} chordIdx={ci} sectionIdx={si} transpose={transpose} flats={flats} compact={view !== 'tracks'} fine={ready?.fine} loud={ready?.stems} />

          <div role="tabpanel" aria-label={VIEWS.find(([v]) => v === view)![1]}>
            {view === 'structure' && <Structure song={song} engine={engine} sectionIdx={si} transpose={transpose} flats={flats} loud={ready?.stems} />}
            {view === 'chords' && (
              <div className="stack" style={{ gap: 14 }}>
                <div className="sub-tabs no-print" role="group" aria-label="Chord view">
                  <button type="button" className={`pill ${sheet === 'sheet' ? 'is-on' : ''}`} aria-pressed={sheet === 'sheet'} onClick={() => setSheet('sheet')}>Lyrics and chords</button>
                  <button type="button" className={`pill ${sheet === 'grid' ? 'is-on' : ''}`} aria-pressed={sheet === 'grid'} onClick={() => setSheet('grid')}>Bar by bar</button>
                </div>
                {sheet === 'sheet' ? <SheetView song={song} engine={engine} transpose={transpose} flats={flats} jobs={jobs} /> : <GridView song={song} bars={bars} barIdx={bi} engine={engine} transpose={transpose} flats={flats} />}
              </div>
            )}
            {view === 'tabs' && (
              <div className="stack" style={{ gap: 14 }}>
                <div className="sub-tabs no-print" role="group" aria-label="Instrument">
                  {(['guitar', 'bass', 'drums'] as const).map((k) => <button key={k} type="button" className={`pill ${part === k ? 'is-on' : ''}`} aria-pressed={part === k} onClick={() => setPart(k)}><Icon name={k === 'drums' ? 'drum' : k} /> {k[0].toUpperCase() + k.slice(1)}</button>)}
                </div>
                {part === 'drums' ? <DrumView song={song} bars={bars} barIdx={bi} engine={engine} /> : <TabView song={song} bars={bars} barIdx={bi} engine={engine} kind={part} jobs={jobs} transpose={transpose} />}
              </div>
            )}
            {(view === 'tone' || view === 'mix') && !ready && (report === undefined ? <div className="empty">Loading…</div> : <JobNotice job={jobs.report} what="the tone and the mix" verb="Read" onRun={() => runReport(song.id)} />)}
            {view === 'tone' && ready && <Tone song={song} report={ready} engine={engine} sectionIdx={si} />}
            {view === 'mix' && ready && <Mix song={song} report={ready} engine={engine} />}
          </div>
        </div>

        <aside className="inspector" aria-label="Song details">
          <Pane title="Now playing">
            <div className="row between" style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}>
              <div className="now-chord">{chord.root >= 0 ? chordLabel(chord, transpose, flats) : '–'}</div>
              <div style={{ textAlign: 'right', flex: 'none' }}>
                <div className="stat-label">Next in {Math.max(0, (next?.start ?? a.duration) - t).toFixed(1)} s</div>
                <div className="next-chord">{next ? chordLabel(next, transpose, flats) : '–'}</div>
              </div>
            </div>
            <div className="beats" aria-hidden="true">{[0, 1, 2, 3].map((b) => <span key={b} className={`beat ${b === beatInBar ? 'on' : ''} ${b === 0 ? 'down' : ''}`}>{b + 1}</span>)}</div>
            <div className="seg wide" role="group" aria-label="Instrument">
              {(['guitar', 'uke', 'piano'] as const).map((k) => <button key={k} type="button" aria-pressed={inst === k} onClick={() => setInst(k)}>{k === 'uke' ? 'Ukulele' : k[0].toUpperCase() + k.slice(1)}</button>)}
            </div>
            {inst === 'piano' ? <PianoDiagram chord={shapeChord} flats={flats} /> : <FretDiagram chord={shapeChord} instrument={inst} />}
            <p className="note" style={{ margin: 0, textAlign: 'center' }}>{chordLabel(shown, transpose, flats)} on {instName}{inst !== 'piano' && (capo.capo || tuning.shape) ? `: ${chordLabel(shapeChord)} shape${capo.capo ? `, capo ${capo.capo}` : ''}` : ''}</p>
          </Pane>
          <Pane title="Key and transpose">
            <TransposePane musicKey={a.key} value={transpose} onChange={setTranspose} chartOnly={chartOnly} onChartOnly={(v) => patchSong(song.id, { chartOnly: v })} failed={engine.pitchFailed} drumsApart={engine.mode === 'stems'} />
          </Pane>
          <Pane title="Playback">
            <div className="kv">
              <span><span className="k">Tempo</span> {Math.round(a.bpm * engine.rate)}</span>
              <span><span className="k">Bar</span> {bars[bi] ? Math.max(1, bars[bi].index + 1) : 1} of {bars.filter((x) => x.index >= 0).length}</span>
            </div>
            <div className="seg wide" role="group" aria-label="Speed">{SPEEDS.map((x) => <button key={x} type="button" aria-pressed={Math.abs(engine.rate - x) < 0.01} onClick={() => engine.setRate(x)}>{x}×</button>)}</div>
            <div className="box"><Icon name="volume" /><input type="range" min={0} max={1} step={0.01} value={engine.volume} aria-label="Song volume" style={{ ['--p' as any]: `${engine.volume * 100}%` }} onChange={(e) => engine.setVolume(+e.target.value)} /></div>
            <label className="switch-row"><span>Reduce vocals</span><input type="checkbox" className="switch" checked={engine.vocalsReduced} onChange={(e) => engine.setVocalsReduced(e.target.checked)} /></label>
            <label className="switch-row"><span>Metronome</span><input type="checkbox" className="switch" checked={engine.metronome} onChange={(e) => engine.setMetronome(e.target.checked)} /></label>
          </Pane>
          <Pane title="Capo and tuning">
            <CapoPane song={song} transpose={transpose} />
            <div className="field">
              <label htmlFor="tuning">Your tuning for this song</label>
              <select id="tuning" className="input" value={tuning.id} onChange={(e) => patchSong(song.id, { tuning: e.target.value })}>
                {SONG_TUNINGS.map((x) => <option key={x.id} value={x.id}>{x.id === 'standard' ? 'Standard tuning' : x.name}</option>)}
              </select>
            </div>
          </Pane>
          <Pane title="Chords in this song">
            <div className="seg wide" role="group" aria-label="Chord detail">
              <button type="button" aria-pressed={!simple} onClick={() => updateSettings({ simpleChords: false })}>Full</button>
              <button type="button" aria-pressed={simple} onClick={() => updateSettings({ simpleChords: true })}>Simple</button>
            </div>
            <div className="usage" role="img" aria-label={`Most used chords: ${usage.map((u) => u.n).join(', ')}`}>
              {usage.map((u) => <div className="usage-col" key={u.n}><div className={`usage-bar ${u.n === curName ? 'on' : ''}`} style={{ height: `${Math.max(8, u.h * 80)}%` }} /><span className="usage-name">{u.n}</span></div>)}
            </div>
            <p className="note" style={{ margin: 0 }}>Recorded {Math.abs(a.tuningCents) < 4 ? 'at concert pitch' : `${Math.abs(a.tuningCents)} cents ${a.tuningCents > 0 ? 'above' : 'below'} concert pitch`}.</p>
          </Pane>
          <Pane title="Practice coach" open={false}>
            <Coach song={song} transpose={transpose} onOpenSettings={() => navigate('#/settings')} />
          </Pane>
        </aside>
      </div>

      <Transport engine={engine} duration={a.duration} chord={curName ?? ''} onLoop={loopSection} loopLabel={loopLabel} zoom={zoom} setZoom={setZoom} />
    </>
  );
}

function JobChip({ label, job }: { label: string; job: ReturnType<typeof useJobs>['notes'] }) {
  if (job.state === 'running' || job.state === 'queued') return <span className="chip hide-sm" role="status">{label} {job.progress != null && job.state === 'running' ? `${Math.round(job.progress * 100)}%` : '…'}</span>;
  if (job.state === 'error') return <span className="chip warn hide-sm" title={job.error}>{label} failed</span>;
  return null;
}
